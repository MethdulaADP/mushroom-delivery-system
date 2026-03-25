import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
  RefreshControl,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useAuth } from '../context/AuthContext';
import { Timestamp } from 'firebase/firestore';
import FarmerReturnAdjustmentService from '../services/FarmerReturnAdjustmentService';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import { FarmerService } from '../services/FarmerService';
import { ProductService } from '../services/ProductService';
import { Farmer, Product, FarmerPurchase, FarmerPayment, FarmerReturnAdjustment } from '../types';
import { formatCurrency } from '../utils/format';

// Product-level outstanding breakdown
interface ProductOutstanding {
  productId: string;
  productName: string;
  unit: string;
  totalSuppliedQty: number;
  totalSuppliedValue: number;
  previousAdjustedQty: number;
  previousAdjustedValue: number;
  outstandingQty: number;
  outstandingValue: number;
  weightedAvgBuyingPrice: number;
}

// Farmer-level outstanding summary
interface FarmerOutstandingBreakdown {
  farmerId: string;
  farmerName: string;
  totalSuppliedValue: number;
  totalPaidValue: number;
  totalAdjustedValue: number;
  totalOutstandingValue: number;
  products: ProductOutstanding[];
}

const FarmerReturnAdjustmentScreen = () => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  
  // Master Data
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  
  // Outstanding Data (computed)
  const [farmerPurchases, setFarmerPurchases] = useState<FarmerPurchase[]>([]);
  const [farmerPayments, setFarmerPayments] = useState<FarmerPayment[]>([]);
  const [returnAdjustments, setReturnAdjustments] = useState<FarmerReturnAdjustment[]>([]);
  
  // Form State
  const [selectedFarmerId, setSelectedFarmerId] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [returnedQuantity, setReturnedQuantity] = useState<string>('');
  const [buyingPrice, setBuyingPrice] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  
  // UI State
  const [showFarmerPicker, setShowFarmerPicker] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);

  // ─────────────────────────────────────────────────────────────────────────────
  // DATA LOADING
  // ─────────────────────────────────────────────────────────────────────────────

  const loadData = useCallback(async (options?: { showLoading?: boolean }) => {
    if (!user?.uid) return;
    
    try {
      if (options?.showLoading !== false) setLoading(true);
      
      const source = 'server' as const;
      
      const [
        allFarmers,
        allProducts,
        allPurchases,
        allPayments,
        allAdjustments,
      ] = await Promise.all([
        FarmerService.getAll(user.uid),
        ProductService.getAll(user.uid),
        FarmerPurchaseService.getAll(user.uid, { source }),
        FarmerPaymentService.getAll(user.uid, { source }),
        FarmerReturnAdjustmentService.getAll(user.uid, { source }),
      ]);
      
      setFarmers(allFarmers);
      setProducts(allProducts);
      setFarmerPurchases(allPurchases);
      setFarmerPayments(allPayments);
      setReturnAdjustments(allAdjustments);
      
    } catch (error) {
      console.error('Failed to load data:', error);
      Alert.alert('Error', 'Failed to load data. Pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData({ showLoading: false });
  }, [loadData]);

  // ─────────────────────────────────────────────────────────────────────────────
  // OUTSTANDING CALCULATION (READ-ONLY, using BUYING PRICE only)
  // ─────────────────────────────────────────────────────────────────────────────

  const computeFarmerOutstanding = useCallback((farmerId: string): FarmerOutstandingBreakdown | null => {
    const farmer = farmers.find(f => f.id === farmerId);
    if (!farmer) return null;

    // 1) Get all purchases for this farmer
    const purchases = farmerPurchases.filter(p => p.farmerId === farmerId);
    
    // 2) Get all payments for this farmer
    const payments = farmerPayments.filter(p => p.farmerId === farmerId);
    const totalPaidValue = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    
    // 3) Get all previous adjustments for this farmer
    const adjustments = returnAdjustments.filter(a => a.farmerId === farmerId);
    const totalAdjustedValue = adjustments.reduce((sum, a) => sum + (Number(a.adjustmentAmount) || 0), 0);
    
    // 4) Build product-level breakdown from purchases
    const productMap = new Map<string, {
      productId: string;
      productName: string;
      unit: string;
      totalQty: number;
      totalValue: number;
      priceSum: number;
      priceCount: number;
    }>();
    
    for (const purchase of purchases) {
      for (const item of purchase.items || []) {
        const productId = String(item.productId || '');
        if (!productId) continue;
        
        const qty = Number(item.quantity) || 0;
        const price = Number(item.buyingPrice) || 0;
        const value = qty * price;
        
        const existing = productMap.get(productId) || {
          productId,
          productName: String(item.productName || ''),
          unit: String(item.unit || 'unit'),
          totalQty: 0,
          totalValue: 0,
          priceSum: 0,
          priceCount: 0,
        };
        
        existing.totalQty += qty;
        existing.totalValue += value;
        if (price > 0) {
          existing.priceSum += price;
          existing.priceCount += 1;
        }
        
        // Update name if missing
        if (!existing.productName && item.productName) {
          existing.productName = String(item.productName);
        }
        
        productMap.set(productId, existing);
      }
    }
    
    // 5) Calculate adjustments per product
    const adjustmentsByProduct = new Map<string, { qty: number; value: number }>();
    for (const adj of adjustments) {
      const productId = String(adj.productId || '');
      if (!productId) continue;
      
      const existing = adjustmentsByProduct.get(productId) || { qty: 0, value: 0 };
      existing.qty += Number(adj.returnedQuantity) || 0;
      existing.value += Number(adj.adjustmentAmount) || 0;
      adjustmentsByProduct.set(productId, existing);
    }
    
    // 6) Build final product outstanding list
    const productOutstandings: ProductOutstanding[] = [];
    let totalSuppliedValue = 0;
    
    for (const [productId, data] of productMap.entries()) {
      const adjData = adjustmentsByProduct.get(productId) || { qty: 0, value: 0 };
      const weightedAvgPrice = data.totalQty > 0 ? data.totalValue / data.totalQty : 0;
      
      // Outstanding qty = supplied - adjusted
      const outstandingQty = Math.max(0, data.totalQty - adjData.qty);
      const outstandingValue = outstandingQty * weightedAvgPrice;
      
      totalSuppliedValue += data.totalValue;
      
      // Only include products with outstanding > 0
      if (outstandingQty > 0.0001 || data.totalQty > 0) {
        productOutstandings.push({
          productId,
          productName: data.productName,
          unit: data.unit,
          totalSuppliedQty: data.totalQty,
          totalSuppliedValue: data.totalValue,
          previousAdjustedQty: adjData.qty,
          previousAdjustedValue: adjData.value,
          outstandingQty,
          outstandingValue,
          weightedAvgBuyingPrice: weightedAvgPrice,
        });
      }
    }
    
    // Sort by outstanding value (highest first)
    productOutstandings.sort((a, b) => b.outstandingValue - a.outstandingValue);
    
    // 7) Calculate total outstanding
    // Formula: Total Supplied - Payments - Previous Adjustments
    const totalOutstandingValue = Math.max(0, totalSuppliedValue - totalPaidValue - totalAdjustedValue);
    
    return {
      farmerId,
      farmerName: farmer.name,
      totalSuppliedValue,
      totalPaidValue,
      totalAdjustedValue,
      totalOutstandingValue,
      products: productOutstandings,
    };
  }, [farmers, farmerPurchases, farmerPayments, returnAdjustments]);

  // Memoized outstanding for selected farmer
  const selectedFarmerOutstanding = useMemo(() => {
    if (!selectedFarmerId) return null;
    return computeFarmerOutstanding(selectedFarmerId);
  }, [selectedFarmerId, computeFarmerOutstanding]);

  // Get outstanding for selected product
  const selectedProductOutstanding = useMemo(() => {
    if (!selectedFarmerOutstanding || !selectedProductId) return null;
    return selectedFarmerOutstanding.products.find(p => p.productId === selectedProductId) || null;
  }, [selectedFarmerOutstanding, selectedProductId]);

  // ─────────────────────────────────────────────────────────────────────────────
  // FORM HANDLERS
  // ─────────────────────────────────────────────────────────────────────────────

  const handleFarmerChange = useCallback((farmerId: string) => {
    setSelectedFarmerId(farmerId);
    setSelectedProductId('');
    setReturnedQuantity('');
    setBuyingPrice('');
  }, []);

  const handleProductChange = useCallback((productId: string) => {
    setSelectedProductId(productId);
    setReturnedQuantity('');
    
    // Auto-fill buying price from weighted average
    if (selectedFarmerOutstanding) {
      const productData = selectedFarmerOutstanding.products.find(p => p.productId === productId);
      if (productData && productData.weightedAvgBuyingPrice > 0) {
        setBuyingPrice(productData.weightedAvgBuyingPrice.toFixed(2));
      } else {
        setBuyingPrice('');
      }
    }
  }, [selectedFarmerOutstanding]);

  // Validation
  const parsedQty = parseFloat(returnedQuantity) || 0;
  const parsedPrice = parseFloat(buyingPrice) || 0;
  const adjustmentValue = parsedQty * parsedPrice;
  
  const maxAllowedQty = selectedProductOutstanding?.outstandingQty || 0;
  const isQtyValid = parsedQty > 0 && parsedQty <= maxAllowedQty;
  const isPriceValid = parsedPrice > 0;
  const isFormValid = selectedFarmerId && selectedProductId && isQtyValid && isPriceValid;

  // New balance after adjustment
  const newOutstandingValue = selectedFarmerOutstanding
    ? Math.max(0, selectedFarmerOutstanding.totalOutstandingValue - adjustmentValue)
    : 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // SUBMIT
  // ─────────────────────────────────────────────────────────────────────────────

  const handleSubmit = useCallback(() => {
    if (!user?.uid || !isFormValid) {
      Alert.alert('Error', 'Please fill in all required fields correctly');
      return;
    }
    
    if (parsedQty > maxAllowedQty) {
      Alert.alert('Error', `Return quantity cannot exceed outstanding quantity (${maxAllowedQty.toFixed(2)})`);
      return;
    }
    
    const farmer = farmers.find(f => f.id === selectedFarmerId);
    const product = products.find(p => p.id === selectedProductId);
    
    if (!farmer || !product) {
      Alert.alert('Error', 'Invalid farmer or product selection');
      return;
    }
    
    Alert.alert(
      'Confirm Return Adjustment',
      `Adjust farmer payment for:\n\n` +
      `👨‍🌾 Farmer: ${farmer.name}\n` +
      `🍄 Product: ${product.name}\n` +
      `📦 Quantity: ${parsedQty.toFixed(2)} ${product.unit}\n` +
      `💰 Buying Price: Rs ${parsedPrice.toFixed(2)} per ${product.unit}\n` +
      `───────────────────\n` +
      `📉 Adjustment: Rs ${adjustmentValue.toFixed(2)}\n` +
      `📊 New Outstanding: Rs ${newOutstandingValue.toFixed(2)}\n\n` +
      `This will reduce the farmer's payable amount.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', onPress: performAdjustment }
      ]
    );
  }, [
    user?.uid,
    isFormValid,
    parsedQty,
    parsedPrice,
    maxAllowedQty,
    adjustmentValue,
    newOutstandingValue,
    selectedFarmerId,
    selectedProductId,
    farmers,
    products,
  ]);

  const performAdjustment = useCallback(async () => {
    if (!user?.uid) return;
    
    try {
      setSubmitting(true);
      
      const farmer = farmers.find(f => f.id === selectedFarmerId)!;
      const product = products.find(p => p.id === selectedProductId)!;
      
      await FarmerReturnAdjustmentService.createReturnAdjustment(user.uid, {
        farmerId: selectedFarmerId,
        farmerName: farmer.name,
        productId: selectedProductId,
        productName: product.name,
        returnedQuantity: parsedQty,
        unit: product.unit || '',
        buyingPrice: parsedPrice,
        adjustmentAmount: adjustmentValue,
        adjustmentDate: Timestamp.now(),
        notes: notes.trim() || undefined,
      });
      
      // Reset form
      setSelectedFarmerId('');
      setSelectedProductId('');
      setReturnedQuantity('');
      setBuyingPrice('');
      setNotes('');
      
      // Refresh data
      await loadData({ showLoading: false });
      
      Alert.alert('✅ Success', 'Return adjustment recorded successfully');
      
    } catch (error: any) {
      Alert.alert('Error', `Failed to record adjustment: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  }, [
    user?.uid,
    farmers,
    products,
    selectedFarmerId,
    selectedProductId,
    parsedQty,
    parsedPrice,
    adjustmentValue,
    notes,
    loadData,
  ]);

  const resetForm = useCallback(() => {
    setSelectedFarmerId('');
    setSelectedProductId('');
    setReturnedQuantity('');
    setBuyingPrice('');
    setNotes('');
  }, []);

  const selectedFarmer = farmers.find(f => f.id === selectedFarmerId);
  const selectedProduct = products.find(p => p.id === selectedProductId);

  // Products available for adjustment (only those with outstanding > 0)
  const availableProducts = useMemo(() => {
    if (!selectedFarmerOutstanding) return products;
    
    const productsWithOutstanding = selectedFarmerOutstanding.products
      .filter(p => p.outstandingQty > 0.0001)
      .map(p => p.productId);
    
    return products.filter(p => productsWithOutstanding.includes(p.id || ''));
  }, [products, selectedFarmerOutstanding]);

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
        <Text style={styles.loadingText}>Loading farmer data...</Text>
      </View>
    );
  }

  return (
    <KeyboardAwareScrollView 
      style={styles.container}
      keyboardShouldPersistTaps="handled"
      enableOnAndroid={true}
      extraScrollHeight={20}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#27ae60']} />
      }
    >
      <View style={styles.header}>
        <Text style={styles.headerTitle}>🧑‍🌾 Farmer Return Settlement</Text>
        <Text style={styles.headerSubtitle}>Manual return adjustment with transparency</Text>
      </View>

      {/* Instructions */}
      <View style={styles.instructionsSection}>
        <Text style={styles.instructionsTitle}>📋 How this works</Text>
        <Text style={styles.instructionsText}>
          1. Select a farmer to see their outstanding breakdown{'\n'}
          2. Review product-wise quantities and values{'\n'}
          3. Select product and enter return quantity{'\n'}
          4. System calculates adjustment using buying price{'\n'}
          5. Confirm to reduce farmer's payable amount
        </Text>
      </View>

      {/* Form Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Step 1: Select Farmer</Text>

        {/* Farmer Selection */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Farmer *</Text>
          <TouchableOpacity 
            style={styles.pickerButton}
            onPress={() => setShowFarmerPicker(true)}
          >
            <Text style={[styles.pickerText, !selectedFarmer && styles.placeholderText]}>
              {selectedFarmer ? `👨‍🌾 ${selectedFarmer.name}` : 'Select Farmer'}
            </Text>
            <Text style={styles.pickerArrow}>▼</Text>
          </TouchableOpacity>
        </View>

        {/* Outstanding Breakdown - READ ONLY */}
        {selectedFarmerOutstanding && (
          <View style={styles.outstandingSection}>
            <Text style={styles.outstandingSectionTitle}>
              📊 Outstanding Breakdown for {selectedFarmer?.name}
            </Text>
            <Text style={styles.outstandingSectionSubtitle}>
              READ-ONLY: What you still owe this farmer
            </Text>

            {/* Summary Row */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Total Supplied:</Text>
                <Text style={styles.summaryValue}>
                  {formatCurrency(selectedFarmerOutstanding.totalSuppliedValue, 2)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Payments Made:</Text>
                <Text style={[styles.summaryValue, { color: '#27ae60' }]}>
                  − {formatCurrency(selectedFarmerOutstanding.totalPaidValue, 2)}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Previous Adjustments:</Text>
                <Text style={[styles.summaryValue, { color: '#3498db' }]}>
                  − {formatCurrency(selectedFarmerOutstanding.totalAdjustedValue, 2)}
                </Text>
              </View>
              <View style={[styles.summaryRow, styles.summaryTotalRow]}>
                <Text style={styles.summaryTotalLabel}>Outstanding Balance:</Text>
                <Text style={styles.summaryTotalValue}>
                  {formatCurrency(selectedFarmerOutstanding.totalOutstandingValue, 2)}
                </Text>
              </View>
            </View>

            {/* Product-wise Breakdown */}
            <Text style={styles.productBreakdownTitle}>Product-wise Outstanding:</Text>
            
            {selectedFarmerOutstanding.products.length === 0 ? (
              <View style={styles.noProductsCard}>
                <Text style={styles.noProductsText}>✅ No outstanding products</Text>
              </View>
            ) : (
              selectedFarmerOutstanding.products.map(product => (
                <View 
                  key={product.productId} 
                  style={[
                    styles.productCard,
                    selectedProductId === product.productId && styles.productCardSelected,
                    product.outstandingQty <= 0 && styles.productCardZero,
                  ]}
                >
                  <View style={styles.productCardHeader}>
                    <Text style={styles.productCardName}>🍄 {product.productName}</Text>
                    <Text style={[
                      styles.productCardValue,
                      product.outstandingQty <= 0 && styles.productCardValueZero,
                    ]}>
                      {formatCurrency(product.outstandingValue, 2)}
                    </Text>
                  </View>
                  <View style={styles.productCardDetails}>
                    <Text style={styles.productCardDetail}>
                      Qty: {product.outstandingQty.toFixed(2)} {product.unit}
                    </Text>
                    <Text style={styles.productCardDetail}>
                      @ Rs {product.weightedAvgBuyingPrice.toFixed(2)}/{product.unit}
                    </Text>
                  </View>
                  {product.previousAdjustedQty > 0 && (
                    <Text style={styles.productCardAdjusted}>
                      (Already adjusted: {product.previousAdjustedQty.toFixed(2)} {product.unit})
                    </Text>
                  )}
                </View>
              ))
            )}
          </View>
        )}
      </View>

      {/* Product Selection & Entry */}
      {selectedFarmerId && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Step 2: Record Adjustment</Text>

          {/* Product Selection */}
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Product *</Text>
            {availableProducts.length === 0 ? (
              <View style={styles.noProductsAvailable}>
                <Text style={styles.noProductsAvailableText}>
                  ✅ No products with outstanding balance
                </Text>
              </View>
            ) : (
              <TouchableOpacity 
                style={styles.pickerButton}
                onPress={() => setShowProductPicker(true)}
              >
                <Text style={[styles.pickerText, !selectedProduct && styles.placeholderText]}>
                  {selectedProduct ? `🍄 ${selectedProduct.name}` : 'Select Product'}
                </Text>
                <Text style={styles.pickerArrow}>▼</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Selected Product Info */}
          {selectedProductOutstanding && (
            <View style={styles.selectedProductInfo}>
              <Text style={styles.selectedProductInfoTitle}>
                📦 {selectedProductOutstanding.productName} - Available for Adjustment
              </Text>
              <View style={styles.selectedProductInfoRow}>
                <Text style={styles.selectedProductInfoLabel}>Outstanding Qty:</Text>
                <Text style={styles.selectedProductInfoValue}>
                  {selectedProductOutstanding.outstandingQty.toFixed(2)} {selectedProductOutstanding.unit}
                </Text>
              </View>
              <View style={styles.selectedProductInfoRow}>
                <Text style={styles.selectedProductInfoLabel}>Buying Price:</Text>
                <Text style={styles.selectedProductInfoValue}>
                  Rs {selectedProductOutstanding.weightedAvgBuyingPrice.toFixed(2)} / {selectedProductOutstanding.unit}
                </Text>
              </View>
              <View style={styles.selectedProductInfoRow}>
                <Text style={styles.selectedProductInfoLabel}>Outstanding Value:</Text>
                <Text style={[styles.selectedProductInfoValue, { color: '#e67e22', fontWeight: 'bold' }]}>
                  {formatCurrency(selectedProductOutstanding.outstandingValue, 2)}
                </Text>
              </View>
            </View>
          )}

          {/* Returned Quantity */}
          {selectedProductId && (
            <>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Returned Quantity * ({selectedProduct?.unit || 'unit'})
                </Text>
                <Text style={styles.maxQuantityHint}>
                  Maximum: {maxAllowedQty.toFixed(2)} {selectedProduct?.unit || 'unit'}
                </Text>
                <TextInput
                  style={[
                    styles.numberInput,
                    parsedQty > maxAllowedQty && styles.invalidInput,
                  ]}
                  placeholder="0"
                  value={returnedQuantity}
                  onChangeText={setReturnedQuantity}
                  keyboardType="numeric"
                  editable={!submitting}
                />
                {parsedQty > maxAllowedQty && (
                  <Text style={styles.validationError}>
                    ⚠️ Cannot exceed outstanding quantity ({maxAllowedQty.toFixed(2)})
                  </Text>
                )}
              </View>

              {/* Buying Price (Read-only, auto-filled) */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  Buying Price (per {selectedProduct?.unit || 'unit'})
                </Text>
                <Text style={styles.readOnlyNote}>
                  Auto-filled from purchase history (can edit if needed)
                </Text>
                <TextInput
                  style={[styles.numberInput, styles.priceInput]}
                  placeholder="0.00"
                  value={buyingPrice}
                  onChangeText={setBuyingPrice}
                  keyboardType="numeric"
                  editable={!submitting}
                />
              </View>

              {/* Adjustment Preview */}
              {parsedQty > 0 && parsedPrice > 0 && (
                <View style={[
                  styles.calculationPreview,
                  parsedQty > maxAllowedQty && styles.calculationPreviewError,
                ]}>
                  <Text style={styles.calculationTitle}>
                    📝 Adjustment Preview
                  </Text>
                  
                  <View style={styles.previewRow}>
                    <Text style={styles.previewLabel}>Return Calculation:</Text>
                    <Text style={styles.calculationText}>
                      {parsedQty.toFixed(2)} × Rs {parsedPrice.toFixed(2)}
                    </Text>
                  </View>
                  
                  <View style={styles.previewRow}>
                    <Text style={styles.previewLabel}>Adjustment Value:</Text>
                    <Text style={[styles.calculationText, { color: '#e74c3c', fontWeight: 'bold' }]}>
                      Rs {adjustmentValue.toFixed(2)}
                    </Text>
                  </View>
                  
                  <View style={styles.previewDivider} />
                  
                  <View style={styles.previewRow}>
                    <Text style={styles.previewLabel}>Current Outstanding:</Text>
                    <Text style={styles.calculationText}>
                      {formatCurrency(selectedFarmerOutstanding?.totalOutstandingValue || 0, 2)}
                    </Text>
                  </View>
                  
                  <View style={styles.previewRow}>
                    <Text style={[styles.previewLabel, { fontWeight: 'bold' }]}>New Outstanding:</Text>
                    <Text style={styles.newBalanceText}>
                      {formatCurrency(newOutstandingValue, 2)}
                    </Text>
                  </View>
                </View>
              )}

              {/* Notes */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Notes (Optional)</Text>
                <TextInput
                  style={styles.textAreaInput}
                  placeholder="Additional notes about this return adjustment..."
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  numberOfLines={3}
                  editable={!submitting}
                />
              </View>
            </>
          )}

          {/* Action Buttons */}
          <View style={styles.actionButtons}>
            <TouchableOpacity
              style={[styles.button, styles.resetButton]}
              onPress={resetForm}
              disabled={submitting}
            >
              <Text style={styles.resetButtonText}>Reset</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.button,
                styles.submitButton,
                (!isFormValid || submitting) && styles.disabledButton,
              ]}
              onPress={handleSubmit}
              disabled={!isFormValid || submitting}
            >
              <Text style={styles.submitButtonText}>
                {submitting ? 'Recording...' : 'Record Adjustment'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}


      {/* Farmer Picker Modal */}
      <Modal visible={showFarmerPicker} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.pickerModal}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Select Farmer</Text>
              <TouchableOpacity onPress={() => setShowFarmerPicker(false)}>
                <Text style={styles.pickerClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={farmers}
              keyExtractor={(item, index) => item.id ?? `farmer-${index}`}
              style={styles.pickerList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.pickerItem,
                    selectedFarmerId === item.id && styles.pickerItemSelected,
                  ]}
                  onPress={() => {
                    handleFarmerChange(item.id!);
                    setShowFarmerPicker(false);
                  }}
                >
                  <Text style={styles.pickerItemText}>👨‍🌾 {item.name}</Text>
                </TouchableOpacity>
              )}
              ListEmptyComponent={
                <View style={styles.pickerEmpty}>
                  <Text style={styles.pickerEmptyText}>No farmers found</Text>
                </View>
              }
            />
          </View>
        </View>
      </Modal>

      {/* Product Picker Modal */}
      <Modal visible={showProductPicker} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.pickerModal}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Select Product</Text>
              <TouchableOpacity onPress={() => setShowProductPicker(false)}>
                <Text style={styles.pickerClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={availableProducts}
              keyExtractor={(item, index) => item.id ?? `product-${index}`}
              style={styles.pickerList}
              renderItem={({ item }) => {
                const productData = selectedFarmerOutstanding?.products.find(
                  p => p.productId === item.id
                );
                return (
                  <TouchableOpacity
                    style={[
                      styles.pickerItem,
                      selectedProductId === item.id && styles.pickerItemSelected,
                    ]}
                    onPress={() => {
                      handleProductChange(item.id!);
                      setShowProductPicker(false);
                    }}
                  >
                    <View style={styles.pickerItemContent}>
                      <Text style={styles.pickerItemText}>🍄 {item.name} ({item.unit})</Text>
                      {productData && (
                        <Text style={styles.pickerItemSubtext}>
                          Outstanding: {productData.outstandingQty.toFixed(2)} {item.unit}
                        </Text>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              }}
              ListEmptyComponent={
                <View style={styles.pickerEmpty}>
                  <Text style={styles.pickerEmptyText}>No products with outstanding balance</Text>
                </View>
              }
            />
          </View>
        </View>
      </Modal>
    </KeyboardAwareScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#6c757d',
  },
  header: {
    backgroundColor: '#27ae60',
    padding: 20,
    paddingTop: 50,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
    marginTop: 5,
  },
  instructionsSection: {
    backgroundColor: '#e8f5e9',
    padding: 15,
    margin: 16,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#27ae60',
  },
  instructionsTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
    marginBottom: 8,
  },
  instructionsText: {
    fontSize: 14,
    color: '#2c3e50',
    lineHeight: 22,
  },
  section: {
    padding: 16,
    paddingTop: 0,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 15,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 6,
  },
  pickerButton: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pickerText: {
    fontSize: 16,
    color: '#2c3e50',
  },
  placeholderText: {
    color: '#6c757d',
  },
  pickerArrow: {
    fontSize: 12,
    color: '#6c757d',
  },
  numberInput: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    fontSize: 16,
  },
  priceInput: {
    backgroundColor: '#f8f9fa',
  },
  textAreaInput: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dee2e6',
    fontSize: 16,
    height: 80,
    textAlignVertical: 'top',
  },
  maxQuantityHint: {
    fontSize: 12,
    color: '#6c757d',
    marginBottom: 6,
    fontStyle: 'italic',
  },
  readOnlyNote: {
    fontSize: 12,
    color: '#6c757d',
    marginBottom: 6,
    fontStyle: 'italic',
  },
  invalidInput: {
    borderColor: '#dc3545',
    borderWidth: 2,
    backgroundColor: '#fff5f5',
  },
  validationError: {
    fontSize: 12,
    color: '#dc3545',
    marginTop: 6,
    fontWeight: '600',
  },
  
  // Outstanding Section
  outstandingSection: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginTop: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#f39c12',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  outstandingSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f39c12',
    marginBottom: 4,
  },
  outstandingSectionSubtitle: {
    fontSize: 13,
    color: '#6c757d',
    marginBottom: 12,
    fontStyle: 'italic',
  },
  
  // Summary Card
  summaryCard: {
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#6c757d',
  },
  summaryValue: {
    fontSize: 14,
    color: '#2c3e50',
  },
  summaryTotalRow: {
    borderTopWidth: 1,
    borderTopColor: '#dee2e6',
    marginTop: 8,
    paddingTop: 8,
  },
  summaryTotalLabel: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  summaryTotalValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#e67e22',
  },
  
  // Product Breakdown
  productBreakdownTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 8,
  },
  productCard: {
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#e67e22',
  },
  productCardSelected: {
    borderLeftColor: '#27ae60',
    backgroundColor: '#e8f5e9',
  },
  productCardZero: {
    borderLeftColor: '#adb5bd',
    opacity: 0.6,
  },
  productCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  productCardName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
  },
  productCardValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#e67e22',
  },
  productCardValueZero: {
    color: '#adb5bd',
  },
  productCardDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  productCardDetail: {
    fontSize: 12,
    color: '#6c757d',
  },
  productCardAdjusted: {
    fontSize: 11,
    color: '#3498db',
    marginTop: 4,
    fontStyle: 'italic',
  },
  noProductsCard: {
    backgroundColor: '#e8f5e9',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
  },
  noProductsText: {
    fontSize: 14,
    color: '#27ae60',
    fontWeight: '600',
  },
  
  // Selected Product Info
  selectedProductInfo: {
    backgroundColor: '#fff3cd',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#f39c12',
  },
  selectedProductInfoTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#856404',
    marginBottom: 8,
  },
  selectedProductInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  selectedProductInfoLabel: {
    fontSize: 13,
    color: '#856404',
  },
  selectedProductInfoValue: {
    fontSize: 13,
    color: '#856404',
  },
  noProductsAvailable: {
    backgroundColor: '#e8f5e9',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  noProductsAvailableText: {
    fontSize: 14,
    color: '#27ae60',
    fontWeight: '600',
  },
  
  // Calculation Preview
  calculationPreview: {
    backgroundColor: '#e8f5e9',
    padding: 15,
    borderRadius: 8,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#27ae60',
  },
  calculationPreviewError: {
    backgroundColor: '#fff5f5',
    borderLeftColor: '#dc3545',
  },
  calculationTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#27ae60',
    marginBottom: 10,
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  previewLabel: {
    fontSize: 13,
    color: '#6c757d',
  },
  calculationText: {
    fontSize: 14,
    color: '#2c3e50',
  },
  previewDivider: {
    height: 1,
    backgroundColor: '#dee2e6',
    marginVertical: 8,
  },
  newBalanceText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
  },
  
  // Action Buttons
  actionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  button: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  resetButton: {
    backgroundColor: '#6c757d',
  },
  resetButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  submitButton: {
    backgroundColor: '#27ae60',
  },
  submitButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  disabledButton: {
    backgroundColor: '#adb5bd',
  },
  
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerModal: {
    backgroundColor: '#fff',
    borderRadius: 12,
    width: '90%',
    maxHeight: '80%',
  },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#dee2e6',
  },
  pickerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  pickerClose: {
    fontSize: 18,
    color: '#6c757d',
    fontWeight: 'bold',
  },
  pickerList: {
    maxHeight: 400,
  },
  pickerItem: {
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#dee2e6',
  },
  pickerItemSelected: {
    backgroundColor: '#e8f5e9',
  },
  pickerItemContent: {
    flexDirection: 'column',
  },
  pickerItemText: {
    fontSize: 16,
    color: '#2c3e50',
  },
  pickerItemSubtext: {
    fontSize: 12,
    color: '#6c757d',
    marginTop: 2,
  },
  pickerEmpty: {
    padding: 20,
    alignItems: 'center',
  },
  pickerEmptyText: {
    fontSize: 14,
    color: '#6c757d',
  },
});

export default FarmerReturnAdjustmentScreen;
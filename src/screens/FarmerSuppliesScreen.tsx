import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { FarmerPurchase, Farmer, Product } from '../types';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import FarmerService from '../services/FarmerService';
import ProductService from '../services/ProductService';
import FarmerReturnAdjustmentService from '../services/FarmerReturnAdjustmentService';
import { refreshBus } from '../services/RefreshBus';
import PrintService from '../services/PrintService';
import { PrinterStorage } from '../services/printer/PrinterStorage';
import { Timestamp } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { indexFarmerPayments } from '../services/AccountingService';

// Day-wise farmer supply aggregation interface
interface DayWiseFarmerSupply {
  key: string;                      // farmerId + date for unique identification
  date: string;                     // ISO date string YYYY-MM-DD  
  farmerId: string;
  farmerName: string;
  sourcePurchases: FarmerPurchase[]; // Original individual purchases
  totalSupplied: number;             // Original supplied total (no deductions)
  totalReturned: number;             // INFO ONLY: total returned value (for display)
  totalPayable: number;              // = totalSupplied (returns don't reduce payable)
  totalPaid: number;                 // Already paid amount
  productBreakdown: {                // Product aggregation
    productId: string;
    productName: string;
    unit: string;
    totalQuantity: number;
    returnedQuantity: number;        // INFO ONLY
    averagePrice: number;
    totalValue: number;
    returnedValue: number;           // INFO ONLY
  }[];
}

export default function FarmerSuppliesScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const [purchases, setPurchases] = useState<FarmerPurchase[]>([]);
  const [dayWiseSupplies, setDayWiseSupplies] = useState<DayWiseFarmerSupply[]>([]);
  const [paidByPurchaseId, setPaidByPurchaseId] = useState<Record<string, number>>({});
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedSupply, setSelectedSupply] = useState<DayWiseFarmerSupply | null>(null);

  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState<Farmer | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [farmerSearch, setFarmerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [purchaseItems, setPurchaseItems] = useState<
    Array<{
      productId: string;
      productName: string;
      unit: string;
      quantity: number;
      pricePerUnit: number;
      totalPrice: number;
    }>
  >([]);
  const [purchaseItemQuantityInputs, setPurchaseItemQuantityInputs] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState('');
  const [pricePerUnit, setPricePerUnit] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending'>('pending');

  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [expandedSupplyKey, setExpandedSupplyKey] = useState<string | null>(null);
  const [payingSupply, setPayingSupply] = useState<DayWiseFarmerSupply | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank' | 'card'>('cash');
  const [paymentDateOption, setPaymentDateOption] = useState<'today' | 'yesterday'>('today');

  const [isSavingPurchase, setIsSavingPurchase] = useState(false);
  const purchaseSubmittingRef = useRef(false);
  const [isSavingFarmerPayment, setIsSavingFarmerPayment] = useState(false);
  const farmerPaymentSubmittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useFocusEffect(
    React.useCallback(() => {
      // Load fresh data to ensure day-wise aggregation is current
      loadData();
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'farmers', 'deliveries', 'payments', 'dashboard'].includes(evt.topic)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadData();
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!route.params?.openNewSupply) return;
    openNewSupplyModal();
    navigation.setParams({ openNewSupply: undefined });
  }, [route.params?.openNewSupply]);

  const loadData = async () => {
    try {
      setLoading(true);
      if (!userId) return;
      
      const source = 'server' as const;
      const [purchasesData, farmersData, productsData, farmerPayments, returnAdjustments] = await Promise.all([
        FarmerPurchaseService.getAll(userId, { source }),
        FarmerService.getAll(userId),
        ProductService.getAll(userId),
        FarmerPaymentService.getAll(userId, { source }),
        FarmerReturnAdjustmentService.getAll(userId),
      ]);

      const paymentsIndex = indexFarmerPayments(farmerPayments as any);
      const nextPaidByPurchaseId: Record<string, number> = {};
      for (const [purchaseId, amt] of paymentsIndex.byPurchaseId.entries()) nextPaidByPurchaseId[purchaseId] = amt;
      setPaidByPurchaseId(nextPaidByPurchaseId);

      setPurchases(purchasesData);
      setFarmers(farmersData);
      setProducts(productsData);
      
      // Allocate manual return adjustments as payable credits to most recent purchases (per farmer).
      // This avoids mutating farmerPurchases docs while still reducing payable amounts.
      const creditsByFarmerId = new Map<string, number>();
      for (const adj of (returnAdjustments as any[]) || []) {
        const farmerId = String((adj as any)?.farmerId || '');
        if (!farmerId) continue;
        const amt = Number((adj as any)?.adjustmentAmount || 0);
        if (!Number.isFinite(amt) || amt <= 0) continue;
        creditsByFarmerId.set(farmerId, (creditsByFarmerId.get(farmerId) || 0) + amt);
      }

      const creditAppliedByPurchaseId: Record<string, number> = {};
      const purchasesByFarmerId = new Map<string, FarmerPurchase[]>();
      (purchasesData as FarmerPurchase[]).forEach(p => {
        const farmerId = String(p?.farmerId || '');
        if (!farmerId) return;
        const list = purchasesByFarmerId.get(farmerId) || [];
        list.push(p);
        purchasesByFarmerId.set(farmerId, list);
      });

      purchasesByFarmerId.forEach((list, farmerId) => {
        let remaining = creditsByFarmerId.get(farmerId) || 0;
        if (remaining <= 0) return;

        // Most recent first
        list.sort((a, b) => {
          const da = (a.purchaseDate as any)?.toDate?.() || new Date(0);
          const db = (b.purchaseDate as any)?.toDate?.() || new Date(0);
          return db.getTime() - da.getTime();
        });

        for (const purchase of list) {
          if (!purchase?.id) continue;

          const suppliedTotal = Number(purchase.totalAmount || 0);
          // RULE: Shop returns (returnedQty) have ZERO financial value.
          // They do NOT reduce what we owe farmers.
          // Only manual FarmerReturnAdjustments reduce payable.

          const netPayable = suppliedTotal; // No return deduction
          if (netPayable <= 0) continue;

          const apply = Math.min(remaining, netPayable);
          if (apply > 0.000001) {
            creditAppliedByPurchaseId[purchase.id] = (creditAppliedByPurchaseId[purchase.id] || 0) + apply;
            remaining -= apply;
          }
          if (remaining <= 0.000001) break;
        }
      });

      // Create day-wise farmer supply aggregation
      const dayWiseAggregation = createDayWiseFarmerAggregation(purchasesData, nextPaidByPurchaseId, creditAppliedByPurchaseId);
      setDayWiseSupplies(dayWiseAggregation);
      
    } catch (error) {
      console.error('Error loading data:', error);
      Alert.alert('Error', 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  // Helper function to compute settlement totals for a purchase
  // RULE: returnedQty is QUANTITY ONLY - has ZERO financial value.
  // Only manual FarmerReturnAdjustments reduce what we owe farmers.
  const computePurchaseSettlement = (purchase: FarmerPurchase | null | undefined) => {
    if (!purchase || !purchase.items) {
      return {
        suppliedTotal: 0,
        returnedValue: 0, // INFO ONLY - not used in payable
        netPayableTotal: 0,
        alreadyPaid: 0,
      };
    }

    const suppliedTotal = purchase.totalAmount || 0;
    
    // returnedValue is for DISPLAY ONLY (INFO) - does NOT reduce payable
    // Shop returns have ZERO financial value in farmer settlement
    const returnedValue = 0; // Not used in calculation

    // Payable = suppliedTotal (shop returns don't reduce this)
    const netPayableTotal = suppliedTotal;
    const alreadyPaid = purchase.paidAmount || 0;

    return {
      suppliedTotal,
      returnedValue, // INFO ONLY
      netPayableTotal,
      alreadyPaid,
    };
  };

  // Create day-wise farmer supply aggregation
  // RULE: Shop returns (returnedQty) have ZERO financial value.
  // Only manual FarmerReturnAdjustments (credits) reduce payable.
  const createDayWiseFarmerAggregation = (
    purchasesData: FarmerPurchase[],
    paidAmounts: Record<string, number>,
    creditAppliedByPurchaseId: Record<string, number>
  ): DayWiseFarmerSupply[] => {
    const aggregationMap = new Map<string, DayWiseFarmerSupply>();
    
    purchasesData.forEach(purchase => {
      if (!purchase.id || !purchase.farmerId) return;
      
      const purchaseDate = purchase.purchaseDate?.toDate ? purchase.purchaseDate.toDate() : new Date();
      const dateString = purchaseDate.toISOString().split('T')[0]; // YYYY-MM-DD
      
      // Create unique key for farmer + date combination
      const key = `${purchase.farmerId}_${dateString}`;
      
      // Calculate purchase totals
      const suppliedTotal = purchase.totalAmount || 0;

      // ONLY manual return adjustments (credits) reduce payable.
      // Shop returns (returnedQty) do NOT reduce what we owe farmers.
      const credit = creditAppliedByPurchaseId[purchase.id] || 0;
      const netPayableWithCredit = Math.max(0, suppliedTotal - credit);
      const alreadyPaid = paidAmounts[purchase.id] || 0;
      
      if (aggregationMap.has(key)) {
        // Aggregate with existing farmer-date entry
        const existing = aggregationMap.get(key)!;
        existing.sourcePurchases.push(purchase);
        existing.totalSupplied += suppliedTotal;
        existing.totalReturned += credit; // Only manual adjustments
        existing.totalPayable += netPayableWithCredit;
        existing.totalPaid += alreadyPaid;
        
        // Update product breakdown
        updateProductBreakdown(existing, purchase);
      } else {
        // Create new farmer-date entry
        const newSupply: DayWiseFarmerSupply = {
          key,
          date: dateString,
          farmerId: purchase.farmerId,
          farmerName: purchase.farmerName || 'Unknown Farmer',
          sourcePurchases: [purchase],
          totalSupplied: suppliedTotal,
          totalReturned: credit, // Only manual adjustments
          totalPayable: netPayableWithCredit,
          totalPaid: alreadyPaid,
          productBreakdown: [],
        };
        
        // Initialize product breakdown
        updateProductBreakdown(newSupply, purchase);
        aggregationMap.set(key, newSupply);
      }
    });
    
    // Convert to array and sort (newest date first, then by farmer name)
    return Array.from(aggregationMap.values()).sort((a, b) => {
      const dateCompare = b.date.localeCompare(a.date);
      if (dateCompare !== 0) return dateCompare;
      return a.farmerName.localeCompare(b.farmerName);
    });
  };

  // Helper function to update product breakdown
  // NOTE: returnedQuantity and returnedValue are for INFO/DISPLAY ONLY.
  // They have ZERO financial impact on farmer payable.
  const updateProductBreakdown = (supply: DayWiseFarmerSupply, purchase: FarmerPurchase) => {
    (purchase.items || []).forEach(item => {
      const existing = supply.productBreakdown.find(pb => pb.productId === item.productId);
      const price = (item as any).buyingPrice ?? (item as any).pricePerUnit ?? 0;
      const returnedQty = (item as any).returnedQty ?? 0;
      // returnedValue is INFO ONLY - shown but NOT used in payable calculation
      const returnedValueInfo = returnedQty * price;
      
      if (existing) {
        existing.totalQuantity += item.quantity;
        existing.returnedQuantity += returnedQty; // INFO ONLY
        existing.totalValue += item.totalPrice || 0;
        existing.returnedValue += returnedValueInfo; // INFO ONLY - not used in payable
        existing.averagePrice = existing.totalValue / existing.totalQuantity;
      } else {
        supply.productBreakdown.push({
          productId: item.productId,
          productName: item.productName,
          unit: item.unit,
          totalQuantity: item.quantity,
          returnedQuantity: returnedQty, // INFO ONLY
          averagePrice: price,
          totalValue: item.totalPrice || 0,
          returnedValue: returnedValueInfo, // INFO ONLY - not used in payable
        });
      }
    });
  };

  const openNewSupplyModal = () => {
    setSelectedFarmer(null);
    setSelectedProduct(null);
    setFarmerSearch('');
    setProductSearch('');
    setPurchaseItems([]);
    setPurchaseItemQuantityInputs({});
    setQuantity('');
    setPricePerUnit('');
    setNotes('');
    setPaymentStatus('pending');
    setModalVisible(true);
  };

  const handleProductSelect = (product: Product) => {
    setSelectedProduct(product);
    setProductSearch(product.name);
    setPricePerUnit(product.defaultPrice.toString());
  };

  const addPurchaseItem = () => {
    if (!selectedProduct) {
      Alert.alert('Error', 'Please select a product');
      return;
    }

    const qty = parseFloat(quantity);
    const price = parseFloat(pricePerUnit);

    if (isNaN(qty) || qty <= 0) {
      Alert.alert('Error', 'Please enter a valid quantity');
      return;
    }

    if (isNaN(price) || price < 0) {
      Alert.alert('Error', 'Please enter a valid price');
      return;
    }

    const productId = selectedProduct.id!;
    setPurchaseItems(prev => {
      const existing = prev.find(i => i.productId === productId);
      if (existing) {
        const newQty = existing.quantity + qty;
        const newPrice = price; // latest input wins
        return prev.map(i =>
          i.productId === productId
            ? {
                ...i,
                quantity: newQty,
                pricePerUnit: newPrice,
                totalPrice: newQty * newPrice,
              }
            : i
        );
      }

      return [
        ...prev,
        {
          productId,
          productName: selectedProduct.name,
          unit: selectedProduct.unit,
          quantity: qty,
          pricePerUnit: price,
          totalPrice: qty * price,
        },
      ];
    });

    // Keep quantity input in sync
    setPurchaseItemQuantityInputs(prev => ({ ...prev, [productId]: String(qty) }));

    // Reset for next item
    setSelectedProduct(null);
    setProductSearch('');
    setQuantity('');
    setPricePerUnit('');
  };

  const updatePurchaseItemQuantity = (productId: string, delta: number) => {
    const nextItems = purchaseItems
      .map(i =>
        i.productId === productId
          ? {
              ...i,
              quantity: Math.max(0, i.quantity + delta),
              totalPrice: Math.max(0, i.quantity + delta) * i.pricePerUnit,
            }
          : i
      )
      .filter(i => i.quantity > 0);
    setPurchaseItems(nextItems);
    const updated = nextItems.find(i => i.productId === productId);
    setPurchaseItemQuantityInputs(prev => {
      if (!updated) {
        const { [productId]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [productId]: String(updated.quantity) };
    });
  };

  const sanitizeNumberInput = (text: string) => {
    const cleaned = text.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length <= 1) return cleaned;
    return `${parts[0]}.${parts.slice(1).join('')}`;
  };

  const handlePurchaseItemQuantityInput = (productId: string, text: string) => {
    const nextText = sanitizeNumberInput(text);
    setPurchaseItemQuantityInputs(prev => ({ ...prev, [productId]: nextText }));
    const nextQty = parseFloat(nextText);
    if (Number.isNaN(nextQty)) return;
    setPurchaseItems(prev =>
      prev.map(i =>
        i.productId === productId
          ? { ...i, quantity: nextQty, totalPrice: nextQty * i.pricePerUnit }
          : i
      )
    );
  };

  const syncPurchaseItemQuantityInputFromState = (productId: string) => {
    const item = purchaseItems.find(i => i.productId === productId);
    if (!item) return;
    setPurchaseItemQuantityInputs(prev => ({ ...prev, [productId]: String(item.quantity) }));
  };

  const updatePurchaseItemPrice = (productId: string, newPrice: number) => {
    setPurchaseItems(prev =>
      prev.map(i =>
        i.productId === productId
          ? { ...i, pricePerUnit: newPrice, totalPrice: i.quantity * newPrice }
          : i
      )
    );
  };

  const calculatePurchaseTotal = () => purchaseItems.reduce((sum, i) => sum + i.totalPrice, 0);

  const savePurchase = async () => {
    if (purchaseSubmittingRef.current) return;
    purchaseSubmittingRef.current = true;
    
    // Start loading state - guaranteed to be cleared in finally block
    if (isMountedRef.current) {
      setIsSavingPurchase(true);
    }

    try {
      if (!selectedFarmer) {
        Alert.alert('Error', 'Please select a farmer');
        return;
      }

      const itemsToSave = purchaseItems.filter(i => i.quantity > 0);
      if (itemsToSave.length === 0) {
        Alert.alert('Error', 'Please add at least one product');
        return;
      }

      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        return;
      }

      const purchaseDate = Timestamp.now();
      const totalAmount = itemsToSave.reduce((sum, i) => sum + (i.totalPrice || 0), 0);

      const newPurchase: Omit<FarmerPurchase, 'id'> = {
        farmerId: selectedFarmer.id!,
        farmerName: selectedFarmer.name,
        purchaseDate,
        items: itemsToSave.map(i => ({
          productId: i.productId,
          productName: i.productName,
          quantity: i.quantity,
          unit: i.unit,
          buyingPrice: i.pricePerUnit,
          totalPrice: i.totalPrice,
        })),
        totalAmount,
        paymentStatus,
        paidAmount: paymentStatus === 'paid' ? totalAmount : 0,
        notes,
        createdAt: Timestamp.now(),
      };

      // Save to Firestore
      const purchaseId = await FarmerPurchaseService.add(userId, newPurchase);

      // Success! Navigate and refresh BEFORE showing print dialog
      // (loading state will be cleared in finally block)
      
      // Emit refresh events to update related screens
      refreshBus.emit('farmers');
      refreshBus.emit('dashboard');
      
      // Close modal and refresh data
      if (isMountedRef.current) {
        setModalVisible(false);
        await loadData();
      }

      // THEN show optional print dialog (non-blocking)
      Alert.alert(
        'Success',
        'Farmer purchase recorded successfully! Would you like to print a bill?',
        [
          {
            text: 'No Bill',
            style: 'cancel',
          },
          {
            text: 'Print Bill',
            onPress: async () => {
              try {
                const productMap = new Map(products.map(p => [p.id!, p]));
                await PrintService.printFarmerPurchaseBill(
                  { ...newPurchase, id: purchaseId },
                  selectedFarmer,
                  productMap
                );
              } catch (error) {
                console.error('Error printing farmer bill:', error);
                const message = error instanceof Error ? error.message : String(error);
                Alert.alert('Print Error', message || 'Failed to print bill');
              }
            },
          },
        ]
      );

    } catch (error) {
      console.error('Error saving farmer purchase:', error);
      Alert.alert('Error', 'Failed to save farmer purchase');
    } finally {
      // MANDATORY: Always clear loading state even if navigation/errors occur
      purchaseSubmittingRef.current = false;
      if (isMountedRef.current) {
        setIsSavingPurchase(false);
      }
    }
  };

  const deletePurchase = (purchase: FarmerPurchase) => {
    Alert.alert(
      'Delete Purchase',
      `Delete purchase from ${purchase.farmerName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (!userId) {
                Alert.alert('Error', 'Not signed in');
                return;
              }
              await FarmerPurchaseService.delete(userId, purchase.id!);
              loadData();
            } catch (error) {
              Alert.alert('Error', 'Failed to delete purchase');
            }
          },
        },
      ]
    );
  };

  const openPaymentModal = (supply: DayWiseFarmerSupply) => {
    setPayingSupply(supply);
    const pendingAmount = Math.max(0, supply.totalPayable - supply.totalPaid);
    setPaymentAmount(pendingAmount.toFixed(2));
    setPaymentMethod('cash');
    setPaymentDateOption('today');
    setPaymentModalVisible(true);
  };

  const getSupplyPurchases = (supply: DayWiseFarmerSupply): FarmerPurchase[] => {
    return supply.sourcePurchases;
  };

  const saveFarmerPayment = async () => {
    if (farmerPaymentSubmittingRef.current) return;
    farmerPaymentSubmittingRef.current = true;

    // Start loading state - guaranteed to be cleared in finally block
    if (isMountedRef.current) {
      setIsSavingFarmerPayment(true);
    }

    try {
      if (!payingSupply) {
        return;
      }

      const outstanding = Math.max(0, payingSupply.totalPayable - payingSupply.totalPaid);
      
      if (outstanding <= 0) {
        if (isMountedRef.current) {
          setPaymentModalVisible(false);
          setPayingSupply(null);
        }
        return;
      }

      const amt = parseFloat(paymentAmount);
      if (isNaN(amt) || amt <= 0) {
        Alert.alert('Error', 'Please enter a valid payment amount');
        return;
      }

      if (amt - outstanding > 0.000001) {
        Alert.alert('Error', `Payment cannot exceed net payable. Max Rs ${outstanding.toFixed(2)}`);
        return;
      }

      // Business rule (audit-safe): settlement pays the full net payable so pending becomes zero
      if (amt + 0.000001 < outstanding) {
        Alert.alert('Error', `Full settlement required. Please enter Rs ${outstanding.toFixed(2)} to clear pending.`);
        return;
      }

      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        return;
      }

      const date = new Date();
      if (paymentDateOption === 'yesterday') {
        date.setDate(date.getDate() - 1);
      }

      // Find one of the source purchases for this farmer+date for payment record
      const sourcePurchase = payingSupply.sourcePurchases[0];
      
      const paymentData = {
        farmerId: payingSupply.farmerId,
        farmerName: payingSupply.farmerName,
        purchaseId: sourcePurchase.id, // Reference to one of the source purchases
        amount: Math.min(amt, outstanding),
        paymentMethod,
        paymentDate: Timestamp.fromDate(date),
        createdAt: Timestamp.now(),
      };

      // Save payment to Firestore
      const farmerPaymentId = await FarmerPaymentService.add(userId, paymentData);

      // Update ALL source purchases to paid status since we're doing full settlement
      for (const purchase of payingSupply.sourcePurchases) {
        await FarmerPurchaseService.update(userId, purchase.id!, {
          paidAmount: purchase.totalAmount || 0, // Mark each purchase as fully paid
          paymentStatus: 'paid',
        });
      }

      // Emit refresh events to update related screens
      refreshBus.emit('farmers');
      refreshBus.emit('payments');
      refreshBus.emit('dashboard');

      // Close modal and refresh data
      if (isMountedRef.current) {
        setPaymentModalVisible(false);
        setPayingSupply(null);
        await loadData();
      }

      // Handle printing - use first source purchase for legacy print format
      const printerSettings = await PrinterStorage.getPreferences();
      if (printerSettings.printPayment === false) {
        Alert.alert('Success', 'Farmer payment recorded successfully!');
        return;
      }

      const farmer = farmers.find(f => f.id === payingSupply.farmerId) || {
        id: payingSupply.farmerId,
        name: payingSupply.farmerName,
        phone: '',
      };

      const paymentToPrint = { ...paymentData, id: farmerPaymentId };

      if (printerSettings.autoPrint) {
        try {
          await PrintService.printFarmerPaymentReceipt(paymentToPrint, farmer, sourcePurchase);
          Alert.alert('Success', 'Farmer payment recorded and printed successfully!');
        } catch (error) {
          console.error('Error printing farmer payment receipt:', error);
          const message = error instanceof Error ? error.message : String(error);
          Alert.alert('Print Error', message || 'Failed to print receipt');
        }
        return;
      }

      // Show optional print dialog (non-blocking)
      Alert.alert('Success', 'Farmer payment recorded successfully! Would you like to print a bill?', [
        {
          text: 'No Bill',
          style: 'cancel',
        },
        {
          text: 'Print Bill',
          onPress: async () => {
            try {
              await PrintService.printFarmerPaymentReceipt(paymentToPrint, farmer, sourcePurchase);
            } catch (error) {
              console.error('Error printing farmer payment receipt:', error);
              const message = error instanceof Error ? error.message : String(error);
              Alert.alert('Print Error', message || 'Failed to print receipt');
            }
          },
        },
      ]);

    } catch (error) {
      console.error('Error recording farmer payment:', error);
      Alert.alert('Error', 'Failed to record farmer payment');
    } finally {
      // MANDATORY: Always clear loading state even if navigation/errors occur
      farmerPaymentSubmittingRef.current = false;
      if (isMountedRef.current) {
        setIsSavingFarmerPayment(false);
      }
    }
  };

  const renderSupplyItem = ({ item }: { item: DayWiseFarmerSupply }) => {
    const supplyDate = new Date(item.date);
    const outstanding = Math.max(0, item.totalPayable - item.totalPaid);
    const status = (outstanding <= 0 ? 'paid' : 'pending') as 'paid' | 'pending';

    const isExpanded = expandedSupplyKey === item.key;

    return (
      <TouchableOpacity
        style={styles.supplyCard}
        onPress={() => {
          setExpandedSupplyKey(prev => (prev === item.key ? null : item.key));
        }}
        onLongPress={() => openSupplyDetails(item)}
      >
        <View style={styles.supplyHeader}>
          <View style={styles.supplyHeaderLeft}>
            <Text style={styles.farmerName}>{item.farmerName}</Text>
            <Text style={styles.supplyDate}>
              {supplyDate.toLocaleDateString()} • {item.sourcePurchases.length} supply{item.sourcePurchases.length === 1 ? '' : 'supplies'}
            </Text>
            <Text style={styles.quantityText}>Total Supplied: Rs {item.totalSupplied.toFixed(2)} • Tap to {isExpanded ? 'hide' : 'view'}</Text>
          </View>
          <View style={styles.supplyHeaderRight}>
            <View style={styles.priceBadge}>
              <Text style={styles.priceText}>Net Rs {item.totalPayable.toFixed(2)}</Text>
            </View>
            <Text
              style={[
                styles.paymentStatusBadge,
                status === 'paid' ? styles.paymentStatusPaid : styles.paymentStatusPending,
              ]}
            >
              {status === 'paid' ? 'PAID' : 'PENDING'}
            </Text>
            {status === 'pending' && (
              <>
                <Text style={styles.pendingAmountText}>Pending: Rs {outstanding.toFixed(2)}</Text>
                <TouchableOpacity
                  style={styles.recordPaymentButton}
                  onPress={() => openPaymentModal(item)}
                >
                  <Text style={styles.recordPaymentButtonText}>💳 Record Payment</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        {isExpanded && (
          <View style={styles.productInfo}>
            <Text style={styles.sectionTitle}>Supply Breakdown</Text>
            {item.productBreakdown.map((pb, idx) => (
              <View key={`${pb.productId}-${idx}`} style={{ marginBottom: 8 }}>
                <Text style={styles.productName}>🍄 {pb.productName}</Text>
                <Text style={styles.quantityText}>
                  Total: {pb.totalQuantity} {pb.unit} @ Avg Rs {pb.averagePrice.toFixed(2)}/{pb.unit}
                </Text>
                <Text style={styles.quantityText}>Value: Rs {pb.totalValue.toFixed(2)}</Text>
                {pb.returnedQuantity > 0 && (
                  <Text style={styles.quantityText}>
                    Returned: {pb.returnedQuantity} {pb.unit} • Return Value: Rs {pb.returnedValue.toFixed(2)}
                  </Text>
                )}
              </View>
            ))}
            
            <View style={styles.totalContainer}>
              <Text style={styles.totalLabel}>Summary:</Text>
              <Text style={styles.totalValue}>
                Supplied Rs {item.totalSupplied.toFixed(2)} - Returned Rs {item.totalReturned.toFixed(2)} = Net Rs {item.totalPayable.toFixed(2)}
              </Text>
            </View>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const openSupplyDetails = (supply: DayWiseFarmerSupply) => {
    Alert.alert(
      `${supply.farmerName} - ${new Date(supply.date).toLocaleDateString()}`,
      `Original Supplies: ${supply.sourcePurchases.length}\nTotal Supplied: Rs ${supply.totalSupplied.toFixed(2)}\nTotal Returned: Rs ${supply.totalReturned.toFixed(2)}\nNet Payable: Rs ${supply.totalPayable.toFixed(2)}`,
      [
        { text: 'OK', style: 'default' },
        { text: 'View Individual Bills', onPress: () => showIndividualSupplies(supply) },
      ]
    );
  };

  const showIndividualSupplies = (supply: DayWiseFarmerSupply) => {
    const details = supply.sourcePurchases.map((purchase, idx) => {
      const purchaseDate = purchase.purchaseDate?.toDate ? purchase.purchaseDate.toDate() : new Date();
      return `${idx + 1}. ${purchaseDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - Rs ${(purchase.totalAmount || 0).toFixed(2)}`;
    }).join('\n');
    
    Alert.alert(
      `Individual Supplies - ${supply.farmerName}`,
      details,
      [{ text: 'OK' }]
    );
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  const visibleSupplies = dayWiseSupplies.filter(s => {
    const q = purchaseSearch.trim().toLowerCase();
    if (!q) return true;
    return (s.farmerName || '').toLowerCase().includes(q);
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📥 Farmer Supplies</Text>
        <Text style={styles.headerSubtitle}>{dayWiseSupplies.length} Day-wise Entries • {purchases.length} Total Supplies</Text>
      </View>

      <TextInput
        style={styles.searchInput}
        value={purchaseSearch}
        onChangeText={setPurchaseSearch}
        placeholder="Search farmer by name"
      />

      <FlatList
        data={visibleSupplies}
        renderItem={renderSupplyItem}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No supplies recorded yet</Text>
            <Text style={styles.emptySubtext}>Tap + to record a supply</Text>
          </View>
        }
      />

      <TouchableOpacity
        style={styles.addButton}
        onPress={openNewSupplyModal}
      >
        <Text style={styles.addButtonText}>+</Text>
      </TouchableOpacity>

      {/* New Supply Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <KeyboardAwareScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
              enableOnAndroid={true}
              extraScrollHeight={20}
            >
              <Text style={styles.modalTitle}>Record Supply</Text>

              {/* Farmer Selection */}
              <Text style={styles.label}>Select Farmer *</Text>
              <TextInput
                style={styles.searchInput}
                value={farmerSearch}
                onChangeText={(text) => {
                  setFarmerSearch(text);
                  const trimmed = text.trim();
                  if (!trimmed) {
                    setSelectedFarmer(null);
                    return;
                  }
                  if (
                    selectedFarmer &&
                    trimmed.toLowerCase() !== selectedFarmer.name.trim().toLowerCase()
                  ) {
                    setSelectedFarmer(null);
                  }
                }}
                placeholder="Search farmer by name"
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
              >
                {farmers
                  .filter(f => {
                    const q = farmerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return f.name.toLowerCase().includes(q);
                  })
                  .map((farmer) => (
                  <TouchableOpacity
                    key={farmer.id}
                    style={[
                      styles.chip,
                      selectedFarmer?.id === farmer.id && styles.chipSelected,
                    ]}
                    onPress={() => {
                      setSelectedFarmer(farmer);
                      setFarmerSearch(farmer.name);
                    }}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selectedFarmer?.id === farmer.id && styles.chipTextSelected,
                      ]}
                    >
                      {farmer.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Product Selection */}
              <Text style={styles.label}>Select Product *</Text>
              <TextInput
                style={styles.searchInput}
                value={productSearch}
                onChangeText={(text) => {
                  setProductSearch(text);
                  const trimmed = text.trim();
                  if (!trimmed) {
                    setSelectedProduct(null);
                    return;
                  }
                  if (
                    selectedProduct &&
                    trimmed.toLowerCase() !== selectedProduct.name.trim().toLowerCase()
                  ) {
                    setSelectedProduct(null);
                  }
                }}
                placeholder="Search product by name"
              />
              <View style={styles.productsGrid}>
                {products
                  .filter(p => {
                    const q = productSearch.trim().toLowerCase();
                    if (!q) return true;
                    return p.name.toLowerCase().includes(q);
                  })
                  .map((product) => (
                  <TouchableOpacity
                    key={product.id}
                    style={[
                      styles.productChip,
                      selectedProduct?.id === product.id && styles.productChipSelected,
                    ]}
                    onPress={() => handleProductSelect(product)}
                  >
                    <Text
                      style={[
                        styles.productChipText,
                        selectedProduct?.id === product.id && styles.productChipTextSelected,
                      ]}
                    >
                      {product.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Quantity */}
              <Text style={styles.label}>
                Quantity ({selectedProduct?.unit || 'unit'}) *
              </Text>
              <TextInput
                style={styles.input}
                value={quantity}
                onChangeText={setQuantity}
                placeholder="Enter quantity"
                keyboardType="numeric"
              />

              {/* Price Per Unit */}
              <Text style={styles.label}>
                Price per {selectedProduct?.unit || 'unit'} (Rs) *
              </Text>
              <TextInput
                style={styles.input}
                value={pricePerUnit}
                onChangeText={setPricePerUnit}
                placeholder="Enter price"
                keyboardType="numeric"
              />

              <TouchableOpacity
                style={styles.addItemButton}
                onPress={addPurchaseItem}
              >
                <Text style={styles.addItemButtonText}>+ Add Item</Text>
              </TouchableOpacity>

              {purchaseItems.length > 0 && (
                <>
                  <Text style={styles.label}>Items</Text>
                  {purchaseItems.map(item => (
                    <View key={item.productId} style={styles.itemRow}>
                      <View style={styles.itemInfo}>
                        <Text style={styles.itemName}>{item.productName}</Text>
                        <View style={styles.itemControls}>
                          <TouchableOpacity
                            onPress={() => updatePurchaseItemQuantity(item.productId, -1)}
                            style={styles.quantityButton}
                          >
                            <Text style={styles.quantityButtonText}>−</Text>
                          </TouchableOpacity>
                          <TextInput
                            style={styles.itemQuantityInput}
                            value={purchaseItemQuantityInputs[item.productId] ?? String(item.quantity)}
                            onChangeText={(text) => handlePurchaseItemQuantityInput(item.productId, text)}
                            onBlur={() => syncPurchaseItemQuantityInputFromState(item.productId)}
                            keyboardType="numeric"
                            placeholder="0"
                          />
                          <Text style={styles.itemUnitText}>{item.unit}</Text>
                          <TouchableOpacity
                            onPress={() => updatePurchaseItemQuantity(item.productId, 1)}
                            style={styles.quantityButton}
                          >
                            <Text style={styles.quantityButtonText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <View style={styles.itemPriceContainer}>
                        <Text style={styles.itemPriceLabel}>Price</Text>
                        <TextInput
                          style={styles.priceInput}
                          value={item.pricePerUnit.toString()}
                          onChangeText={(text) =>
                            updatePurchaseItemPrice(item.productId, parseFloat(text) || 0)
                          }
                          keyboardType="numeric"
                        />
                        <Text style={styles.itemTotal}>Rs {item.totalPrice.toFixed(2)}</Text>
                      </View>
                    </View>
                  ))}

                  <View style={styles.totalContainer}>
                    <Text style={styles.totalLabel}>Total Amount:</Text>
                    <Text style={styles.totalValue}>Rs {calculatePurchaseTotal().toFixed(2)}</Text>
                  </View>
                </>
              )}

              {/* Single-line total preview removed (multi-item total shown above) */}

              {/* Farmer Payment Status */}
              <Text style={styles.label}>Farmer Payment *</Text>
              <View style={styles.paymentStatusRow}>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentStatus === 'pending' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentStatus('pending')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentStatus === 'pending' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    ⏳ Pending
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentStatus === 'paid' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentStatus('paid')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentStatus === 'paid' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    ✅ Paid Today
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Notes */}
              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Add notes..."
                multiline
                numberOfLines={3}
              />

              {/* Buttons */}
              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.button, styles.cancelButton, isSavingPurchase && { opacity: 0.6 }]}
                  onPress={() => setModalVisible(false)}
                  disabled={isSavingPurchase}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton, isSavingPurchase && { opacity: 0.6 }]}
                  onPress={savePurchase}
                  disabled={isSavingPurchase}
                >
                  {isSavingPurchase ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Save Purchase</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>

      {/* Record Farmer Payment Modal */}
      <Modal
        visible={paymentModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setPaymentModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <KeyboardAwareScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 24 }}
              enableOnAndroid={true}
              extraScrollHeight={20}
            >
              <Text style={styles.modalTitle}>Record Farmer Payment</Text>

              <Text style={styles.label}>Farmer</Text>
              <Text style={styles.readonlyText}>{payingSupply?.farmerName || '-'}</Text>

              <Text style={styles.label}>Day-wise Supply Summary</Text>
              {payingSupply && (() => {
                const pending = Math.max(0, payingSupply.totalPayable - payingSupply.totalPaid);
                const overpaid = Math.max(0, payingSupply.totalPaid - payingSupply.totalPayable);
                return (
                  <>
                    <Text style={styles.readonlyText}>
                      Date: {new Date(payingSupply.date).toLocaleDateString()}
                    </Text>
                    <Text style={styles.readonlyText}>
                      Total Supplied: Rs {payingSupply.totalSupplied.toFixed(2)}
                    </Text>
                    <Text style={styles.readonlyText}>
                      Total Returned: Rs {payingSupply.totalReturned.toFixed(2)}
                    </Text>
                    <Text style={styles.readonlyText}>
                      Net Payable: Rs {payingSupply.totalPayable.toFixed(2)}
                    </Text>
                    {pending > 0 ? (
                      <Text style={styles.pendingAmountText}>Pending: Rs {pending.toFixed(2)}</Text>
                    ) : overpaid > 0 ? (
                      <Text style={styles.pendingAmountText}>Overpaid (Credit): Rs {overpaid.toFixed(2)}</Text>
                    ) : (
                      <Text style={styles.pendingAmountText}>Pending: Rs 0.00</Text>
                    )}
                  </>
                );
              })()}

              {payingSupply && (
                <View style={styles.returnsBox}>
                  <Text style={styles.sectionTitle}>Product Breakdown</Text>
                  {payingSupply.productBreakdown.map((pb, idx) => (
                    <View key={`${pb.productId}-${idx}`} style={styles.returnRow}>
                      <Text style={styles.returnName}>{pb.productName}</Text>
                      <Text style={styles.returnMeta}>
                        Supplied: {pb.totalQuantity} {pb.unit} @ Avg Rs {pb.averagePrice.toFixed(2)}
                      </Text>
                      <Text style={styles.returnMeta}>Value: Rs {pb.totalValue.toFixed(2)}</Text>
                      {pb.returnedQuantity > 0 && (
                        <Text style={styles.returnMeta}>
                          Returned: {pb.returnedQuantity} {pb.unit} • Return Value: Rs {pb.returnedValue.toFixed(2)}
                        </Text>
                      )}
                    </View>
                  ))}

                  <Text style={[styles.sectionTitle, { marginTop: 10 }]}>Individual Supplies</Text>
                  {payingSupply.sourcePurchases.map((purchase, idx) => {
                    const purchaseDate = purchase.purchaseDate?.toDate ? purchase.purchaseDate.toDate() : new Date();
                    return (
                      <View key={idx} style={styles.returnRow}>
                        <Text style={styles.returnName}>
                          {purchaseDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                        <Text style={styles.returnMeta}>
                          Supply Value: Rs {(purchase.totalAmount || 0).toFixed(2)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              <Text style={styles.label}>Payment Amount (Rs) *</Text>
              <TextInput
                style={styles.input}
                value={paymentAmount}
                onChangeText={setPaymentAmount}
                placeholder="Enter amount"
                keyboardType="numeric"
              />

              <Text style={styles.label}>Payment Method</Text>
              <View style={styles.paymentStatusRow}>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentMethod === 'cash' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentMethod('cash')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentMethod === 'cash' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    💵 Cash
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentMethod === 'bank' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentMethod('bank')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentMethod === 'bank' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    🏦 Bank
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentMethod === 'card' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentMethod('card')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentMethod === 'card' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    💳 Card
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Payment Date</Text>
              <View style={styles.paymentStatusRow}>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentDateOption === 'today' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentDateOption('today')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentDateOption === 'today' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    Today
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.paymentStatusChip,
                    paymentDateOption === 'yesterday' && styles.paymentStatusChipSelected,
                  ]}
                  onPress={() => setPaymentDateOption('yesterday')}
                >
                  <Text
                    style={[
                      styles.paymentStatusChipText,
                      paymentDateOption === 'yesterday' && styles.paymentStatusChipTextSelected,
                    ]}
                  >
                    Yesterday
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.button, styles.cancelButton, isSavingFarmerPayment && { opacity: 0.6 }]}
                  onPress={() => setPaymentModalVisible(false)}
                  disabled={isSavingFarmerPayment}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton, isSavingFarmerPayment && { opacity: 0.6 }]}
                  onPress={saveFarmerPayment}
                  disabled={isSavingFarmerPayment}
                >
                  {isSavingFarmerPayment ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Save Payment</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  list: {
    padding: 15,
  },
  supplyCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  supplyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  supplyHeaderLeft: {
    flex: 1,
  },
  supplyHeaderRight: {
    alignItems: 'flex-end',
    gap: 8,
  },
  farmerName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 4,
  },
  supplyDate: {
    fontSize: 13,
    color: '#7f8c8d',
  },
  priceBadge: {
    backgroundColor: '#27ae60',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  priceText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  paymentStatusBadge: {
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    overflow: 'hidden',
  },
  paymentStatusPaid: {
    backgroundColor: '#d5f5e3',
    color: '#27ae60',
  },
  paymentStatusPending: {
    backgroundColor: '#fadbd8',
    color: '#e74c3c',
  },
  productInfo: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#ecf0f1',
    marginBottom: 8,
  },
  productName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 4,
  },
  quantityText: {
    fontSize: 14,
    color: '#7f8c8d',
  },
  notesText: {
    fontSize: 13,
    color: '#7f8c8d',
    fontStyle: 'italic',
  },
  pendingAmountText: {
    fontSize: 12,
    color: '#e74c3c',
    fontWeight: '700',
    marginTop: 6,
  },
  recordPaymentButton: {
    backgroundColor: '#ecf0f1',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  recordPaymentButtonText: {
    color: '#2c3e50',
    fontSize: 12,
    fontWeight: '800',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 18,
    color: '#95a5a6',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#bdc3c7',
  },
  addButton: {
    position: 'absolute',
    right: 20,
    bottom: 80,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#27ae60',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 8,
  },
  addButtonText: {
    fontSize: 32,
    color: '#fff',
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '90%',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 10,
    marginTop: 15,
  },
  searchInput: {
    backgroundColor: '#f5f5f5',
    padding: 12,
    borderRadius: 10,
    fontSize: 16,
    marginBottom: 10,
    color: '#000',
  },
  chipScroll: {
    marginBottom: 10,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#ecf0f1',
    marginRight: 10,
  },
  chipSelected: {
    backgroundColor: '#27ae60',
  },
  chipText: {
    fontSize: 14,
    color: '#2c3e50',
    fontWeight: '600',
  },
  chipTextSelected: {
    color: '#fff',
  },
  productsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  productChip: {
    backgroundColor: '#3498db',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 8,
  },
  productChipSelected: {
    backgroundColor: '#27ae60',
  },
  productChipText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  productChipTextSelected: {
    color: '#fff',
  },

  addItemButton: {
    backgroundColor: '#27ae60',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 5,
    marginBottom: 10,
  },
  addItemButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },

  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#ecf0f1',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  itemInfo: {
    flex: 1,
    paddingRight: 12,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#2c3e50',
    marginBottom: 8,
  },
  itemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  quantityButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ecf0f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityButtonText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#2c3e50',
  },
  itemQuantityText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2c3e50',
  },
  itemQuantityInput: {
    width: 90,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    backgroundColor: '#fff',
    textAlign: 'center',
    color: '#000',
  },
  itemUnitText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2c3e50',
  },
  itemPriceContainer: {
    width: 120,
    alignItems: 'flex-end',
  },
  itemPriceLabel: {
    fontSize: 12,
    color: '#7f8c8d',
    marginBottom: 6,
  },
  priceInput: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    backgroundColor: '#fff',
    textAlign: 'right',
    marginBottom: 6,
    color: '#000',
  },
  itemTotal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2c3e50',
  },
  totalContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#d5f4e6',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 15,
    color: '#000',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  totalPreview: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#d5f4e6',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
  },
  totalValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
  },
  readonlyText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2c3e50',
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 12,
  },
  paymentStatusRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  paymentStatusChip: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    borderWidth: 2,
    borderColor: '#ecf0f1',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  paymentStatusChipSelected: {
    borderColor: '#27ae60',
    backgroundColor: '#eafaf1',
  },
  paymentStatusChipText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2c3e50',
  },
  paymentStatusChipTextSelected: {
    color: '#27ae60',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
    marginBottom: 20,
  },
  button: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#ecf0f1',
  },
  cancelButtonText: {
    color: '#2c3e50',
    fontSize: 16,
    fontWeight: '600',
  },
  saveButton: {
    backgroundColor: '#27ae60',
  },
  saveButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },

  // Reuse the same visual language as other screens for read-only breakdown sections.
  returnsBox: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ecf0f1',
    marginTop: 10,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2c3e50',
    marginBottom: 10,
  },
  returnRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#ecf0f1',
  },
  returnName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2c3e50',
  },
  returnMeta: {
    fontSize: 12,
    color: '#7f8c8d',
    marginTop: 2,
  },
});

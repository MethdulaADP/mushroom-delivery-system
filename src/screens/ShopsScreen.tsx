import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { ShopService } from '../services/ShopService';
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import { Delivery, Payment, Shop } from '../types';
import { formatCurrency } from '../utils/format';
import { useAuth } from '../context/AuthContext';
import { computeDeliverySettlement, indexShopPayments } from '../services/AccountingService';
import { refreshBus } from '../services/RefreshBus';

export default function ShopsScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingShop, setEditingShop] = useState<Shop | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [insightVisible, setInsightVisible] = useState(false);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightShop, setInsightShop] = useState<Shop | null>(null);
  const [insightData, setInsightData] = useState<{
    pendingAmount: number;
    deliveriesCount: number;
    lastDeliveryDate: Date | null;
    lastPaymentDate: Date | null;
    pendingInvoices: (Delivery & { computedOutstanding: number })[];
    recentDeliveries: Delivery[];
    recentPayments: Payment[];
    allPayments: Payment[]; // For accounting calculations
  } | null>(null);
  
  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useFocusEffect(
    React.useCallback(() => {
      if (!userId) return;
      loadShops();
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'shops', 'dashboard', 'deliveries', 'payments'].includes(evt.topic)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadShops();
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const loadShops = async () => {
    try {
      setLoading(true);
      if (!userId) return;
      const data = await ShopService.getAll(userId);
      setShops(data);
    } catch (error: any) {
      Alert.alert('Error', error.message);
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingShop(null);
    setName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setModalVisible(true);
  };

  const openEditModal = (shop: Shop) => {
    submittingRef.current = false;
    setIsSubmitting(false);
    setEditingShop(shop);
    setName(shop.name);
    setPhone(shop.phone);
    setAddress(shop.address || '');
    setNotes(shop.notes || '');
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!name.trim() || !phone.trim()) {
      Alert.alert('Error', 'Please enter shop name and phone number');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    try {
      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      if (editingShop) {
        await ShopService.update(userId, editingShop.id!, {
          name: name.trim(),
          phone: phone.trim(),
          address: address.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        Alert.alert('Success', 'Shop updated successfully');
      } else {
        await ShopService.add(userId, {
          name: name.trim(),
          phone: phone.trim(),
          address: address.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        Alert.alert('Success', 'Shop added successfully');
      }
      setModalVisible(false);
      loadShops();
      submittingRef.current = false;
      setIsSubmitting(false);
    } catch (error: any) {
      Alert.alert('Error', error.message);
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDelete = (shop: Shop) => {
    Alert.alert(
      'Delete Shop',
      `Are you sure you want to delete "${shop.name}"?`,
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
              await ShopService.delete(userId, shop.id!);
              Alert.alert('Success', 'Shop deleted successfully');
              loadShops();
            } catch (error: any) {
              Alert.alert('Error', error.message);
            }
          },
        },
      ]
    );
  };

  const filteredShops = shops.filter(
    shop =>
      shop.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      shop.phone.includes(searchQuery)
  );

  const toDateSafe = (value: any): Date | null => {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === 'function') return value.toDate();
    return null;
  };

  const formatDate = (d: Date | null) => {
    if (!d) return '—';
    const date = d.toLocaleDateString();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `${date} ${time}`;
  };

  const openShopInsight = async (shop: Shop) => {
    try {
      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        return;
      }
      setInsightShop(shop);
      setInsightData(null);
      setInsightVisible(true);
      setInsightLoading(true);

      // Add timeout protection for the queries
      const timeoutMs = 15000; // 15 seconds max
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Loading took too long. Please check your connection and try again.')), timeoutMs);
      });

      const dataPromise = Promise.all([
        DeliveryService.getByShopId(userId, shop.id!),
        PaymentService.getByShopId(userId, shop.id!),
      ]);

      const [deliveries, payments] = await Promise.race([dataPromise, timeoutPromise]) as [Delivery[], Payment[]];

      const sortedDeliveries = [...(deliveries as Delivery[])].sort((a, b) => {
        const aT = toDateSafe((a as any).deliveryDate)?.getTime() || 0;
        const bT = toDateSafe((b as any).deliveryDate)?.getTime() || 0;
        return bT - aT;
      });

      const sortedPayments = [...(payments as Payment[])].sort((a, b) => {
        const aT = toDateSafe((a as any).paymentDate)?.getTime() || 0;
        const bT = toDateSafe((b as any).paymentDate)?.getTime() || 0;
        return bT - aT;
      });

      const deliveriesCount = (deliveries as Delivery[]).length;

      // Index payments for this shop
      const { byDeliveryId } = indexShopPayments(payments as Payment[]);

      const pendingInvoicesWithOutstanding = (deliveries as Delivery[])
        .map(d => {
          if (!d.id) return null;
          const paid = byDeliveryId.get(String(d.id)) || 0;
          const settlement = computeDeliverySettlement(d, paid, (d as any)?.paidAmount);
          if (settlement.outstanding <= 0.000001) return null;
          return { ...d, computedOutstanding: settlement.outstanding };
        })
        .filter((d): d is Delivery & { computedOutstanding: number } => d !== null)
        .sort((a, b) => {
          const aT = toDateSafe((a as any).deliveryDate)?.getTime() || 0;
          const bT = toDateSafe((b as any).deliveryDate)?.getTime() || 0;
          return aT - bT; // oldest first
        });

      const pendingAmount = pendingInvoicesWithOutstanding.reduce((sum, d) => sum + d.computedOutstanding, 0);

      const lastDeliveryDate = sortedDeliveries.length
        ? toDateSafe((sortedDeliveries[0] as any).deliveryDate)
        : null;

      const lastPaymentDate = sortedPayments.length
        ? toDateSafe((sortedPayments[0] as any).paymentDate)
        : null;

      setInsightData({
        pendingAmount,
        deliveriesCount,
        lastDeliveryDate,
        lastPaymentDate,
        pendingInvoices: pendingInvoicesWithOutstanding,
        recentDeliveries: sortedDeliveries.slice(0, 5),
        recentPayments: sortedPayments.slice(0, 5),
        allPayments: payments as Payment[], // Store all payments for calculations
      });
    } catch (error: any) {
      console.error('Error loading shop insight:', error);
      Alert.alert('Error', error?.message || 'Failed to load shop insight');
      setInsightVisible(false);
    } finally {
      setInsightLoading(false);
    }
  };

  const collectPaymentForShop = (shop: Shop, invoice?: Delivery) => {
    if (!shop.id) return;
    // For now, just navigate to payments - the PaymentService will compute the correct outstanding amount
    navigation.navigate('Payments', {
      preselectShopId: shop.id,
      preselectDeliveryId: invoice?.id,
      prefillNonce: `${Date.now()}`,
    });

    // Close the shop detail modal to keep flow natural.
    setInsightVisible(false);
  };

  const renderShopItem = ({ item }: { item: Shop }) => (
    <TouchableOpacity
      style={styles.shopCard}
      onPress={() => openShopInsight(item)}
      onLongPress={() => handleDelete(item)}
    >
      <View style={styles.shopHeader}>
        <Text style={styles.shopName}>{item.name}</Text>
        <TouchableOpacity
          style={styles.editButton}
          onPress={(e: any) => {
            e?.stopPropagation?.();
            openEditModal(item);
          }}
        >
          <Text style={styles.editButtonText}>Edit</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.shopPhone}>📞 {item.phone}</Text>
      {item.address && (
        <Text style={styles.shopAddress}>📍 {item.address}</Text>
      )}
      {item.notes && <Text style={styles.shopNotes}>📝 {item.notes}</Text>}
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>🏪 Shops</Text>
        <Text style={styles.headerSubtitle}>
          {shops.length} {shops.length === 1 ? 'Shop' : 'Shops'}
        </Text>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search shops..."
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      {/* Shop List */}
      <FlatList
        data={filteredShops}
        keyExtractor={item => item.id || ''}
        renderItem={renderShopItem}
        contentContainerStyle={styles.listContainer}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No shops yet</Text>
            <Text style={styles.emptySubtext}>
              Tap the + button to add your first shop
            </Text>
          </View>
        }
      />

      {/* Add Button */}
      <TouchableOpacity style={styles.addButton} onPress={openAddModal}>
        <Text style={styles.addButtonText}>+</Text>
      </TouchableOpacity>

      {/* Add/Edit Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <KeyboardAwareScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 24 }}
              enableOnAndroid={true}
              extraScrollHeight={20}
            >
              <Text style={styles.modalTitle}>
                {editingShop ? 'Edit Shop' : 'Add New Shop'}
              </Text>

              <Text style={styles.label}>Shop Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter shop name"
                value={name}
                onChangeText={setName}
              />

              <Text style={styles.label}>Phone Number *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter phone number"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />

              <Text style={styles.label}>Address (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter address"
                value={address}
                onChangeText={setAddress}
                multiline
              />

              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Enter notes"
                value={notes}
                onChangeText={setNotes}
                multiline
                numberOfLines={3}
              />

              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.cancelButton, isSubmitting && { opacity: 0.6 }]}
                  onPress={() => setModalVisible(false)}
                  disabled={isSubmitting}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButton, styles.saveButton, isSubmitting && { opacity: 0.6 }]}
                  onPress={handleSave}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>Save</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>

      {/* Quick Shop Insight Modal */}
      <Modal
        visible={insightVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setInsightVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.insightModalContent}>
            <View style={styles.insightHeader}>
              <Text style={styles.insightTitle}>{insightShop?.name || 'Shop'}</Text>
              <TouchableOpacity onPress={() => setInsightVisible(false)}>
                <Text style={styles.insightClose}>Close</Text>
              </TouchableOpacity>
            </View>

            {insightLoading ? (
              <View style={styles.insightLoading}>
                <ActivityIndicator size="large" color="#27ae60" />
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.insightBody}>
                  <View style={styles.insightRow}>
                    <Text style={styles.insightLabel}>Pending Amount</Text>
                    <Text
                      style={[
                        styles.insightValue,
                        { color: (insightData?.pendingAmount || 0) > 0 ? '#e74c3c' : '#27ae60' },
                      ]}
                    >
                      {formatCurrency(insightData?.pendingAmount || 0, 2)}
                    </Text>
                  </View>
                  <View style={styles.insightRow}>
                    <Text style={styles.insightLabel}>Number of Deliveries</Text>
                    <Text style={styles.insightValue}>{insightData?.deliveriesCount ?? 0}</Text>
                  </View>
                  <View style={styles.insightRow}>
                    <Text style={styles.insightLabel}>Last Delivery</Text>
                    <Text style={styles.insightValue}>{formatDate(insightData?.lastDeliveryDate || null)}</Text>
                  </View>
                  <View style={styles.insightRow}>
                    <Text style={styles.insightLabel}>Last Payment</Text>
                    <Text style={styles.insightValue}>{formatDate(insightData?.lastPaymentDate || null)}</Text>
                  </View>
                </View>

                {(insightData?.pendingAmount || 0) > 0 && insightShop && (
                  <TouchableOpacity
                    style={styles.collectButton}
                    onPress={() => {
                      const firstInvoice = insightData?.pendingInvoices?.[0];
                      collectPaymentForShop(insightShop, firstInvoice);
                    }}
                  >
                    <Text style={styles.collectButtonText}>Collect Payment</Text>
                    <Text style={styles.collectButtonSub}>Opens payment form with this shop</Text>
                  </TouchableOpacity>
                )}

                {/* Pending Invoices */}
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Pending Invoices</Text>
                  {!insightData?.pendingInvoices || insightData.pendingInvoices.length === 0 ? (
                    <Text style={styles.detailMuted}>No pending invoices.</Text>
                  ) : (
                    insightData.pendingInvoices.slice(0, 5).map(inv => {
                      const d = toDateSafe((inv as any).deliveryDate);
                      const outstanding = inv.computedOutstanding;
                      const hasReturns = (inv as any).returnStatus === 'partially_returned';
                      
                      // Get additional breakdown info
                      const paid = (insightData?.allPayments || [])
                        .filter(p => p.deliveryId === inv.id)
                        .reduce((sum, p) => sum + (p.amountPaid || p.amount || 0), 0);
                      const settlement = computeDeliverySettlement(inv, paid, (inv as any)?.paidAmount);
                      
                      return (
                        <TouchableOpacity
                          key={inv.id}
                          style={styles.detailRow}
                          onPress={() => insightShop && collectPaymentForShop(insightShop, inv)}
                        >
                          <View style={styles.detailRowLeft}>
                            <Text style={styles.detailRowTitle}>{inv.invoiceNumber || 'Invoice'}</Text>
                            <Text style={styles.detailRowMeta}>
                              {d ? d.toLocaleDateString() : '—'}
                              {hasReturns ? '  •  PARTIALLY RETURNED' : null}
                            </Text>
                            
                            {/* Show breakdown for pending invoices with returns */}
                            {hasReturns && outstanding > 0 ? (
                              <View style={styles.paymentBreakdownContainer}>
                                <Text style={styles.paymentBreakdownRef}>
                                  Invoice: {formatCurrency(settlement.totalAmount, 2)}
                                </Text>
                                {settlement.returnedValue > 0 && (
                                  <Text style={styles.paymentBreakdownReturns}>
                                    Returns: -{formatCurrency(settlement.returnedValue, 2)}
                                  </Text>
                                )}
                                {settlement.alreadyPaid > 0 && (
                                  <Text style={styles.paymentBreakdownPaid}>
                                    Paid: -{formatCurrency(settlement.alreadyPaid, 2)}
                                  </Text>
                                )}
                              </View>
                            ) : null}
                          </View>
                          <View style={styles.detailRowRightContainer}>
                            <Text style={styles.detailRowRightPrimary}>
                              {formatCurrency(outstanding, 2)}
                            </Text>
                            <Text style={styles.detailRowRightLabel}>Due</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>

                {/* Recent Deliveries */}
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Recent Deliveries</Text>
                  {!insightData?.recentDeliveries || insightData.recentDeliveries.length === 0 ? (
                    <Text style={styles.detailMuted}>No deliveries yet.</Text>
                  ) : (
                    insightData.recentDeliveries.map(d => {
                      const dt = toDateSafe((d as any).deliveryDate);
                      // Calculate accurate outstanding using payment indexing
                      const paid = (insightData?.allPayments || [])
                        .filter(p => p.deliveryId === d.id)
                        .reduce((sum, p) => sum + (p.amountPaid || p.amount || 0), 0);
                      
                      const settlement = computeDeliverySettlement(d, paid, (d as any)?.paidAmount);
                      const outstanding = settlement.outstanding;
                      const hasReturns = (d as any).returnStatus === 'partially_returned';
                      const isPaid = outstanding <= 0.01;
                      
                      return (
                        <View key={d.id} style={styles.detailRowStatic}>
                          <View style={styles.detailRowLeft}>
                            <Text style={styles.detailRowTitle}>{d.invoiceNumber || 'Delivery'}</Text>
                            <Text style={styles.detailRowMeta}>
                              {dt ? formatDate(dt) : '—'}
                              {hasReturns ? '  •  PARTIALLY RETURNED' : null}
                              {isPaid ? '  •  PAID' : null}
                            </Text>
                            
                            {/* Show breakdown for deliveries with returns */}
                            {hasReturns && (
                              <View style={styles.paymentBreakdownContainer}>
                                <Text style={styles.paymentBreakdownRef}>
                                  Invoice: {formatCurrency(settlement.totalAmount, 2)}
                                </Text>
                                <Text style={styles.paymentBreakdownReturns}>
                                  Returns: -{formatCurrency(settlement.returnedValue, 2)}
                                </Text>
                                <Text style={styles.paymentBreakdownNet}>
                                  Payable: {formatCurrency(settlement.netPayableTotal, 2)}
                                </Text>
                              </View>
                            )}
                          </View>
                          <View style={styles.detailRowRightContainer}>
                            <Text style={[styles.detailRowRightPrimary, { color: isPaid ? '#27ae60' : '#e74c3c' }]}>
                              {formatCurrency(outstanding, 2)}
                            </Text>
                            <Text style={styles.detailRowRightLabel}>Outstanding</Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>

                {/* Recent Payments */}
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Recent Payments</Text>
                  {!insightData?.recentPayments || insightData.recentPayments.length === 0 ? (
                    <Text style={styles.detailMuted}>No payments yet.</Text>
                  ) : (
                    insightData.recentPayments.map(p => {
                      const dt = toDateSafe((p as any).paymentDate);
                      // Use the real cash amount - amountPaid if available, fallback to amount
                      const realCash = p.amountPaid || p.amount || 0;
                      const hasBreakdown = !!(p.invoiceTotal && p.invoiceTotal !== realCash) || !!(p.returnedValue && p.returnedValue > 0);
                      
                      return (
                        <View key={p.id} style={styles.detailRowStatic}>
                          <View style={styles.detailRowLeft}>
                            <Text style={styles.detailRowTitle}>
                              {p.invoiceNumber || 'Payment'}{hasBreakdown ? ' • Has Returns' : null}
                            </Text>
                            <Text style={styles.detailRowMeta}>{dt ? formatDate(dt) : '—'}</Text>
                            
                            {/* Show payment breakdown if there are returns */}
                            {hasBreakdown && (
                              <View style={styles.paymentBreakdownContainer}>
                                {!!p.invoiceTotal && (
                                  <Text style={styles.paymentBreakdownRef}>
                                    Invoice: {formatCurrency(p.invoiceTotal, 2)}
                                  </Text>
                                )}
                                {!!p.returnedValue && p.returnedValue > 0 && (
                                  <Text style={styles.paymentBreakdownReturns}>
                                    Returns: -{formatCurrency(p.returnedValue, 2)}
                                  </Text>
                                )}
                              </View>
                            )}
                          </View>
                          <View style={styles.detailRowRightContainer}>
                            <Text style={styles.detailRowRightPrimary}>
                              {formatCurrency(realCash, 2)}
                            </Text>
                            <Text style={styles.detailRowRightLabel}>Cash Received</Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </ScrollView>
            )}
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
  loadingContainer: {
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
  searchContainer: {
    padding: 15,
    backgroundColor: '#fff',
  },
  searchInput: {
    backgroundColor: '#f5f5f5',
    padding: 12,
    borderRadius: 8,
    fontSize: 16,
    color: '#000',
  },
  listContainer: {
    padding: 15,
  },
  shopCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  shopHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  shopName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
  },
  editButton: {
    backgroundColor: '#3498db',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  editButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  shopPhone: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  shopAddress: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  shopNotes: {
    fontSize: 14,
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 40,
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
    bottom: 80,
    right: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#27ae60',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  addButtonText: {
    fontSize: 32,
    color: '#fff',
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '80%',
  },
  insightModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '70%',
  },
  insightHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  insightTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
    paddingRight: 10,
  },
  insightClose: {
    fontSize: 14,
    fontWeight: '800',
    color: '#27ae60',
  },
  insightLoading: {
    paddingVertical: 30,
    alignItems: 'center',
  },
  insightBody: {
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
    padding: 15,
  },
  collectButton: {
    backgroundColor: '#27ae60',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginTop: 12,
    marginBottom: 12,
  },
  collectButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'center',
  },
  collectButtonSub: {
    marginTop: 4,
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.9,
    textAlign: 'center',
  },
  detailCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  detailTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#2c3e50',
    marginBottom: 10,
  },
  detailMuted: {
    color: '#7f8c8d',
    fontSize: 13,
    fontWeight: '600',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#ecf0f1',
  },
  detailRowStatic: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#ecf0f1',
  },
  detailRowLeft: {
    flex: 1,
    paddingRight: 10,
  },
  detailRowTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#2c3e50',
  },
  detailRowMeta: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: '#7f8c8d',
  },
  detailRowRight: {
    fontSize: 13,
    fontWeight: '900',
    color: '#2c3e50',
  },
  detailRowRightContainer: {
    alignItems: 'flex-end',
  },
  detailRowRightPrimary: {
    fontSize: 14,
    fontWeight: '900',
    color: '#2c3e50',
  },
  detailRowRightLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#7f8c8d',
    marginTop: 2,
  },
  // Payment breakdown styles
  paymentBreakdownIndicator: {
    fontSize: 11,
    color: '#f39c12',
    fontStyle: 'italic',
  },
  paymentBreakdownContainer: {
    marginTop: 6,
    paddingLeft: 8,
    borderLeftWidth: 2,
    borderLeftColor: '#ecf0f1',
  },
  paymentBreakdownRef: {
    fontSize: 11,
    color: '#6c757d',
    fontStyle: 'italic',
  },
  paymentBreakdownReturns: {
    fontSize: 11,
    color: '#dc3545',
    fontStyle: 'italic',
  },
  paymentBreakdownNet: {
    fontSize: 11,
    color: '#28a745',
    fontWeight: '600',
    fontStyle: 'italic',
  },
  paymentBreakdownPaid: {
    fontSize: 11,
    color: '#28a745',
    fontStyle: 'italic',
  },
  insightRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ecf0f1',
  },
  insightLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#7f8c8d',
  },
  insightValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2c3e50',
    maxWidth: '55%',
    textAlign: 'right',
  },
  modalTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#000',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  cancelButton: {
    backgroundColor: '#ecf0f1',
  },
  cancelButtonText: {
    color: '#7f8c8d',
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
});

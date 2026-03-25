import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import { Payment, Delivery, Shop } from '../types';
import PaymentService from '../services/PaymentService';
import DeliveryService from '../services/DeliveryService';
import ShopService from '../services/ShopService';
import { refreshBus } from '../services/RefreshBus';
import PrintService from '../services/PrintService';
import { PrinterStorage } from '../services/printer/PrinterStorage';
import { Timestamp } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/format';

export default function PaymentsScreen() {
  const route = useRoute<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const [payments, setPayments] = useState<Payment[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [outstandingDeliveries, setOutstandingDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedShop, setSelectedShop] = useState<Shop | null>(null);
  const [shopSearch, setShopSearch] = useState('');
  const [selectedDelivery, setSelectedDelivery] = useState<Delivery | null>(null);
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'bank'>('cash');
  const [notes, setNotes] = useState('');
  const [shopDeliveries, setShopDeliveries] = useState<Delivery[]>([]);
  const [prefillHandledKey, setPrefillHandledKey] = useState<string | null>(null);
  const [openNewHandled, setOpenNewHandled] = useState(false);

  const uiRef = useRef({
    selectedShop: null as Shop | null,
    selectedDelivery: null as Delivery | null,
    returnedQtyByProductId: {} as Record<string, number>,
  });

  const firstSnapshotsRef = useRef({ payments: false, shops: false, deliveries: false });

  const [returnedQtyByProductId, setReturnedQtyByProductId] = useState<Record<string, number>>({});

  useEffect(() => {
    uiRef.current = { selectedShop, selectedDelivery, returnedQtyByProductId };
  }, [selectedShop, selectedDelivery, returnedQtyByProductId]);

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'deliveries', 'payments', 'dashboard'].includes(evt.topic)) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const [serverPayments, serverShops, serverDeliveries] = await Promise.all([
            PaymentService.getAll(userId, { source: 'server' }),
            ShopService.getAll(userId),
            DeliveryService.getAll(userId, { source: 'server' }),
          ]);

          setPayments(serverPayments);
          setShops(serverShops);

          const outstanding = (serverDeliveries as Delivery[]).filter(d =>
            ['pending', 'partial'].includes((d.paymentStatus as any) || 'pending')
          );
          setOutstandingDeliveries(outstanding);

          const { selectedShop: ss, selectedDelivery: sd } = uiRef.current;
          if (ss?.id) {
            const getTime = (value: any) => {
              if (!value) return 0;
              if (typeof value?.toDate === 'function') return value.toDate().getTime();
              if (typeof value?.seconds === 'number') return value.seconds * 1000;
              const time = new Date(value).getTime();
              return Number.isFinite(time) ? time : 0;
            };
            const nextShopDeliveries = outstanding
              .filter(d => d.shopId === ss.id)
              .sort((a, b) => getTime(b.deliveryDate) - getTime(a.deliveryDate));
            setShopDeliveries(nextShopDeliveries);

            if (sd?.id) {
              const updated = (serverDeliveries as Delivery[]).find(d => d.id === sd.id) || null;
              if (updated) setSelectedDelivery(updated);
            }
          }
        } catch (error) {
          console.error('PaymentsScreen refresh failed:', error);
        }
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;

      firstSnapshotsRef.current = { payments: false, shops: false, deliveries: false };
      setLoading(true);

      const maybeStopLoading = () => {
        const s = firstSnapshotsRef.current;
        if (s.payments && s.shops && s.deliveries) setLoading(false);
      };

      const unsubPayments = PaymentService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.payments = true;
        setPayments(data);
        maybeStopLoading();
      });

      const unsubShops = ShopService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.shops = true;
        setShops(data);
        maybeStopLoading();
      });

      const unsubDeliveries = DeliveryService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.deliveries = true;
        const outstanding = data.filter(d => ['pending', 'partial'].includes((d.paymentStatus as any) || 'pending'));
        setOutstandingDeliveries(outstanding);
        maybeStopLoading();
      });

      // One-shot server refresh (defensive against stale snapshots in some release builds).
      Promise.all([
        PaymentService.getAll(userId, { source: 'server' }),
        DeliveryService.getAll(userId, { source: 'server' }),
      ])
        .then(([serverPayments, serverDeliveries]) => {
          setPayments(serverPayments);
          const outstanding = (serverDeliveries as Delivery[]).filter(d =>
            ['pending', 'partial'].includes((d.paymentStatus as any) || 'pending')
          );
          setOutstandingDeliveries(outstanding);
        })
        .catch(error => console.error('PaymentsScreen server refresh failed:', error));

      return () => {
        unsubPayments();
        unsubShops();
        unsubDeliveries();
      };
    }, [userId])
  );

  const sanitizeNumberInput = (text: string) => {
    const cleaned = text.replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    if (parts.length <= 1) return cleaned;
    return `${parts[0]}.${parts.slice(1).join('')}`;
  };

  const getDeliveredQty = (item: any) => {
    const delivered = Number(item?.deliveredQty ?? item?.quantity) || 0;
    return delivered;
  };

  const getReturnedQty = (item: any) => {
    const pid = String(item?.productId || '');
    if (pid && Object.prototype.hasOwnProperty.call(returnedQtyByProductId, pid)) {
      return Number(returnedQtyByProductId[pid] || 0) || 0;
    }
    return Number(item?.returnedQty || 0) || 0;
  };

  const computePayableTotals = (delivery: Delivery | null) => {
    if (!delivery) {
      return {
        deliveredTotal: 0,
        returnValue: 0,
        payableTotal: 0,
        outstandingAfterReturns: 0,
      };
    }

    const items = delivery.items || [];
    const deliveredTotal = items.reduce((sum, it: any) => {
      const delivered = getDeliveredQty(it);
      const price = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;
      return sum + delivered * price;
    }, 0);

    const returnValue = items.reduce((sum, it: any) => {
      const returned = getReturnedQty(it);
      const price = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;
      return sum + returned * price;
    }, 0);

    const payableTotal = Math.max(0, deliveredTotal - returnValue);
    const paidSoFar = Number((delivery as any).paidAmount || 0) || 0;
    const outstandingAfterReturns = Math.max(0, payableTotal - paidSoFar);

    return { deliveredTotal, returnValue, payableTotal, outstandingAfterReturns };
  };

  useEffect(() => {
    if (!selectedDelivery) return;
    const { outstandingAfterReturns } = computePayableTotals(selectedDelivery);
    setAmount(String(outstandingAfterReturns));
  }, [selectedDelivery, returnedQtyByProductId]);

  useEffect(() => {
    if (!route.params?.openNewPayment) return;
    if (openNewHandled) return;
    openNewPaymentModal();
    setOpenNewHandled(true);
  }, [route.params?.openNewPayment, openNewHandled]);

  useEffect(() => {
    const params = route.params;
    const preselectShopId = params?.preselectShopId as string | undefined;
    if (!preselectShopId) return;

    const key = `${preselectShopId}:${params?.preselectDeliveryId ?? ''}:${params?.prefillAmount ?? ''}:${params?.prefillNonce ?? ''}`;
    if (prefillHandledKey === key) return;
    if (shops.length === 0) return;

    const shop = shops.find(s => s.id === preselectShopId);
    if (!shop) return;

    (async () => {
      openNewPaymentModal();
      const deliveries = await handleShopSelect(shop);

      const preselectDeliveryId = params?.preselectDeliveryId as string | undefined;
      if (preselectDeliveryId) {
        const delivery = deliveries.find(d => d.id === preselectDeliveryId);
        if (delivery) {
          setSelectedDelivery(delivery);
          const prefillAmount = params?.prefillAmount as number | undefined;
          const defaultAmount = prefillAmount ?? delivery.outstandingAmount ?? 0;
          setAmount(defaultAmount.toString());
        }
      }

      setPrefillHandledKey(key);
    })();
  }, [route.params, shops, prefillHandledKey]);

  const openNewPaymentModal = () => {
    setSelectedShop(null);
    setShopSearch('');
    setSelectedDelivery(null);
    setAmount('');
    setPaymentMethod('cash');
    setNotes('');
    setShopDeliveries([]);
    setReturnedQtyByProductId({});
    setModalVisible(true);
  };

  const handleShopSelect = async (shop: Shop): Promise<Delivery[]> => {
    setSelectedShop(shop);
    setShopSearch(shop.name);
    setSelectedDelivery(null);
    setReturnedQtyByProductId({});

    try {
      const getTime = (value: any) => {
        if (!value) return 0;
        if (typeof value?.toDate === 'function') return value.toDate().getTime();
        if (typeof value?.seconds === 'number') return value.seconds * 1000;
        const time = new Date(value).getTime();
        return Number.isFinite(time) ? time : 0;
      };

      const deliveries = outstandingDeliveries
        .filter(d => d.shopId === shop.id)
        .sort((a, b) => getTime(b.deliveryDate) - getTime(a.deliveryDate));

      setShopDeliveries(deliveries);
      
      // Auto-select if only one delivery
      if (deliveries.length === 1) {
        setSelectedDelivery(deliveries[0]);
        setAmount((deliveries[0].outstandingAmount || 0).toString());

        const initialMap: Record<string, number> = {};
        (deliveries[0].items || []).forEach((it: any) => {
          const pid = String(it.productId || '');
          if (!pid) return;
          initialMap[pid] = Number(it.returnedQty || 0) || 0;
        });
        setReturnedQtyByProductId(initialMap);
      }

      return deliveries;
    } catch (error) {
      console.error('Error loading shop deliveries:', error);
      return [];
    }
  };

  const handleDeliverySelect = (delivery: Delivery) => {
    setSelectedDelivery(delivery);

    const initialMap: Record<string, number> = {};
    (delivery.items || []).forEach((it: any) => {
      const pid = String(it.productId || '');
      if (!pid) return;
      initialMap[pid] = Number(it.returnedQty || 0) || 0;
    });
    setReturnedQtyByProductId(initialMap);

    // Amount will be auto-filled from payable/outstanding after returns.
  };

  const setReturnedQty = (productId: string, next: number, delivered: number) => {
    const safeDelivered = Number(delivered || 0) || 0;
    const numeric = Number(next);
    const safe = Number.isFinite(numeric) ? numeric : 0;
    const clamped = Math.max(0, Math.min(safeDelivered, safe));
    setReturnedQtyByProductId(prev => ({ ...prev, [productId]: clamped }));
  };

  const savePayment = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!selectedShop) {
      Alert.alert('Error', 'Please select a shop');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    if (!selectedDelivery?.id) {
      Alert.alert('Error', 'Please select an invoice/delivery to pay');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    const { deliveredTotal, returnValue, outstandingAfterReturns } = computePayableTotals(selectedDelivery);
    const paymentAmount = parseFloat(amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount < 0) {
      Alert.alert('Error', 'Please enter a valid payment amount');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    // If payable/outstanding is 0 (all returned), allow saving with 0 payment.
    if (outstandingAfterReturns > 0 && paymentAmount <= 0) {
      Alert.alert('Error', 'Payment amount cannot be 0 when payable amount is greater than 0');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    // Validate returns do not exceed delivered quantities.
    for (const it of selectedDelivery.items || []) {
      const delivered = getDeliveredQty(it);
      const returned = getReturnedQty(it);
      if (returned > delivered) {
        Alert.alert('Error', `Returned quantity cannot exceed delivered quantity for ${it.productName}`);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
    }

    try {
      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      const newPayment: Omit<Payment, 'id'> = {
        shopId: selectedShop.id!,
        shopName: selectedShop.name,
        deliveryId: selectedDelivery.id,
        amount: paymentAmount,
        amountPaid: paymentAmount,
        invoiceTotal: deliveredTotal, // Original invoice total (delivered qty × price)
        returnedValue: returnValue, // Actual return value calculated from returns
        paymentMethod,
        paymentDate: Timestamp.now(),
        notes,
        createdAt: Timestamp.now(),
      };

      const { id: paymentId, invoiceNumber } = await PaymentService.add(userId, newPayment, {
        returnsByProductId: returnedQtyByProductId,
      });
      // Optimistic UI update: reflect the new payment + updated delivery status immediately.
      // Real-time listeners will reconcile shortly after.
      const updatedItems = (selectedDelivery.items || []).map((it: any) => {
        const delivered = getDeliveredQty(it);
        const returned = getReturnedQty(it);
        const payableQty = Math.max(0, delivered - returned);
        const sellingPrice = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;
        const totalPrice = payableQty * sellingPrice;

        return {
          ...it,
          quantity: delivered,
          deliveredQty: delivered,
          returnedQty: returned,
          payableQty,
          sellingPrice,
          pricePerUnit: sellingPrice,
          lineTotal: totalPrice,
          totalPrice,
        };
      });

      const payableTotal = updatedItems.reduce((sum: number, it: any) => sum + (Number(it?.totalPrice) || 0), 0);
      const existingPaid = Number((selectedDelivery as any).paidAmount || 0) || 0;
      const newPaid = existingPaid + paymentAmount;
      const outstandingAmount = Math.max(0, payableTotal - newPaid);
      const paymentStatus: 'pending' | 'partial' | 'paid' =
        newPaid >= payableTotal ? 'paid' : newPaid > 0 ? 'partial' : 'pending';
      const hasReturns = updatedItems.some((it: any) => (Number(it?.returnedQty) || 0) > 0);

      const updatedDelivery: Delivery = {
        ...(selectedDelivery as any),
        invoiceNumber: (selectedDelivery as any).invoiceNumber || invoiceNumber,
        items: updatedItems,
        totalAmount: payableTotal,
        paidAmount: newPaid,
        outstandingAmount,
        paymentStatus,
        returnStatus: hasReturns ? 'partially_returned' : 'none',
      } as any;

      // Immediately reconcile local UI state (don't wait on listeners).
      setPayments(prev => {
        const nextPayment = { ...newPayment, id: paymentId, invoiceNumber } as any as Payment;
        const withoutDup = prev.filter(p => p.id !== paymentId);
        return [nextPayment, ...withoutDup];
      });

      if (updatedDelivery?.id) {
        setOutstandingDeliveries(prev => {
          const isOutstanding = ['pending', 'partial'].includes(((updatedDelivery as any).paymentStatus as any) || 'pending');
          const filtered = prev.filter(d => d.id !== updatedDelivery.id);
          return isOutstanding ? [updatedDelivery, ...filtered] : filtered;
        });

        // Keep modal-specific lists in sync for immediate UX.
        setShopDeliveries(prev => {
          const filtered = prev.filter(d => d.id !== updatedDelivery.id);
          const isOutstanding = ['pending', 'partial'].includes(((updatedDelivery as any).paymentStatus as any) || 'pending');
          if (!isOutstanding) return filtered;
          return [updatedDelivery, ...filtered];
        });

        setSelectedDelivery(updatedDelivery);
      }
      
      const printerSettings = await PrinterStorage.getPreferences();
      if (printerSettings.printPayment === false || paymentAmount <= 0) {
        Alert.alert('Success', 'Payment recorded successfully!');
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      if (printerSettings.autoPrint) {
        try {
          await PrintService.printPaymentReceipt(
            { ...newPayment, id: paymentId, invoiceNumber },
            selectedShop,
            updatedDelivery ? [updatedDelivery] : undefined
          );
        } catch (error) {
          console.error('Error printing receipt:', error);
          const message = error instanceof Error ? error.message : String(error);
          Alert.alert('Print Error', message || 'Failed to print receipt');
        }
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      // Offer to print receipt
      setModalVisible(false);
      submittingRef.current = false;
      setIsSubmitting(false);

      Alert.alert('Success', 'Payment recorded successfully! Would you like to print a receipt?', [
        {
          text: 'No',
          style: 'cancel',
          onPress: () => {
          },
        },
        {
          text: 'Print Receipt',
          onPress: async () => {
            try {
              await PrintService.printPaymentReceipt(
                { ...newPayment, id: paymentId, invoiceNumber },
                selectedShop,
                updatedDelivery ? [updatedDelivery] : undefined
              );
            } catch (error) {
              console.error('Error printing receipt:', error);
              const message = error instanceof Error ? error.message : String(error);
              Alert.alert('Print Error', message || 'Failed to print receipt');
            }
          },
        },
      ]);
    } catch (error: unknown) {
      console.error('Error saving payment:', error);
      const message = error instanceof Error ? error.message : String(error);
      Alert.alert('Error', message || 'Failed to save payment');
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const deletePayment = (payment: Payment) => {
    Alert.alert(
      'Delete Payment',
      `Delete payment of ${formatCurrency(payment.amount || 0, 2)} from ${payment.shopName}?`,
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
              await PaymentService.delete(userId, payment.id!);
            } catch (error) {
              Alert.alert('Error', 'Failed to delete payment');
            }
          },
        },
      ]
    );
  };

  const getMethodColor = (method: string) => {
    switch (method) {
      case 'cash':
        return '#27ae60';
      case 'card':
        return '#3498db';
      case 'bank':
        return '#9b59b6';
      default:
        return '#95a5a6';
    }
  };

  const renderPaymentItem = ({ item }: { item: Payment }) => {
    const paymentDate = item.paymentDate?.toDate
      ? item.paymentDate.toDate()
      : new Date();

    // Calculate values for display
    const invoiceTotal = item.invoiceTotal || 0;
    const returnedValue = item.returnedValue || 0;
    const amountPaid = item.amountPaid || item.amount || 0;
    const payableAmount = Math.max(0, invoiceTotal - returnedValue);
    const outstanding = Math.max(0, payableAmount - amountPaid);

    // Determine if there's a breakdown to show
    const hasBreakdown = invoiceTotal > 0 && (returnedValue > 0 || outstanding > 0 || invoiceTotal !== amountPaid);

    return (
      <TouchableOpacity
        style={styles.paymentCard}
        onLongPress={() => deletePayment(item)}
      >
        <View style={styles.paymentHeader}>
          <View style={styles.paymentHeaderLeft}>
            <Text style={styles.shopName}>{item.shopName}</Text>
            <Text style={styles.paymentDate}>Invoice: {item.invoiceNumber || '—'}</Text>
            <Text style={styles.paymentDate}>
              {paymentDate.toLocaleDateString()} {paymentDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
          <View style={[styles.methodBadge, { backgroundColor: getMethodColor(item.paymentMethod) }]}>
            <Text style={styles.methodText}>
              {item.paymentMethod.toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.paymentBreakdown}>
          {/* Primary Value - Amount Paid (REAL CASH) */}
          <View style={styles.amountContainer}>
            <Text style={styles.amountLabel}>💵 Paid Amount (Cash Received)</Text>
            <Text style={styles.amountValue}>{formatCurrency(amountPaid, 2)}</Text>
          </View>
          
          {/* Full Breakdown - Always show when there's invoice data */}
          {hasBreakdown && (
            <View style={styles.referenceContainer}>
              <View style={styles.referenceRow}>
                <Text style={styles.referenceLabel}>📋 Invoice Total:</Text>
                <Text style={styles.referenceValue}>{formatCurrency(invoiceTotal, 2)}</Text>
              </View>
              
              {returnedValue > 0 && (
                <View style={styles.referenceRow}>
                  <Text style={styles.referenceLabel}>↩️ Return Value:</Text>
                  <Text style={styles.referenceValueNegative}>-{formatCurrency(returnedValue, 2)}</Text>
                </View>
              )}
              
              {returnedValue > 0 && (
                <View style={styles.referenceRow}>
                  <Text style={styles.referenceLabel}>✅ Payable (After Returns):</Text>
                  <Text style={styles.referenceValue}>{formatCurrency(payableAmount, 2)}</Text>
                </View>
              )}
              
              {outstanding > 0 && (
                <View style={styles.referenceRow}>
                  <Text style={styles.referenceLabel}>⚠️ Outstanding:</Text>
                  <Text style={styles.outstandingValue}>{formatCurrency(outstanding, 2)}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {item.notes && (
          <Text style={styles.notesText}>Note: {item.notes}</Text>
        )}

        {item.deliveryId && (
          <Text style={styles.linkedText}>🔗 Linked to invoice</Text>
        )}
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  const selectedTotals = selectedDelivery ? computePayableTotals(selectedDelivery) : null;
  const selectedPaidSoFar = selectedDelivery ? Number((selectedDelivery as any).paidAmount || 0) || 0 : 0;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>💰 Payments</Text>
        <Text style={styles.headerSubtitle}>{payments.length} Total</Text>
      </View>

      <FlatList
        data={payments}
        renderItem={renderPaymentItem}
        keyExtractor={(item, index) => item.id ?? `payment-${index}`}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No payments yet</Text>
            <Text style={styles.emptySubtext}>Tap + to record a payment</Text>
          </View>
        }
      />

      <TouchableOpacity
        style={styles.addButton}
        onPress={openNewPaymentModal}
      >
        <Text style={styles.addButtonText}>+</Text>
      </TouchableOpacity>

      {/* New Payment Modal */}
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
              <Text style={styles.modalTitle}>Record Payment</Text>

              {/* Shop Selection */}
              <Text style={styles.label}>Select Shop *</Text>
              <TextInput
                style={styles.searchInput}
                value={shopSearch}
                onChangeText={(text) => {
                  setShopSearch(text);
                  const trimmed = text.trim();
                  if (!trimmed) {
                    setSelectedShop(null);
                    setSelectedDelivery(null);
                    setShopDeliveries([]);
                    setReturnedQtyByProductId({});
                    setAmount('');
                    return;
                  }

                  if (selectedShop && trimmed.toLowerCase() !== selectedShop.name.trim().toLowerCase()) {
                    setSelectedShop(null);
                    setSelectedDelivery(null);
                    setShopDeliveries([]);
                    setReturnedQtyByProductId({});
                    setAmount('');
                  }
                }}
                placeholder="Search shop by name or phone"
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.shopScroll}
              >
                {shops
                  .filter(shop => {
                    const q = shopSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      shop.name.toLowerCase().includes(q) ||
                      (shop.phone || '').includes(shopSearch.trim())
                    );
                  })
                  .map((shop) => (
                  <TouchableOpacity
                    key={shop.id}
                    style={[
                      styles.shopChip,
                      selectedShop?.id === shop.id && styles.shopChipSelected,
                    ]}
                    onPress={() => handleShopSelect(shop)}
                  >
                    <Text
                      style={[
                        styles.shopChipText,
                        selectedShop?.id === shop.id && styles.shopChipTextSelected,
                      ]}
                    >
                      {shop.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Delivery Selection (if shop has outstanding) */}
              {shopDeliveries.length > 0 && (
                <>
                  <Text style={styles.label}>
                    Select Invoice/Delivery * ({shopDeliveries.length} outstanding)
                  </Text>
                  {shopDeliveries.map((delivery) => (
                    <TouchableOpacity
                      key={delivery.id}
                      style={[
                        styles.deliveryChip,
                        selectedDelivery?.id === delivery.id && styles.deliveryChipSelected,
                      ]}
                      onPress={() => handleDeliverySelect(delivery)}
                    >
                      <View style={styles.deliveryChipContent}>
                        <Text style={styles.deliveryChipDate}>
                          {delivery.deliveryDate?.toDate?.()?.toLocaleDateString?.() || '—'}
                        </Text>
                        <Text style={styles.paymentDate}>Invoice: {delivery.invoiceNumber || '—'}</Text>
                        <Text style={styles.deliveryChipAmount}>
                          Outstanding: {formatCurrency(delivery.outstandingAmount || 0, 2)}
                        </Text>
                      </View>
                      {selectedDelivery?.id === delivery.id && (
                        <Text style={styles.checkmark}>✓</Text>
                      )}
                    </TouchableOpacity>
                  ))}
                </>
              )}

              {/* Payment Amount */}
              <Text style={styles.label}>Payment Amount (Rs) *</Text>
              <TextInput
                style={styles.input}
                value={amount}
                onChangeText={setAmount}
                placeholder="Enter amount"
                keyboardType="numeric"
              />

              {selectedTotals && (
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryRow}>
                    Invoice Total (Reference): {formatCurrency(selectedTotals.deliveredTotal, 2)}
                  </Text>
                  <Text style={styles.summaryRow}>
                    Returned Value: {formatCurrency(selectedTotals.returnValue, 2)}
                  </Text>
                  <Text style={styles.summaryRowStrong}>
                    Amount Paid (REAL CASH): {formatCurrency(selectedTotals.payableTotal, 2)}
                  </Text>
                  <Text style={styles.summaryRow}>
                    Paid So Far: {formatCurrency(selectedPaidSoFar, 2)}
                  </Text>
                  <Text style={styles.summaryRowStrong}>
                    Remaining to Pay: {formatCurrency(selectedTotals.outstandingAfterReturns, 2)}
                  </Text>
                </View>
              )}

              {/* Returned Items (after invoice selected) */}
              {selectedDelivery && (
                <View style={styles.returnsBox}>
                  <Text style={styles.sectionTitle}>Returned Items (Unsold)</Text>

                  <Text style={styles.returnMeta}>
                    Returns are automatically linked back to the original farmer batches.
                  </Text>

                  {(selectedDelivery.items || []).map((it: any) => {
                    const delivered = getDeliveredQty(it);
                    const returned = getReturnedQty(it);
                    const payableQty = Math.max(0, delivered - returned);
                    const price = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;
                    const pid = String(it.productId || '');
                    return (
                      <View key={pid} style={styles.returnRow}>
                        <View style={styles.returnRowTop}>
                          <Text style={styles.returnName}>{it.productName}</Text>
                          <Text style={styles.returnMeta}>
                            Delivered: {delivered} {it.unit} @ Rs {price.toFixed(2)}
                          </Text>
                        </View>

                        <View style={styles.returnControls}>
                          <TouchableOpacity
                            style={styles.qtyBtn}
                            onPress={() => setReturnedQty(pid, returned - 1, delivered)}
                          >
                            <Text style={styles.qtyBtnText}>−</Text>
                          </TouchableOpacity>

                          <TextInput
                            style={styles.qtyInput}
                            value={String(returnedQtyByProductId[pid] ?? returned)}
                            onChangeText={(t) => {
                              const cleaned = sanitizeNumberInput(t);
                              const next = cleaned === '' ? 0 : parseFloat(cleaned);
                              setReturnedQty(pid, Number.isFinite(next) ? next : 0, delivered);
                            }}
                            keyboardType="numeric"
                            placeholder="0"
                          />

                          <TouchableOpacity
                            style={styles.qtyBtn}
                            onPress={() => setReturnedQty(pid, returned + 1, delivered)}
                          >
                            <Text style={styles.qtyBtnText}>+</Text>
                          </TouchableOpacity>

                          <Text style={styles.qtyHint}>Returned (max {delivered})</Text>
                        </View>

                        <Text style={styles.returnMeta}>
                          Payable: {payableQty} {it.unit}  |  Line: {formatCurrency(payableQty * price, 2)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Payment Method */}
              <Text style={styles.label}>Payment Method *</Text>
              <View style={styles.methodButtons}>
                <TouchableOpacity
                  style={[
                    styles.methodButton,
                    paymentMethod === 'cash' && styles.methodButtonSelected,
                    { backgroundColor: paymentMethod === 'cash' ? '#27ae60' : '#ecf0f1' },
                  ]}
                  onPress={() => setPaymentMethod('cash')}
                >
                  <Text
                    style={[
                      styles.methodButtonText,
                      paymentMethod === 'cash' && styles.methodButtonTextSelected,
                    ]}
                  >
                    💵 Cash
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.methodButton,
                    paymentMethod === 'card' && styles.methodButtonSelected,
                    { backgroundColor: paymentMethod === 'card' ? '#3498db' : '#ecf0f1' },
                  ]}
                  onPress={() => setPaymentMethod('card')}
                >
                  <Text
                    style={[
                      styles.methodButtonText,
                      paymentMethod === 'card' && styles.methodButtonTextSelected,
                    ]}
                  >
                    💳 Card
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.methodButton,
                    paymentMethod === 'bank' && styles.methodButtonSelected,
                    { backgroundColor: paymentMethod === 'bank' ? '#9b59b6' : '#ecf0f1' },
                  ]}
                  onPress={() => setPaymentMethod('bank')}
                >
                  <Text
                    style={[
                      styles.methodButtonText,
                      paymentMethod === 'bank' && styles.methodButtonTextSelected,
                    ]}
                  >
                    🏦 Bank
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Notes */}
              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Add payment notes..."
                multiline
                numberOfLines={3}
              />

              {/* Buttons */}
              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.button, styles.cancelButton, isSubmitting && { opacity: 0.6 }]}
                  onPress={() => setModalVisible(false)}
                  disabled={isSubmitting}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton, isSubmitting && { opacity: 0.6 }]}
                  onPress={savePayment}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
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
  paymentCard: {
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
  paymentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  paymentHeaderLeft: {
    flex: 1,
  },
  shopName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 4,
  },
  paymentDate: {
    fontSize: 13,
    color: '#7f8c8d',
  },
  methodBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  methodText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  amountContainer: {
    backgroundColor: '#ecf0f1',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  amountLabel: {
    fontSize: 13,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  amountValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#27ae60',
  },
  notesText: {
    fontSize: 13,
    color: '#7f8c8d',
    fontStyle: 'italic',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#ecf0f1',
  },
  linkedText: {
    fontSize: 12,
    color: '#3498db',
    marginTop: 8,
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
  shopScroll: {
    marginBottom: 10,
  },
  searchInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 10,
    color: '#000',
  },
  shopChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#ecf0f1',
    marginRight: 10,
  },
  shopChipSelected: {
    backgroundColor: '#27ae60',
  },
  shopChipText: {
    fontSize: 14,
    color: '#2c3e50',
    fontWeight: '600',
  },
  shopChipTextSelected: {
    color: '#fff',
  },
  deliveryChip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ecf0f1',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  deliveryChipSelected: {
    backgroundColor: '#d5f4e6',
    borderWidth: 2,
    borderColor: '#27ae60',
  },
  deliveryChipContent: {
    flex: 1,
  },
  deliveryChipDate: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 4,
  },
  deliveryChipAmount: {
    fontSize: 13,
    color: '#e74c3c',
    fontWeight: '600',
  },
  checkmark: {
    fontSize: 20,
    color: '#27ae60',
    fontWeight: 'bold',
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
  methodButtons: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  methodButton: {
    flex: 1,
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  methodButtonSelected: {
    // backgroundColor set dynamically
  },
  methodButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
  },
  methodButtonTextSelected: {
    color: '#fff',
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

  summaryBox: {
    backgroundColor: '#f7f9fb',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#ecf0f1',
    marginBottom: 10,
  },
  summaryRow: {
    fontSize: 13,
    color: '#2c3e50',
    marginBottom: 4,
  },
  summaryRowStrong: {
    fontSize: 13,
    color: '#2c3e50',
    marginBottom: 4,
    fontWeight: '700',
  },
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
  returnRowTop: {
    marginBottom: 6,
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
  returnControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  qtyBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#ecf0f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnText: {
    fontSize: 20,
    fontWeight: '700',
    color: '#2c3e50',
  },
  qtyInput: {
    width: 90,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    fontSize: 14,
    textAlign: 'center',
    backgroundColor: '#fff',
    color: '#000',
  },
  qtyHint: {
    flex: 1,
    fontSize: 11,
    color: '#7f8c8d',
  },
  // New payment breakdown styles
  paymentBreakdown: {
    marginVertical: 8,
  },
  referenceContainer: {
    backgroundColor: '#f8f9fa',
    padding: 10,
    borderRadius: 6,
    marginTop: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#6c757d',
  },
  referenceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  referenceLabel: {
    fontSize: 12,
    color: '#6c757d',
    fontStyle: 'italic',
  },
  referenceValue: {
    fontSize: 12,
    color: '#6c757d',
    fontWeight: '600',
  },
  referenceValueNegative: {
    fontSize: 12,
    color: '#dc3545',
    fontWeight: '600',
  },
  outstandingValue: {
    fontSize: 12,
    color: '#e67e22',
    fontWeight: '700',
  },
});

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
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { Delivery, DeliveryItem, Shop, Product, FarmerPurchase, FarmerSupply, Payment } from '../types';
import DeliveryService from '../services/DeliveryService';
import ShopService from '../services/ShopService';
import ProductService from '../services/ProductService';
import PaymentService from '../services/PaymentService';
import { refreshBus } from '../services/RefreshBus';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerSupplyService from '../services/FarmerSupplyService';
import PrintService from '../services/PrintService';
import { PrinterStorage } from '../services/printer/PrinterStorage';
import { Timestamp } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/format';
import { computeStockByProductId } from '../services/AccountingService';

export default function DeliveriesScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [entryMode, setEntryMode] = useState<'delivery' | 'quickSale'>('delivery');
  const [selectedShop, setSelectedShop] = useState<Shop | null>(null);
  const [deliveryItems, setDeliveryItems] = useState<DeliveryItem[]>([]);
  const [itemQuantityInputs, setItemQuantityInputs] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'bank'>('cash');
    const [quickSalePaymentStatus, setQuickSalePaymentStatus] = useState<'paid' | 'pending'>('paid');
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | 'pending' | 'completed'>('all');

  const [shopSearch, setShopSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [stockByProductId, setStockByProductId] = useState<Record<string, number>>({});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Payment modal state
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [selectedPaymentDelivery, setSelectedPaymentDelivery] = useState<Delivery | null>(null);
  const [paymentShop, setPaymentShop] = useState<Shop | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [modalPaymentMethod, setModalPaymentMethod] = useState<'cash' | 'card' | 'bank'>('cash');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [returnedQtyByProductId, setReturnedQtyByProductId] = useState<{[productId: string]: number}>({});
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const submittingPaymentRef = useRef(false);

  const firstSnapshotsRef = useRef({ deliveries: false, shops: false, products: false });

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;

      firstSnapshotsRef.current = { deliveries: false, shops: false, products: false };
      setLoading(true);

      const maybeStopLoading = () => {
        const s = firstSnapshotsRef.current;
        if (s.deliveries && s.shops && s.products) setLoading(false);
      };

      const unsubDeliveries = DeliveryService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.deliveries = true;
        setDeliveries(data);
        maybeStopLoading();
      });

      const unsubShops = ShopService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.shops = true;
        setShops(data);
        maybeStopLoading();
      });

      const unsubProducts = ProductService.subscribeAll(userId, data => {
        firstSnapshotsRef.current.products = true;
        setProducts(data);
        maybeStopLoading();
      });

      // One-shot server refresh (defensive against stale snapshots in some release builds).
      DeliveryService.getAll(userId, { source: 'server' })
        .then(data => setDeliveries(data))
        .catch(error => console.error('DeliveriesScreen server refresh failed:', error));

      return () => {
        unsubDeliveries();
        unsubShops();
        unsubProducts();
      };
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'deliveries', 'payments', 'dashboard'].includes(evt.topic)) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        // Debounced refresh - real-time subscriptions keep data updated
        // This is just a fallback for edge cases
      }, 1000);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  useEffect(() => {
    if (!route.params?.openNewDelivery) return;
    openNewDeliveryModal();
    navigation.setParams({ openNewDelivery: undefined });
  }, [route.params?.openNewDelivery]);

  useEffect(() => {
    if (!route.params?.openQuickSale) return;
    openQuickSaleModal();
    navigation.setParams({ openQuickSale: undefined });
  }, [route.params?.openQuickSale]);

  const openNewDeliveryModal = () => {
    setEntryMode('delivery');
    setSelectedShop(null);
    setDeliveryItems([]);
    setItemQuantityInputs({});
    setNotes('');
    setShopSearch('');
    setProductSearch('');
    setProductFilter('');
    setModalVisible(true);

    loadStockSnapshot();
  };

  const openQuickSaleModal = () => {
    setEntryMode('quickSale');
    setSelectedShop(null);
    setDeliveryItems([]);
    setItemQuantityInputs({});
    setNotes('');
    setPaymentMethod('cash');
      setQuickSalePaymentStatus('paid');
    setShopSearch('');
    setProductSearch('');
    setProductFilter('');
    setModalVisible(true);
    loadStockSnapshot();
  };

  const getSellingPrice = (item: DeliveryItem) => {
    const raw = (item as any).sellingPrice ?? (item as any).pricePerUnit;
    return Number(raw) || 0;
  };

  const handleItemQuantityInput = (productId: string, text: string) => {
    const nextText = sanitizeNumberInput(text);
    setItemQuantityInputs(prev => ({ ...prev, [productId]: nextText }));

    const nextQty = parseFloat(nextText);
    if (Number.isNaN(nextQty)) return; // keep previous numeric quantity while user is typing

    setDeliveryItems(prev =>
      prev.map(item =>
        item.productId === productId
          ? {
              ...item,
              quantity: nextQty,
              deliveredQty: nextQty,
              returnedQty: Number(item.returnedQty || 0),
              payableQty: Math.max(0, nextQty - Number(item.returnedQty || 0)),
              lineTotal: nextQty * getSellingPrice(item),
              totalPrice: nextQty * getSellingPrice(item),
            }
          : item
      )
    );
  };

  const syncItemQuantityInputFromState = (productId: string) => {
    const item = deliveryItems.find(i => i.productId === productId);
    if (!item) return;
    setItemQuantityInputs(prev => ({ ...prev, [productId]: String(item.quantity) }));
  };

  const loadStockSnapshot = async () => {
    try {
      if (!userId) return;
      // CRITICAL: use server reads so stock reflects latest deliveries immediately.
      const source = 'server' as const;
      const [purchases, legacySupplies, allDeliveries] = await Promise.all([
        FarmerPurchaseService.getAll(userId, { source }),
        FarmerSupplyService.getAll(userId, { source }),
        DeliveryService.getAll(userId, { source }),
      ]);

      const rows = computeStockByProductId({
        purchases: purchases as FarmerPurchase[],
        legacySupplies: legacySupplies as FarmerSupply[],
        deliveries: allDeliveries as Delivery[],
        products,
      });

      const stock: Record<string, number> = {};
      for (const r of rows) stock[r.productId] = Math.max(0, Number(r.quantity) || 0);
      setStockByProductId(stock);
    } catch (error) {
      console.error('Error loading stock snapshot:', error);
    }
  };


  const addDeliveryItem = (product: Product) => {
    // Reflect the last selected product in the search box for clarity,
    // but keep the product list unfiltered so multiple products can be added.
    setProductSearch(product.name);
    setProductFilter('');
    const existingItem = deliveryItems.find(item => item.productId === product.id);
    
    if (existingItem) {
      // Update quantity
      const nextItems = deliveryItems.map(item =>
        item.productId === product.id
          ? {
              ...item,
              quantity: item.quantity + 1,
              deliveredQty: (Number(item.deliveredQty ?? item.quantity) || 0) + 1,
              returnedQty: Number(item.returnedQty || 0),
              payableQty: Math.max(0, ((Number(item.deliveredQty ?? item.quantity) || 0) + 1) - Number(item.returnedQty || 0)),
              lineTotal: (item.quantity + 1) * getSellingPrice(item),
              totalPrice: (item.quantity + 1) * getSellingPrice(item),
            }
          : item
      );
      setDeliveryItems(nextItems);
      const updated = nextItems.find(i => i.productId === product.id);
      if (updated) {
        setItemQuantityInputs(prev => ({ ...prev, [updated.productId]: String(updated.quantity) }));
      }
    } else {
      // Add new item
      const unitPrice = Number((product as any).defaultPrice) || 0;
      const newQty = 1;
      const newItem: DeliveryItem = {
        productId: product.id!,
        productName: product.name,
        unit: product.unit,
        quantity: newQty,
        deliveredQty: newQty,
        returnedQty: 0,
        payableQty: newQty,
        defaultPrice: unitPrice,
        sellingPrice: unitPrice,
        pricePerUnit: unitPrice,
        lineTotal: newQty * unitPrice,
        totalPrice: newQty * unitPrice,
      };
      const nextItems = [...deliveryItems, newItem];
      setDeliveryItems(nextItems);
      setItemQuantityInputs(prev => ({ ...prev, [newItem.productId]: String(newQty) }));
    }
  };

  const updateItemQuantity = (productId: string, delta: number) => {
    const nextItems = deliveryItems
      .map(item => {
        if (item.productId !== productId) return item;
        const delivered = Math.max(0, (Number(item.deliveredQty ?? item.quantity) || 0) + delta);
        const returned = Number(item.returnedQty || 0) || 0;
        const payableQty = Math.max(0, delivered - returned);
        const sellingPrice = getSellingPrice(item);
        return {
          ...item,
          quantity: delivered,
          deliveredQty: delivered,
          payableQty,
          lineTotal: delivered * sellingPrice,
          totalPrice: delivered * sellingPrice,
        };
      })
      .filter(i => (Number(i.deliveredQty ?? i.quantity) || 0) > 0);

    setDeliveryItems(nextItems);
    const updated = nextItems.find(i => i.productId === productId);
    setItemQuantityInputs(prev => {
      if (!updated) {
        const { [productId]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [productId]: String(updated.quantity) };
    });
  };

  const updateItemPrice = (productId: string, newPrice: number) => {
    const safePrice = Number(newPrice) || 0;
    setDeliveryItems(
      deliveryItems.map(item =>
        item.productId === productId
          ? {
              ...item,
              sellingPrice: safePrice,
              pricePerUnit: safePrice,
              lineTotal: (Number(item.quantity) || 0) * safePrice,
              totalPrice: (Number(item.quantity) || 0) * safePrice,
            }
          : item
      )
    );
  };

  const calculateTotal = () => {
    return deliveryItems.reduce((sum, item) => sum + (Number(item.totalPrice) || 0), 0);
  };

  const saveDelivery = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!selectedShop) {
      Alert.alert('Error', 'Please select a shop');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    if (deliveryItems.length === 0) {
      Alert.alert('Error', 'Please add at least one product');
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
      const itemsToSave = deliveryItems
        .filter(i => i.quantity > 0)
        .map(i => {
          const delivered = Number(i.deliveredQty ?? i.quantity) || 0;
          const returned = Number(i.returnedQty || 0) || 0;
          const payable = Math.max(0, delivered - returned);
                    const productDefault = products.find(p => p.id === i.productId)?.defaultPrice;
                    const defaultPrice = Number((i as any).defaultPrice ?? productDefault ?? 0) || 0;
                    const sellingPrice = Number((i as any).sellingPrice ?? i.pricePerUnit ?? 0) || 0;
                    const lineTotal = sellingPrice * payable;
          return {
            ...i,
            quantity: delivered,
            deliveredQty: delivered,
            returnedQty: 0,
            payableQty: delivered,
            defaultPrice,
            sellingPrice,
            pricePerUnit: sellingPrice,
            lineTotal,
            totalPrice: lineTotal,
          };
        });
      if (itemsToSave.length === 0) {
        Alert.alert('Error', 'Please add at least one product');
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }
      const totalAmount = itemsToSave.reduce((sum, i) => sum + i.totalPrice, 0);
      
      const newDelivery: Omit<Delivery, 'id'> = {
        shopId: selectedShop.id!,
        shopName: selectedShop.name,
        items: itemsToSave,
        totalAmount,
        paidAmount: 0,
        outstandingAmount: totalAmount,
        paymentStatus: 'pending',
        returnStatus: 'none',
        deliveryDate: Timestamp.now(),
        notes,
        createdAt: Timestamp.now(),
      };

      const { id: deliveryId, invoiceNumber } = await DeliveryService.add(userId, newDelivery);

      // Subscriptions will auto-update, no manual refresh needed
      refreshBus.emit('deliveries');
      refreshBus.emit('dashboard');

      const printerSettings = await PrinterStorage.getPreferences();
      if (printerSettings.printDelivery === false) {
        Alert.alert('Success', 'Delivery recorded successfully!');
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      if (printerSettings.autoPrint) {
        try {
          const productMap = new Map(products.map(p => [p.id!, p]));
          await PrintService.printDeliveryBill(
            { ...newDelivery, id: deliveryId, invoiceNumber },
            selectedShop,
            productMap
          );
        } catch (error) {
          console.error('Error printing bill:', error);
          const message = error instanceof Error ? error.message : String(error);
          Alert.alert('Print Error', message || 'Failed to print bill');
        }
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      // Close modal so user can't re-submit while deciding to print.
      setModalVisible(false);
      submittingRef.current = false;
      setIsSubmitting(false);

      // Offer to print bill
      Alert.alert('Success', 'Delivery recorded successfully! Would you like to print a bill?', [
        {
          text: 'No',
          style: 'cancel',
          onPress: () => {
          },
        },
        {
          text: 'Print Bill',
          onPress: async () => {
            try {
              const productMap = new Map(products.map(p => [p.id!, p]));
              await PrintService.printDeliveryBill(
                { ...newDelivery, id: deliveryId, invoiceNumber },
                selectedShop,
                productMap
              );
            } catch (error) {
              console.error('Error printing bill:', error);
              const message = error instanceof Error ? error.message : String(error);
              Alert.alert('Print Error', message || 'Failed to print bill');
            }
          },
        },
      ]);
    } catch (error) {
      console.error('Error saving delivery:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isQuotaError = errorMessage.toLowerCase().includes('quota');
      Alert.alert(
        'Error',
        isQuotaError
          ? 'Firebase quota exceeded. Please wait 15-30 minutes for Blaze upgrade to take effect, or wait until tomorrow.'
          : `Failed to save delivery: ${errorMessage}`
      );
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const saveQuickSale = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    if (!selectedShop) {
      Alert.alert('Error', 'Please select a shop');
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }
    if (deliveryItems.length === 0) {
      Alert.alert('Error', 'Please add at least one product');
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

      const itemsToSave = deliveryItems
        .filter(i => i.quantity > 0)
        .map(i => {
          const delivered = Number(i.deliveredQty ?? i.quantity) || 0;
          const returned = Number(i.returnedQty || 0) || 0;
          const payable = Math.max(0, delivered - returned);
          const productDefault = products.find(p => p.id === i.productId)?.defaultPrice;
          const defaultPrice = Number((i as any).defaultPrice ?? productDefault ?? 0) || 0;
          const sellingPrice = Number((i as any).sellingPrice ?? i.pricePerUnit ?? 0) || 0;
          const lineTotal = sellingPrice * payable;
          return {
            ...i,
            quantity: delivered,
            deliveredQty: delivered,
            returnedQty: 0,
            payableQty: delivered,
            defaultPrice,
            sellingPrice,
            pricePerUnit: sellingPrice,
            lineTotal,
            totalPrice: lineTotal,
          };
        });

      if (itemsToSave.length === 0) {
        Alert.alert('Error', 'Please add at least one product');
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      const quickDelivery: Omit<Delivery, 'id'> = {
        shopId: selectedShop.id!,
        shopName: selectedShop.name,
        items: itemsToSave,
        totalAmount: 0, // recalculated in transaction (paid path)
        paidAmount: 0,
        outstandingAmount: 0,
        paymentStatus: quickSalePaymentStatus,
        returnStatus: 'none',
        deliveryDate: Timestamp.now(),
        notes,
        createdAt: Timestamp.now(),
      };

      const isPaidNow = quickSalePaymentStatus === 'paid';
      const totalAmount = itemsToSave.reduce((sum, i) => sum + (Number(i.totalPrice) || 0), 0);

      const { id: deliveryId, invoiceNumber } = isPaidNow
        ? await DeliveryService.quickSale(userId, {
            delivery: quickDelivery,
            paymentMethod,
            paymentNotes: notes,
            paymentDate: Timestamp.now(),
          }).then(r => ({ id: r.deliveryId, invoiceNumber: r.invoiceNumber }))
        : await DeliveryService.add(userId, {
            ...quickDelivery,
            totalAmount,
            paidAmount: 0,
            outstandingAmount: totalAmount,
            paymentStatus: 'pending',
          });

      // Subscriptions will auto-update
      refreshBus.emit('deliveries');
      refreshBus.emit('dashboard');

      const printerSettings = await PrinterStorage.getPreferences();
      if (printerSettings.printDelivery === false) {
        Alert.alert('Success', isPaidNow ? 'Quick Sale recorded successfully!' : 'Sale recorded successfully!');
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      if (printerSettings.autoPrint) {
        try {
          const productMap = new Map(products.map(p => [p.id!, p]));
          await PrintService.printDeliveryBill(
            { ...quickDelivery, id: deliveryId, invoiceNumber },
            selectedShop,
            productMap
          );
        } catch (error) {
          console.error('Error printing bill:', error);
          const message = error instanceof Error ? error.message : String(error);
          Alert.alert('Print Error', message || 'Failed to print bill');
        }
        setModalVisible(false);
        submittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      setModalVisible(false);
      submittingRef.current = false;
      setIsSubmitting(false);

      Alert.alert('Success', isPaidNow ? 'Quick Sale recorded! Would you like to print a bill?' : 'Sale recorded! Would you like to print a bill?', [
        { text: 'No', style: 'cancel' },
        {
          text: 'Print Bill',
          onPress: async () => {
            try {
              const productMap = new Map(products.map(p => [p.id!, p]));
              await PrintService.printDeliveryBill(
                { ...quickDelivery, id: deliveryId, invoiceNumber },
                selectedShop,
                productMap
              );
            } catch (error) {
              console.error('Error printing bill:', error);
              const message = error instanceof Error ? error.message : String(error);
              Alert.alert('Print Error', message || 'Failed to print bill');
            }
          },
        },
      ]);
    } catch (error) {
      console.error('Error saving quick sale:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isQuotaError = errorMessage.toLowerCase().includes('quota');
      Alert.alert(
        'Error',
        isQuotaError
          ? 'Firebase quota exceeded. Please wait 15-30 minutes for Blaze upgrade to take effect, or wait until tomorrow.'
          : `Failed to save quick sale: ${errorMessage}`
      );
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // Payment Modal Functions
  const openPaymentModal = (delivery: Delivery) => {
    const shop = shops.find(s => s.id === delivery.shopId);
    if (!shop) {
      Alert.alert('Error', 'Shop not found for this delivery');
      return;
    }

    setSelectedPaymentDelivery(delivery);
    setPaymentShop(shop);
    setPaymentAmount((delivery.outstandingAmount || 0).toString());
    setModalPaymentMethod('cash');
    setPaymentNotes('');
    setReturnedQtyByProductId({});
    setPaymentModalVisible(true);
  };

  const getDeliveredQty = (item: any): number => {
    return Number(item?.deliveredQty ?? item?.quantity ?? 0) || 0;
  };

  const getReturnedQty = (item: any): number => {
    const productId = String(item.productId || '');
    const currentReturn = returnedQtyByProductId[productId];
    if (currentReturn !== undefined) return currentReturn;
    return Number(item?.returnedQty ?? 0) || 0;
  };

  const setReturnedQty = (productId: string, newQty: number, maxDelivered: number) => {
    const clamped = Math.max(0, Math.min(newQty, maxDelivered));
    setReturnedQtyByProductId(prev => ({
      ...prev,
      [productId]: clamped
    }));
  };

  const computePayableTotals = (delivery: Delivery) => {
    const items = delivery.items || [];
    let deliveredTotal = 0;
    let returnValue = 0;
    let payableTotal = 0;

    for (const item of items) {
      const delivered = getDeliveredQty(item);
      const returned = getReturnedQty(item);
      const payable = Math.max(0, delivered - returned);
      const price = Number(item?.sellingPrice ?? item?.pricePerUnit ?? 0) || 0;

      deliveredTotal += delivered * price;
      returnValue += returned * price;
      payableTotal += payable * price;
    }

    const paidSoFar = Number((delivery as any).paidAmount || 0) || 0;
    const outstandingAfterReturns = Math.max(0, payableTotal - paidSoFar);

    return { deliveredTotal, returnValue, payableTotal, outstandingAfterReturns };
  };

  const sanitizeNumberInput = (input: string): string => {
    return input.replace(/[^0-9.]/g, '').replace(/(\..*?)\..*/g, '$1');
  };

  const savePayment = async () => {
    if (submittingPaymentRef.current) return;
    submittingPaymentRef.current = true;
    setIsSubmittingPayment(true);

    if (!paymentShop || !selectedPaymentDelivery) {
      Alert.alert('Error', 'Missing delivery or shop information');
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
      return;
    }

    const { outstandingAfterReturns } = computePayableTotals(selectedPaymentDelivery);
    const paymentAmountNum = parseFloat(paymentAmount);
    if (!Number.isFinite(paymentAmountNum) || paymentAmountNum < 0) {
      Alert.alert('Error', 'Please enter a valid payment amount');
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
      return;
    }

    // If payable/outstanding is 0 (all returned), allow saving with 0 payment.
    if (outstandingAfterReturns > 0 && paymentAmountNum <= 0) {
      Alert.alert('Error', 'Payment amount cannot be 0 when payable amount is greater than 0');
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
      return;
    }

    // Validate returns do not exceed delivered quantities.
    for (const item of selectedPaymentDelivery.items || []) {
      const delivered = getDeliveredQty(item);
      const returned = getReturnedQty(item);
      if (returned > delivered) {
        Alert.alert('Error', `Returned quantity cannot exceed delivered quantity for ${item.productName}`);
        submittingPaymentRef.current = false;
        setIsSubmittingPayment(false);
        return;
      }
    }

    try {
      if (!userId) {
        Alert.alert('Error', 'Not signed in');
        submittingPaymentRef.current = false;
        setIsSubmittingPayment(false);
        return;
      }

      // Calculate returnedValue correctly by iterating over entries
      const { returnValue: calculatedReturnValue, payableTotal } = computePayableTotals(selectedPaymentDelivery);

      const newPayment: Omit<Payment, 'id'> = {
        shopId: paymentShop.id!,
        shopName: paymentShop.name,
        deliveryId: selectedPaymentDelivery.id,
        amount: paymentAmountNum,
        amountPaid: paymentAmountNum,
        invoiceTotal: payableTotal + calculatedReturnValue, // Original delivered total
        returnedValue: calculatedReturnValue, // Correctly calculated from returns
        paymentMethod: modalPaymentMethod,
        paymentDate: Timestamp.now(),
        notes: paymentNotes,
        createdAt: Timestamp.now(),
      };

      const { id: paymentId, invoiceNumber } = await PaymentService.add(userId, newPayment, {
        returnsByProductId: returnedQtyByProductId,
      });

      // Real-time subscriptions will auto-update - no need for manual refresh
      // Emit refresh events to update other screens
      refreshBus.emit('deliveries');
      refreshBus.emit('payments');
      refreshBus.emit('dashboard');

      const printerSettings = await PrinterStorage.getPreferences();
      if (printerSettings.printPayment === false || paymentAmountNum <= 0) {
        Alert.alert('Success', 'Payment recorded successfully!');
        setPaymentModalVisible(false);
        submittingPaymentRef.current = false;
        setIsSubmittingPayment(false);
        return;
      }

      if (printerSettings.autoPrint) {
        try {
          await PrintService.printPaymentReceipt(
            { ...newPayment, id: paymentId, invoiceNumber },
            paymentShop,
            selectedPaymentDelivery ? [selectedPaymentDelivery] : undefined
          );
        } catch (error) {
          console.error('Error printing receipt:', error);
          const message = error instanceof Error ? error.message : String(error);
          Alert.alert('Print Error', message || 'Failed to print receipt');
        }
        setPaymentModalVisible(false);
        submittingPaymentRef.current = false;
        setIsSubmittingPayment(false);
        return;
      }

      // Offer to print receipt
      setPaymentModalVisible(false);
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);

      Alert.alert('Success', 'Payment recorded successfully! Would you like to print a receipt?', [
        { text: 'No', style: 'cancel' },
        {
          text: 'Print Receipt',
          onPress: async () => {
            try {
              await PrintService.printPaymentReceipt(
                { ...newPayment, id: paymentId, invoiceNumber },
                paymentShop,
                selectedPaymentDelivery ? [selectedPaymentDelivery] : undefined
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
      const isQuotaError = message.toLowerCase().includes('quota');
      Alert.alert(
        'Error',
        isQuotaError
          ? 'Firebase quota exceeded. Please wait 15-30 minutes for Blaze upgrade to take effect, or wait until tomorrow.'
          : `Failed to save payment: ${message}`
      );
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
    }
  };

  const deleteDelivery = (delivery: Delivery) => {
    Alert.alert(
      'Delete Delivery',
      `Delete delivery to ${delivery.shopName}?`,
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
              await DeliveryService.delete(userId, delivery.id!);
            } catch (error) {
              Alert.alert('Error', 'Failed to delete delivery');
            }
          },
        },
      ]
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid':
        return '#27ae60';
      case 'partial':
        return '#f39c12';
      case 'pending':
        return '#e74c3c';
      default:
        return '#95a5a6';
    }
  };

  const getDisplayStatus = (delivery: Delivery) => {
    if ((delivery as any).returnStatus === 'partially_returned') return 'PARTIALLY_RETURNED';
    return String((delivery.paymentStatus || 'pending')).toUpperCase();
  };

  const renderDeliveryItem = ({ item }: { item: Delivery }) => {
    const deliveryDate = item.deliveryDate?.toDate
      ? item.deliveryDate.toDate()
      : new Date();

    return (
      <TouchableOpacity
        style={styles.deliveryCard}
        onLongPress={() => deleteDelivery(item)}
      >
        <View style={styles.deliveryHeader}>
          <View style={styles.deliveryHeaderLeft}>
            <Text style={styles.shopName}>{item.shopName}</Text>
            <Text style={styles.deliveryDate}>Invoice: {item.invoiceNumber || '—'}</Text>
            <Text style={styles.deliveryDate}>
              {deliveryDate.toLocaleDateString()} {deliveryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.paymentStatus || 'pending') }]}>
            <Text style={styles.statusText}>
              {getDisplayStatus(item)}
            </Text>
          </View>
        </View>

        <View style={styles.itemsList}>
          {item.items.map((deliveryItem, index) => {
            const delivered = Number((deliveryItem as any).deliveredQty ?? deliveryItem.quantity) || 0;
            const returned = Number((deliveryItem as any).returnedQty || 0) || 0;
            const payable = Number((deliveryItem as any).payableQty);
            const payableQty = Number.isFinite(payable) ? payable : Math.max(0, delivered - returned);
            const hasReturns = returned > 0;

            return (
              <Text key={index} style={styles.itemText}>
                • {deliveryItem.productName}: {delivered} {deliveryItem.unit}
                {hasReturns ? ` (returned ${returned}, payable ${payableQty})` : null} @ Rs {deliveryItem.pricePerUnit}
              </Text>
            );
          })}
        </View>

        <View style={styles.amountContainer}>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Total:</Text>
            <Text style={styles.amountValue}>Rs {item.totalAmount.toFixed(2)}</Text>
          </View>
          {(item.paidAmount || 0) > 0 && (
            <View style={styles.amountRow}>
              <Text style={styles.amountLabel}>Paid:</Text>
              <Text style={[styles.amountValue, { color: '#27ae60' }]}>
                Rs {(item.paidAmount || 0).toFixed(2)}
              </Text>
            </View>
          )}
          {(item.outstandingAmount || 0) > 0 && (
            <View style={styles.amountRow}>
              <Text style={styles.amountLabel}>Outstanding:</Text>
              <Text style={[styles.amountValue, { color: '#e74c3c' }]}>
                Rs {(item.outstandingAmount || 0).toFixed(2)}
              </Text>
            </View>
          )}
        </View>

        {(item.outstandingAmount || 0) > 0 && (item.paymentStatus || 'pending') !== 'paid' && (
          <TouchableOpacity
            style={styles.collectButton}
            onPress={() => openPaymentModal(item)}
          >
            <Text style={styles.collectButtonText}>✅ Collect Payment / Complete</Text>
          </TouchableOpacity>
        )}

        {item.notes && (
          <Text style={styles.notesText}>Note: {item.notes}</Text>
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

  const filteredDeliveries = deliveries.filter(d => {
    const status = (d.paymentStatus || 'pending') as any;
    const isCompleted = status === 'paid' || (d.outstandingAmount || 0) <= 0;

    if (deliveryFilter === 'completed') return isCompleted;
    if (deliveryFilter === 'pending') return !isCompleted;
    return true;
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📦 Deliveries</Text>
        <Text style={styles.headerSubtitle}>
          {filteredDeliveries.length}{' '}
          {deliveryFilter === 'all'
            ? 'Total'
            : deliveryFilter === 'pending'
              ? 'Pending'
              : 'Completed'}
        </Text>
      </View>

      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterChip, deliveryFilter === 'all' && styles.filterChipActive]}
          onPress={() => setDeliveryFilter('all')}
        >
          <Text style={[styles.filterChipText, deliveryFilter === 'all' && styles.filterChipTextActive]}>
            All
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, deliveryFilter === 'pending' && styles.filterChipActive]}
          onPress={() => setDeliveryFilter('pending')}
        >
          <Text
            style={[
              styles.filterChipText,
              deliveryFilter === 'pending' && styles.filterChipTextActive,
            ]}
          >
            Pending
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.filterChip, deliveryFilter === 'completed' && styles.filterChipActive]}
          onPress={() => setDeliveryFilter('completed')}
        >
          <Text
            style={[
              styles.filterChipText,
              deliveryFilter === 'completed' && styles.filterChipTextActive,
            ]}
          >
            Completed
          </Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredDeliveries}
        renderItem={renderDeliveryItem}
        keyExtractor={(item, index) => item.id ?? `delivery-${index}`}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No deliveries yet</Text>
            <Text style={styles.emptySubtext}>Tap + to record a delivery</Text>
          </View>
        }
      />

      <TouchableOpacity
        style={styles.addButton}
        onPress={() => {
          Alert.alert('Add', 'Choose a flow', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'New Delivery (Pending)', onPress: openNewDeliveryModal },
            { text: 'Quick Sale (Paid)', onPress: openQuickSaleModal },
          ]);
        }}
      >
        <Text style={styles.addButtonText}>+</Text>
      </TouchableOpacity>

      {/* New Delivery Modal */}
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
                {entryMode === 'quickSale' ? 'Quick Sale' : 'New Delivery'}
              </Text>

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
                    return;
                  }
                  if (
                    selectedShop &&
                    trimmed.toLowerCase() !== selectedShop.name.trim().toLowerCase()
                  ) {
                    setSelectedShop(null);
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
                    onPress={() => {
                      setSelectedShop(shop);
                      setShopSearch(shop.name);
                    }}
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

              {/* Product Selection */}
              <Text style={styles.label}>Add Products *</Text>
              <TextInput
                style={styles.searchInput}
                value={productSearch}
                onChangeText={(text) => {
                  setProductSearch(text);
                  setProductFilter(text);
                }}
                placeholder="Search products"
              />
              <View style={styles.productsGrid}>
                {products
                  .filter(product => {
                    const q = productFilter.trim().toLowerCase();
                    if (!q) return true;
                    return product.name.toLowerCase().includes(q);
                  })
                  .map((product) => {
                    const available = stockByProductId[product.id!] ?? 0;
                    return (
                  <TouchableOpacity
                    key={product.id}
                    style={styles.productButton}
                    onPress={() => addDeliveryItem(product)}
                  >
                    <Text style={styles.productButtonText}>
                      + {product.name}  —  Avl: {available.toFixed(1)} {product.unit}
                    </Text>
                    <Text style={styles.productButtonPrice}>
                      {formatCurrency(product.defaultPrice || 0, 2)}/{product.unit}
                    </Text>
                  </TouchableOpacity>
                    );
                  })}
              </View>

              {/* Selected Items */}
              {deliveryItems.length > 0 && (
                <>
                  <Text style={styles.label}>Items</Text>
                  {deliveryItems.map((item) => (
                    <View key={item.productId} style={styles.itemRow}>
                      <View style={styles.itemInfo}>
                        <Text style={styles.itemName}>{item.productName}</Text>
                        <Text style={styles.itemStockText}>
                          Available: {(stockByProductId[item.productId] ?? 0).toFixed(1)} {item.unit}
                        </Text>
                        <View style={styles.itemControls}>
                          <TouchableOpacity
                            onPress={() => updateItemQuantity(item.productId, -1)}
                            style={styles.quantityButton}
                          >
                            <Text style={styles.quantityButtonText}>−</Text>
                          </TouchableOpacity>
                          <TextInput
                            style={styles.quantityInput}
                            value={itemQuantityInputs[item.productId] ?? String(item.quantity)}
                            onChangeText={(text) => handleItemQuantityInput(item.productId, text)}
                            onBlur={() => syncItemQuantityInputFromState(item.productId)}
                            keyboardType="numeric"
                            placeholder="0"
                          />
                          <Text style={styles.quantityUnitText}>{item.unit}</Text>
                          <TouchableOpacity
                            onPress={() => updateItemQuantity(item.productId, 1)}
                            style={styles.quantityButton}
                          >
                            <Text style={styles.quantityButtonText}>+</Text>
                          </TouchableOpacity>
                        </View>
                        {(() => {
                          const available = stockByProductId[item.productId] ?? 0;
                          const showWarning = available <= 0 || item.quantity > available;
                          if (!showWarning) return null;
                          return (
                            <Text style={styles.stockWarningText}>
                              {available <= 0
                                ? 'Available stock is 0 (warning only)'
                                : 'Selected quantity is higher than available stock'}
                            </Text>
                          );
                        })()}
                      </View>
                      <View style={styles.itemPriceContainer}>
                                                <Text style={styles.itemPriceLabel}>Default</Text>
                                                <Text style={styles.itemDefaultPrice}>
                                                  {formatCurrency(Number((item as any).defaultPrice ?? 0) || 0, 2)}/{item.unit}
                                                </Text>
                                                <Text style={styles.itemPriceLabel}>Selling Price</Text>
                        <TextInput
                          style={styles.priceInput}
                          value={Number.isFinite(Number(getSellingPrice(item))) ? String(getSellingPrice(item)) : ''}
                          onChangeText={(text) => {
                            const cleaned = sanitizeNumberInput(text);
                            updateItemPrice(item.productId, cleaned === '' ? 0 : parseFloat(cleaned) || 0);
                          }}
                          keyboardType="numeric"
                        />
                        <Text style={styles.itemTotal}>
                          {formatCurrency(Number(item.totalPrice) || 0, 2)}
                        </Text>
                      </View>
                    </View>
                  ))}

                  <View style={styles.totalContainer}>
                    <Text style={styles.totalLabel}>Total Amount:</Text>
                    <Text style={styles.totalValue}>
                      {formatCurrency(calculateTotal(), 2)}
                    </Text>
                  </View>
                </>
              )}

              {/* Notes */}
              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Add delivery notes..."
                multiline
                numberOfLines={3}
              />

              {entryMode === 'quickSale' && (
                <>
                  <Text style={styles.label}>Payment Status *</Text>
                  <View style={styles.methodButtons}>
                    <TouchableOpacity
                      style={[
                        styles.methodButton,
                        quickSalePaymentStatus === 'paid' && styles.methodButtonSelected,
                        { backgroundColor: quickSalePaymentStatus === 'paid' ? '#27ae60' : '#ecf0f1' },
                      ]}
                      onPress={() => setQuickSalePaymentStatus('paid')}
                    >
                      <Text
                        style={[
                          styles.methodButtonText,
                          quickSalePaymentStatus === 'paid' && styles.methodButtonTextSelected,
                        ]}
                      >
                        ✅ Paid Now
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.methodButton,
                        quickSalePaymentStatus === 'pending' && styles.methodButtonSelected,
                        { backgroundColor: quickSalePaymentStatus === 'pending' ? '#3498db' : '#ecf0f1' },
                      ]}
                      onPress={() => setQuickSalePaymentStatus('pending')}
                    >
                      <Text
                        style={[
                          styles.methodButtonText,
                          quickSalePaymentStatus === 'pending' && styles.methodButtonTextSelected,
                        ]}
                      >
                        ⏳ Pending
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {quickSalePaymentStatus === 'paid' && (
                    <>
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
                    </>
                  )}
                </>
              )}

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
                  onPress={entryMode === 'quickSale' ? saveQuickSale : saveDelivery}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.saveButtonText}>
                      {entryMode === 'quickSale' ? 'Save Quick Sale' : 'Save Delivery'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAwareScrollView>
          </View>
        </View>
      </Modal>

      {/* Payment Modal */}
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
              <Text style={styles.modalTitle}>Record Payment</Text>

              {/* Delivery Info */}
              {selectedPaymentDelivery && paymentShop && (
                <View style={styles.deliveryInfoBox}>
                  <Text style={styles.deliveryInfoText}>
                    <Text style={styles.deliveryInfoLabel}>Shop: </Text>
                    {paymentShop.name}
                  </Text>
                  <Text style={styles.deliveryInfoText}>
                    <Text style={styles.deliveryInfoLabel}>Invoice: </Text>
                    {selectedPaymentDelivery.invoiceNumber || '—'}
                  </Text>
                  <Text style={styles.deliveryInfoText}>
                    <Text style={styles.deliveryInfoLabel}>Date: </Text>
                    {selectedPaymentDelivery.deliveryDate?.toDate?.()?.toLocaleDateString?.() || '—'}
                  </Text>
                </View>
              )}

              {/* Payment Amount */}
              <Text style={styles.label}>Payment Amount (Rs) *</Text>
              <TextInput
                style={styles.input}
                value={paymentAmount}
                onChangeText={setPaymentAmount}
                placeholder="Enter amount"
                keyboardType="numeric"
              />

              {selectedPaymentDelivery && (() => {
                const totals = computePayableTotals(selectedPaymentDelivery);
                return (
                  <View style={styles.summaryBox}>
                    <Text style={styles.summaryRow}>
                      Delivered Total: {formatCurrency(totals.deliveredTotal, 2)}
                    </Text>
                    <Text style={styles.summaryRow}>
                      Return Value: {formatCurrency(totals.returnValue, 2)}
                    </Text>
                    <Text style={styles.summaryRowStrong}>
                      Payable Total: {formatCurrency(totals.payableTotal, 2)}
                    </Text>
                    <Text style={styles.summaryRow}>
                      Paid So Far: {formatCurrency(Number((selectedPaymentDelivery as any).paidAmount || 0) || 0, 2)}
                    </Text>
                    <Text style={styles.summaryRowStrong}>
                      Outstanding (Auto): {formatCurrency(totals.outstandingAfterReturns, 2)}
                    </Text>
                  </View>
                );
              })()}

              {/* Returned Items */}
              {selectedPaymentDelivery && (
                <View style={styles.returnsBox}>
                  <Text style={styles.sectionTitle}>Returned Items (Unsold)</Text>
                  <Text style={styles.returnMeta}>
                    Returns are automatically linked back to the original farmer batches.
                  </Text>

                  {(selectedPaymentDelivery.items || []).map((item: any) => {
                    const delivered = getDeliveredQty(item);
                    const returned = getReturnedQty(item);
                    const payableQty = Math.max(0, delivered - returned);
                    const price = Number(item?.sellingPrice ?? item?.pricePerUnit ?? 0) || 0;
                    const pid = String(item.productId || '');
                    return (
                      <View key={pid} style={styles.returnRow}>
                        <View style={styles.returnRowTop}>
                          <Text style={styles.returnName}>{item.productName}</Text>
                          <Text style={styles.returnMeta}>
                            Delivered: {delivered} {item.unit} @ Rs {price.toFixed(2)}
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
                          Payable: {payableQty} {item.unit}  |  Line: {formatCurrency(payableQty * price, 2)}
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
                    styles.paymentMethodButton,
                    modalPaymentMethod === 'cash' && styles.paymentMethodButtonSelected,
                    { backgroundColor: modalPaymentMethod === 'cash' ? '#27ae60' : '#ecf0f1' },
                  ]}
                  onPress={() => setModalPaymentMethod('cash')}
                >
                  <Text
                    style={[
                      styles.paymentMethodButtonText,
                      modalPaymentMethod === 'cash' && styles.paymentMethodButtonTextSelected,
                    ]}
                  >
                    💵 Cash
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.paymentMethodButton,
                    modalPaymentMethod === 'card' && styles.paymentMethodButtonSelected,
                    { backgroundColor: modalPaymentMethod === 'card' ? '#3498db' : '#ecf0f1' },
                  ]}
                  onPress={() => setModalPaymentMethod('card')}
                >
                  <Text
                    style={[
                      styles.paymentMethodButtonText,
                      modalPaymentMethod === 'card' && styles.paymentMethodButtonTextSelected,
                    ]}
                  >
                    💳 Card
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.paymentMethodButton,
                    modalPaymentMethod === 'bank' && styles.paymentMethodButtonSelected,
                    { backgroundColor: modalPaymentMethod === 'bank' ? '#9b59b6' : '#ecf0f1' },
                  ]}
                  onPress={() => setModalPaymentMethod('bank')}
                >
                  <Text
                    style={[
                      styles.paymentMethodButtonText,
                      modalPaymentMethod === 'bank' && styles.paymentMethodButtonTextSelected,
                    ]}
                  >
                    🏦 Bank
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Notes */}
              <Text style={styles.label}>Notes (Optional)</Text>
              <TextInput
                style={[styles.input, styles.paymentTextArea]}
                value={paymentNotes}
                onChangeText={setPaymentNotes}
                placeholder="Add payment notes..."
                multiline
                numberOfLines={3}
              />

              {/* Buttons */}
              <View style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.button, styles.cancelButton, isSubmittingPayment && { opacity: 0.6 }]}
                  onPress={() => setPaymentModalVisible(false)}
                  disabled={isSubmittingPayment}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton, isSubmittingPayment && { opacity: 0.6 }]}
                  onPress={savePayment}
                  disabled={isSubmittingPayment}
                >
                  <Text style={styles.saveButtonText}>
                    {isSubmittingPayment ? 'Processing...' : 'Record Payment'}
                  </Text>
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
  filterRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 15,
    paddingTop: 12,
    paddingBottom: 6,
  },
  filterChip: {
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#ecf0f1',
  },
  filterChipActive: {
    backgroundColor: '#27ae60',
    borderColor: '#27ae60',
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2c3e50',
  },
  filterChipTextActive: {
    color: '#fff',
  },
  list: {
    padding: 15,
  },
  deliveryCard: {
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
  deliveryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  deliveryHeaderLeft: {
    flex: 1,
  },
  shopName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 4,
  },
  deliveryDate: {
    fontSize: 13,
    color: '#7f8c8d',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  itemsList: {
    marginBottom: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#ecf0f1',
  },
  itemText: {
    fontSize: 14,
    color: '#34495e',
    marginBottom: 4,
  },
  amountContainer: {
    marginTop: 8,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  amountLabel: {
    fontSize: 14,
    color: '#7f8c8d',
  },
  amountValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#2c3e50',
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
  collectButton: {
    marginTop: 12,
    backgroundColor: '#27ae60',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  collectButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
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

  methodButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  methodButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    marginHorizontal: 4,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#bdc3c7',
  },
  methodButtonSelected: {
    borderColor: '#27ae60',
  },
  methodButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
  },
  methodButtonTextSelected: {
    color: '#fff',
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
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 10,
    backgroundColor: '#fff',
    color: '#000',
  },
  shopScroll: {
    marginBottom: 10,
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
  productsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  productButton: {
    backgroundColor: '#3498db',
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 8,
    marginRight: 10,
    marginBottom: 10,
  },
  productButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  productButtonPrice: {
    color: '#fff',
    fontSize: 12,
    opacity: 0.9,
  },
  itemRow: {
    flexDirection: 'row',
    backgroundColor: '#ecf0f1',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    justifyContent: 'space-between',
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 8,
  },
  itemStockText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#7f8c8d',
    marginBottom: 8,
  },
  stockWarningText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#e74c3c',
    marginTop: 8,
  },
  itemControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quantityButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  quantityButtonText: {
    fontSize: 20,
    color: '#27ae60',
    fontWeight: 'bold',
  },
  quantityText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2c3e50',
    marginHorizontal: 15,
  },
  quantityInput: {
    borderWidth: 1,
    borderColor: '#bdc3c7',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    width: 90,
    textAlign: 'center',
    marginHorizontal: 10,
    backgroundColor: '#fff',
    color: '#000',
  },
  quantityUnitText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2c3e50',
    marginRight: 10,
  },
  itemPriceContainer: {
    alignItems: 'flex-end',
  },
  itemPriceLabel: {
    fontSize: 12,
    color: '#7f8c8d',
    marginBottom: 4,
  },
  itemDefaultPrice: {
    fontSize: 12,
    color: '#2c3e50',
    fontWeight: '700',
    marginBottom: 6,
  },
  priceInput: {
    borderWidth: 1,
    borderColor: '#bdc3c7',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    width: 80,
    textAlign: 'right',
    marginBottom: 4,
  },
  itemTotal: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#27ae60',
  },
  totalContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#27ae60',
    padding: 15,
    borderRadius: 8,
    marginTop: 10,
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  totalValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 15,
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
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
  deliveryInfoBox: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#e9ecef',
  },
  deliveryInfoText: {
    fontSize: 14,
    marginBottom: 4,
    color: '#2c3e50',
  },
  deliveryInfoLabel: {
    fontWeight: '600',
    color: '#495057',
  },
  summaryBox: {
    backgroundColor: '#e8f4fd',
    padding: 12,
    borderRadius: 8,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#bee5eb',
  },
  summaryRow: {
    fontSize: 14,
    marginBottom: 4,
    color: '#2c3e50',
  },
  summaryRowStrong: {
    fontSize: 14,
    marginBottom: 4,
    color: '#2c3e50',
    fontWeight: '700',
  },
  returnsBox: {
    backgroundColor: '#fff3cd',
    padding: 12,
    borderRadius: 8,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#ffeaa7',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2c3e50',
    marginBottom: 8,
  },
  returnMeta: {
    fontSize: 12,
    color: '#6c757d',
    marginBottom: 8,
  },
  returnRow: {
    marginBottom: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#ffeaa7',
  },
  returnRowTop: {
    marginBottom: 8,
  },
  returnName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 2,
  },
  returnControls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  qtyBtn: {
    backgroundColor: '#e9ecef',
    borderRadius: 6,
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 4,
  },
  qtyBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#495057',
  },
  qtyInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    backgroundColor: '#fff',
    textAlign: 'center',
    width: 60,
    marginHorizontal: 4,
    color: '#000',
  },
  qtyHint: {
    fontSize: 12,
    color: '#6c757d',
    marginLeft: 8,
  },
  paymentMethodButtons: {
    flexDirection: 'row',
    marginBottom: 15,
    gap: 8,
  },
  paymentMethodButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
  },
  paymentMethodButtonSelected: {
    borderColor: 'transparent',
  },
  paymentMethodButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#495057',
  },
  paymentMethodButtonTextSelected: {
    color: '#fff',
  },
  paymentTextArea: {
    height: 80,
    textAlignVertical: 'top',
  },
});

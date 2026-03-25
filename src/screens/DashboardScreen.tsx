import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useNavigation } from '@react-navigation/native';
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import { refreshBus } from '../services/RefreshBus';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerSupplyService from '../services/FarmerSupplyService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import ProductService from '../services/ProductService';
import FarmerReturnAdjustmentService from '../services/FarmerReturnAdjustmentService';
import { Delivery, Payment, Product, FarmerPurchase, FarmerSupply } from '../types';
import { useAuth } from '../context/AuthContext';
import { addToBreakdown, formatBreakdown, formatQuantity, formatUnit, normalizeUnit, type QuantityBreakdown } from '../utils/quantity';
import { formatCurrency as formatCurrencyText } from '../utils/format';
import { computePendingToFarmers, computeStockByProductId, computePendingToShops, computePendingByShop } from '../services/AccountingService';
import { DashboardCacheService, type DashboardSnapshot } from '../services/DashboardCacheService';

export default function DashboardScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const formatCurrency = (value: number) => formatCurrencyText(value, 2);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // True while a background fetch is running after the cache was already shown
  const [isFreshDataLoading, setIsFreshDataLoading] = useState(false);

  const [todayBoughtQtyText, setTodayBoughtQtyText] = useState('0');
  const [todayBoughtAmount, setTodayBoughtAmount] = useState(0);
  const [pendingFarmerAmount, setPendingFarmerAmount] = useState(0);
  const [pendingFarmerCount, setPendingFarmerCount] = useState(0);

  // New: Packet tracking for End-of-Day Summary
  const [todayPacketsSold, setTodayPacketsSold] = useState(0);
  const [todayPacketsReturned, setTodayPacketsReturned] = useState(0);

  const [stockRows, setStockRows] = useState<
    Array<{ productId: string; productName: string; unit: string; quantity: number }>
  >([]);

  const [shopPendingRows, setShopPendingRows] = useState<
    Array<{ shopId: string; shopName: string; pendingAmount: number; daysOverdue: number }>
  >([]);

  const [todaySoldAmount, setTodaySoldAmount] = useState(0);
  const [todayCollectedAmount, setTodayCollectedAmount] = useState(0);
  const [pendingShopsAmount, setPendingShopsAmount] = useState(0);

  // ─── Cache helper ──────────────────────────────────────────────────────────
  // Applies a DashboardSnapshot to all state setters in one shot.
  // Used both when restoring from AsyncStorage cache and after a fresh load.
  const applySnapshot = useCallback((s: DashboardSnapshot) => {
    setTodayBoughtQtyText(s.todayBoughtQtyText);
    setTodayBoughtAmount(s.todayBoughtAmount);
    setPendingFarmerAmount(s.pendingFarmerAmount);
    setPendingFarmerCount(s.pendingFarmerCount);
    setTodaySoldAmount(s.todaySoldAmount);
    setTodayCollectedAmount(s.todayCollectedAmount);
    setPendingShopsAmount(s.pendingShopsAmount);
    setTodayPacketsSold(s.todayPacketsSold);
    setTodayPacketsReturned(s.todayPacketsReturned);
    setStockRows(s.stockRows);
    setShopPendingRows(s.shopPendingRows);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;

      // ── Stale-while-revalidate ──────────────────────────────────────────────
      // 1. Load cached snapshot instantly (< 50 ms) so the screen is never blank.
      // 2. Fetch fresh data from Firestore in the background.
      // 3. Update state + cache once fresh data arrives.
      DashboardCacheService.load(userId).then(snapshot => {
        if (snapshot) {
          applySnapshot(snapshot);
          setLoading(false);
          // Silently refresh in background — no blocking spinner
          setIsFreshDataLoading(true);
          loadDashboardData({ forceServer: false })
            .finally(() => setIsFreshDataLoading(false));
        } else {
          // No cache — show spinner for the first full load
          loadDashboardData({ forceServer: true });
        }
      });
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'deliveries', 'payments', 'dashboard'].includes(evt.topic)) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setRefreshing(true);
        loadDashboardData({ forceServer: true });
      }, 1500); // 1500 ms debounce: collapses rapid multi-event bursts (e.g. save delivery emits both 'deliveries' + 'dashboard')
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const loadDashboardData = async (options?: { forceServer?: boolean }) => {
    try {
      if (!userId) return;
      const source = options?.forceServer ? 'server' : undefined;
      const startOfDay = (date: Date) => {
        const d = new Date(date);
        d.setHours(0, 0, 0, 0);
        return d;
      };

      const getTime = (value: any) => {
        if (!value) return 0;
        if (typeof value?.toDate === 'function') return value.toDate().getTime();
        if (typeof value?.seconds === 'number') return value.seconds * 1000;
        const time = new Date(value).getTime();
        return Number.isFinite(time) ? time : 0;
      };

      const [
        todayDeliveries,
        todayPayments,
        todayPurchases,
        todayLegacySupplies,
        outstandingDeliveries,
        allPurchases,
        allLegacySupplies,
        allFarmerPayments,
        allReturnAdjustments,
        allDeliveries,
        allShopPayments,
        products,
      ] =
        await Promise.all([
          DeliveryService.getTodayDeliveries(userId, { source }),
          PaymentService.getTodayPayments(userId, { source }),
          FarmerPurchaseService.getTodayPurchases(userId, { source }),
          FarmerSupplyService.getTodaySupplies(userId, { source }),
          DeliveryService.getOutstandingDeliveries(userId, { source }),
          FarmerPurchaseService.getAll(userId, { source }),
          FarmerSupplyService.getAll(userId, { source }),
          FarmerPaymentService.getAll(userId, { source }),
          FarmerReturnAdjustmentService.getAll(userId),
          DeliveryService.getAll(userId, { source }),
          PaymentService.getAll(userId, { source }),
          ProductService.getAll(userId),
        ]);

      const productMeta = new Map<string, { name: string; unit: string }>();
      (products as Product[]).forEach(p => {
        if (p.id) productMeta.set(p.id, { name: p.name, unit: p.unit });
      });

      const todayBoughtBreakdown: QuantityBreakdown = {};
      for (const p of todayPurchases as FarmerPurchase[]) {
        for (const i of p.items || []) {
          const unit = i.unit || (i.productId ? productMeta.get(i.productId)?.unit : undefined);
          addToBreakdown(todayBoughtBreakdown, i.quantity || 0, unit);
        }
      }
      for (const s of todayLegacySupplies as FarmerSupply[]) {
        const unit = s.unit || (s.productId ? productMeta.get(s.productId)?.unit : undefined);
        addToBreakdown(todayBoughtBreakdown, s.quantity || 0, unit);
      }

      const boughtAmount = (todayPurchases as FarmerPurchase[]).reduce(
        (sum, p) => sum + (p.totalAmount || 0),
        0
      );

      const legacyBoughtAmount = (todayLegacySupplies as FarmerSupply[]).reduce(
        (sum, s) => sum + (s.totalPrice || 0),
        0
      );

      const pending = computePendingToFarmers({
        purchases: allPurchases as FarmerPurchase[],
        legacySupplies: allLegacySupplies as FarmerSupply[],
        farmerPayments: allFarmerPayments as any,
        returnAdjustments: allReturnAdjustments as any,
      });

      setTodayBoughtQtyText(formatBreakdown(todayBoughtBreakdown));
      setTodayBoughtAmount(boughtAmount + legacyBoughtAmount);
      setPendingFarmerAmount(pending.pendingAmount);
      setPendingFarmerCount(pending.pendingCount);

      const stockRowsRaw = computeStockByProductId({
        purchases: allPurchases as FarmerPurchase[],
        legacySupplies: allLegacySupplies as FarmerSupply[],
        deliveries: allDeliveries as Delivery[],
        products: products as Product[],
      });

      const stockList = stockRowsRaw
        .filter(r => r.quantity > 0.0001)
        .sort((a, b) => {
          const order: Record<string, number> = { kg: 0, packet: 1, box: 2, unit: 3 };
          const au = order[a.unit] ?? 99;
          const bu = order[b.unit] ?? 99;
          if (au !== bu) return au - bu;
          if (b.quantity !== a.quantity) return b.quantity - a.quantity;
          return a.productName.localeCompare(b.productName);
        });
      setStockRows(stockList);

      // Shop pending collections - use AccountingService for accurate calculations
      const shopPendingData = computePendingByShop({
        deliveries: allDeliveries as Delivery[],
        shopPayments: allShopPayments as Payment[],
      });

      const dayMs = 24 * 60 * 60 * 1000;
      const now = Date.now();
      const shopRows = shopPendingData
        .map(r => {
          const oldest = r.oldestDeliveryTime === Number.MAX_SAFE_INTEGER ? now : startOfDay(new Date(r.oldestDeliveryTime)).getTime();
          const daysOverdue = Math.max(0, Math.floor((now - oldest) / dayMs));
          return {
            shopId: r.shopId,
            shopName: r.shopName,
            pendingAmount: r.pendingAmount,
            daysOverdue,
          };
        })
        .sort((a, b) => b.daysOverdue - a.daysOverdue || b.pendingAmount - a.pendingAmount);
      setShopPendingRows(shopRows);

      // Calculate total pending amount to shops
      const shopPendingTotals = computePendingToShops({
        deliveries: allDeliveries as Delivery[],
        shopPayments: allShopPayments as Payment[],
      });
      setPendingShopsAmount(shopPendingTotals.pendingAmount);

      // End of day summary
      const soldAmt = (todayDeliveries as Delivery[]).reduce((sum, d) => sum + (d.totalAmount || 0), 0);
      const collectedAmt = (todayPayments as Payment[]).reduce((sum, p) => sum + (p.amount || 0), 0);

      // Calculate packets sold today (from delivery items)
      let packetsSold = 0;
      for (const delivery of todayDeliveries as Delivery[]) {
        for (const item of (delivery.items || []) as any[]) {
          const deliveredQty = Number(item?.deliveredQty ?? item?.quantity ?? 0) || 0;
          packetsSold += deliveredQty;
        }
      }

      // Calculate packets returned today (from payments recorded today that have returns)
      let packetsReturned = 0;
      for (const payment of todayPayments as Payment[]) {
        const returnsByProductId = (payment as any)?.returnsByProductId as Record<string, number> | undefined;
        if (returnsByProductId) {
          for (const qty of Object.values(returnsByProductId)) {
            packetsReturned += Number(qty || 0) || 0;
          }
        }
      }

      setTodaySoldAmount(soldAmt);
      setTodayCollectedAmount(collectedAmt);
      setTodayPacketsSold(packetsSold);
      setTodayPacketsReturned(packetsReturned);

      // ── Persist to AsyncStorage cache ────────────────────────────────────
      // Non-blocking: save computed values so the next screen open is instant.
      if (userId) {
        DashboardCacheService.save(userId, {
          todayBoughtQtyText: formatBreakdown(todayBoughtBreakdown),
          todayBoughtAmount: boughtAmount + legacyBoughtAmount,
          pendingFarmerAmount: pending.pendingAmount,
          pendingFarmerCount: pending.pendingCount,
          todaySoldAmount: soldAmt,
          todayCollectedAmount: collectedAmt,
          pendingShopsAmount: shopPendingTotals.pendingAmount,
          todayPacketsSold: packetsSold,
          todayPacketsReturned: packetsReturned,
          stockRows: stockList,
          shopPendingRows: shopRows,
        });
      }
    } catch (error: any) {
      console.error('Error loading dashboard data:', error);
      Alert.alert('Error', error?.message || 'Failed to load dashboard. Pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    // HARD REFRESH: Clear AsyncStorage cache and all in-memory state, then force server reads.
    // This ensures the user always gets the absolute latest data on manual pull-to-refresh.
    if (userId) DashboardCacheService.clear(userId);
    setPendingFarmerAmount(0);
    setPendingFarmerCount(0);
    setStockRows([]);
    setShopPendingRows([]);
    setTodayBoughtQtyText('0');
    setTodayBoughtAmount(0);
    setTodaySoldAmount(0);
    setTodayCollectedAmount(0);
    setPendingShopsAmount(0);
    setTodayPacketsSold(0);
    setTodayPacketsReturned(0);
    
    // Force server reads for all data
    loadDashboardData({ forceServer: true }).finally(() => {
      // Emit comprehensive refresh events to update all other screens
      refreshBus.emit('dashboard', 'hardRefresh');
      refreshBus.emit('payments', 'dashboardRefresh');
      refreshBus.emit('deliveries', 'dashboardRefresh');
      refreshBus.emit('farmers', 'dashboardRefresh');
      refreshBus.emit('shops', 'dashboardRefresh');
    });
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#27ae60']} />
      }
    >
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>🏠 Dashboard</Text>
          <Text style={styles.headerDate}>
            {new Date().toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </Text>
          <Text style={styles.headerHint}>What should I do next?</Text>
        </View>
        <TouchableOpacity 
          style={styles.refreshButton}
          onPress={onRefresh}
        >
          <Text style={styles.refreshText}>↻</Text>
        </TouchableOpacity>
      </View>

      {/* Subtle background-refresh indicator — shown only when stale cache was      */}
      {/* displayed and a fresh Firestore fetch is running silently in background. */}
      {isFreshDataLoading && (
        <View style={styles.freshDataBanner}>
          <ActivityIndicator size="small" color="#27ae60" />
          <Text style={styles.freshDataText}>Updating...</Text>
        </View>
      )}

      {/* 1) Farmer Intake */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} numberOfLines={2} ellipsizeMode="tail">
            👨‍🌾 Today’s Farmer Purchases
          </Text>
          <TouchableOpacity
            style={styles.sectionHeaderAction}
            onPress={() => navigation.navigate('More', { screen: 'FarmerSupplies', params: { openNewSupply: true } })}
          >
            <Text style={styles.primaryLink} numberOfLines={1} ellipsizeMode="tail">
              Add Farmer Purchase
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.card}>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Total bought today</Text>
            <Text style={styles.kvValue}>{todayBoughtQtyText}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Buying total today</Text>
            <Text style={styles.kvValue}>{formatCurrency(todayBoughtAmount)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>Pending farmer payments</Text>
            <Text style={[styles.kvValue, styles.dangerText]}>
              {formatCurrency(pendingFarmerAmount)} ({pendingFarmerCount})
            </Text>
          </View>
        </View>
      </View>

      {/* 2) Stock Overview */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>📦 Available Stock</Text>
        </View>

        <View style={styles.card}>
          {stockRows.length === 0 ? (
            <Text style={styles.mutedText}>No stock available</Text>
          ) : (
            (() => {
              const maxByUnit = new Map<string, number>();
              for (const r of stockRows) {
                maxByUnit.set(r.unit, Math.max(maxByUnit.get(r.unit) || 0, r.quantity));
              }
              return stockRows.map(row => {
                const maxQty = maxByUnit.get(row.unit) || 0;
                const pct = maxQty > 0 ? Math.max(0.05, row.quantity / maxQty) : 0;
                return (
                  <View key={row.productId} style={styles.stockRow}>
                    <View style={styles.stockRowTop}>
                      <Text style={styles.stockName}>🍄 {row.productName}</Text>
                      <Text style={styles.stockQty}>
                        {formatQuantity(row.quantity, row.unit)} {formatUnit(row.unit, row.quantity)}
                      </Text>
                    </View>
                    <View style={styles.stockBarBg}>
                      <View style={[styles.stockBarFill, { flex: pct }]} />
                      <View style={{ flex: 1 - pct }} />
                    </View>
                  </View>
                );
              });
            })()
          )}
        </View>
      </View>

      {/* 3) Shop Collections */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} numberOfLines={2} ellipsizeMode="tail">
            💰 Payments to Collect
          </Text>
          <TouchableOpacity
            style={styles.sectionHeaderAction}
            onPress={() => navigation.navigate('More', { screen: 'Outstanding' })}
          >
            <Text style={styles.primaryLink} numberOfLines={1} ellipsizeMode="tail">
              View All
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          {shopPendingRows.length === 0 ? (
            <Text style={styles.mutedText}>No pending shop payments</Text>
          ) : (
            shopPendingRows.slice(0, 8).map(row => (
              <View key={row.shopId} style={styles.pendingRow}>
                <View style={styles.pendingLeft}>
                  <Text style={styles.pendingShop}>🏪 {row.shopName || 'Unknown Shop'}</Text>
                  <Text style={styles.pendingMeta}>
                    {row.daysOverdue === 0 ? 'Today' : `${row.daysOverdue} day(s) overdue`}
                  </Text>
                </View>
                <Text style={[styles.pendingAmount, row.daysOverdue > 0 ? styles.dangerText : undefined]}>
                  {formatCurrency(row.pendingAmount)}
                </Text>
              </View>
            ))
          )}
        </View>
      </View>

      {/* 4) Sell / Delivery Actions */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>🚚 Sell Mushrooms Today</Text>
        </View>
        <View style={styles.actionGrid}>
          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonPrimary]}
            onPress={() => navigation.navigate('Deliveries', { openNewDelivery: true })}
          >
            <Text style={styles.actionButtonTitle}>➕ New Delivery</Text>
            <Text style={styles.actionButtonSub}>Quick selling + bill</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonPrimary]}
            onPress={() => navigation.navigate('Deliveries', { openQuickSale: true })}
          >
            <Text style={styles.actionButtonTitle}>⚡ Quick Sale</Text>
            <Text style={styles.actionButtonSub}>Paid immediately</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonSecondary]}
            onPress={() => navigation.navigate('Payments', { openNewPayment: true })}
          >
            <Text style={styles.actionButtonTitle}>💰 Record Payment</Text>
            <Text style={styles.actionButtonSub}>Collect old money</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 5) End of Day */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>🌙 End-of-Day Summary</Text>
        </View>
        <View style={styles.card}>
          {/* Packet Counts Section */}
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>📦 Packets sold today</Text>
            <Text style={styles.kvValue}>{todayPacketsSold.toFixed(0)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>↩️ Packets returned today</Text>
            <Text style={[styles.kvValue, todayPacketsReturned > 0 ? styles.warningText : undefined]}>
              {todayPacketsReturned.toFixed(0)}
            </Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>✅ Net packets sold</Text>
            <Text style={[styles.kvValue, styles.successText]}>
              {(todayPacketsSold - todayPacketsReturned).toFixed(0)}
            </Text>
          </View>
          
          {/* Divider */}
          <View style={styles.kvDivider} />
          
          {/* Money Section */}
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>💰 Sold today (Rs)</Text>
            <Text style={styles.kvValue}>{formatCurrency(todaySoldAmount)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>✅ Collected today</Text>
            <Text style={[styles.kvValue, styles.successText]}>{formatCurrency(todayCollectedAmount)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={styles.kvLabel}>⏳ Pending from Shops</Text>
            <Text style={[styles.kvValue, styles.dangerText]}>{formatCurrency(pendingShopsAmount)}</Text>
          </View>
          <View style={[styles.kvRow, { borderBottomWidth: 0 }]}
          >
            <Text style={styles.kvLabel}>👨‍🌾 Pending to Farmers</Text>
            <Text style={[styles.kvValue, styles.dangerText]}>{formatCurrency(pendingFarmerAmount)}</Text>
          </View>
        </View>
      </View>
    </ScrollView>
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
  freshDataBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
    backgroundColor: '#eafaf1',
    borderBottomWidth: 1,
    borderBottomColor: '#a9dfbf',
  },
  freshDataText: {
    fontSize: 11,
    color: '#27ae60',
    fontStyle: 'italic',
  },
  header: {
    backgroundColor: '#27ae60',
    padding: 20,
    paddingTop: 50,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerDate: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
    marginTop: 5,
  },
  headerHint: {
    fontSize: 13,
    color: '#fff',
    opacity: 0.9,
    marginTop: 8,
  },
  refreshButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  refreshText: {
    fontSize: 24,
    color: '#fff',
  },
  section: {
    padding: 15,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    paddingRight: 12,
  },
  sectionHeaderAction: {
    flexShrink: 0,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  primaryLink: {
    fontSize: 14,
    color: '#fff',
    backgroundColor: '#27ae60',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    fontWeight: '700',
    overflow: 'hidden',
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ecf0f1',
  },
  kvLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    fontWeight: '600',
  },
  kvValue: {
    fontSize: 15,
    color: '#2c3e50',
    fontWeight: '800',
  },
  mutedText: {
    fontSize: 14,
    color: '#95a5a6',
    fontWeight: '600',
  },
  dangerText: {
    color: '#e74c3c',
  },
  successText: {
    color: '#27ae60',
  },
  warningText: {
    color: '#e67e22',
  },
  kvDivider: {
    height: 1,
    backgroundColor: '#bdc3c7',
    marginVertical: 8,
  },
  stockRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ecf0f1',
  },
  stockRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  stockName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2c3e50',
  },
  stockQty: {
    fontSize: 14,
    fontWeight: '800',
    color: '#2c3e50',
  },
  stockBarBg: {
    flexDirection: 'row',
    height: 10,
    backgroundColor: '#ecf0f1',
    borderRadius: 999,
    overflow: 'hidden',
  },
  stockBarFill: {
    backgroundColor: '#27ae60',
  },
  pendingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#ecf0f1',
  },
  pendingLeft: {
    flex: 1,
    paddingRight: 12,
  },
  pendingShop: {
    fontSize: 14,
    fontWeight: '800',
    color: '#2c3e50',
    marginBottom: 4,
  },
  pendingMeta: {
    fontSize: 12,
    color: '#7f8c8d',
    fontWeight: '600',
  },
  pendingAmount: {
    fontSize: 14,
    fontWeight: '900',
    color: '#2c3e50',
  },
  actionGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  actionButtonPrimary: {
    backgroundColor: '#27ae60',
  },
  actionButtonSecondary: {
    backgroundColor: '#3498db',
  },
  actionButtonTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#fff',
    marginBottom: 6,
  },
  actionButtonSub: {
    fontSize: 12,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.9)',
  },
});

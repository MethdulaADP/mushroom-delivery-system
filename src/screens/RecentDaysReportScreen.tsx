import React, { useEffect, useMemo, useState } from 'react';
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
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerSupplyService from '../services/FarmerSupplyService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import { Delivery, Payment, FarmerPurchase, FarmerPayment, FarmerSupply } from '../types';
import { useAuth } from '../context/AuthContext';

function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function dayKey(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toDateSafe(value: any): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') return value.toDate();
  return null;
}

function formatMoney(amount: number) {
  return `Rs ${amount.toFixed(2)}`;
}

export default function RecentDaysReportScreen({ navigation, route }: any) {
  const { user } = useAuth();
  const userId = user?.uid;
  const days = (route?.params?.days as number | undefined) || 7;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [rows, setRows] = useState<
    Array<{
      key: string;
      date: Date;
      deliveriesAmount: number;
      deliveriesCount: number;
      paymentsAmount: number;
      paymentsCount: number;
      suppliesAmount: number;
      suppliesCount: number;
      farmerPaymentsAmount: number;
      farmerPaymentsCount: number;
      packetsSold: number;
      packetsReturned: number;
      returnValue: number;
    }>
  >([]);

  const dateList = useMemo(() => {
    const today = startOfDay(new Date());
    const list: Date[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      list.push(d);
    }
    return list;
  }, [days]);

  const load = async () => {
    try {
      if (!userId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      setLoading(true);
      const start = startOfDay(dateList[0] || new Date());
      const end = endOfDay(dateList[dateList.length - 1] || new Date());

      const [deliveries, payments, purchases, legacySupplies, farmerPayments] = await Promise.all([
        DeliveryService.getByDateRange(userId, start, end),
        PaymentService.getByDateRange(userId, start, end),
        FarmerPurchaseService.getByDateRange(userId, start, end),
        FarmerSupplyService.getByDateRange(userId, start, end),
        FarmerPaymentService.getByDateRange(userId, start, end),
      ]);

      const bucket: Record<
        string,
        {
          date: Date;
          deliveriesAmount: number;
          deliveriesCount: number;
          paymentsAmount: number;
          paymentsCount: number;
          suppliesAmount: number;
          suppliesCount: number;
          farmerPaymentsAmount: number;
          farmerPaymentsCount: number;
          packetsSold: number;
          packetsReturned: number;
          returnValue: number;
        }
      > = {};

      for (const d of dateList) {
        const k = dayKey(d);
        bucket[k] = {
          date: d,
          deliveriesAmount: 0,
          deliveriesCount: 0,
          paymentsAmount: 0,
          paymentsCount: 0,
          suppliesAmount: 0,
          suppliesCount: 0,
          farmerPaymentsAmount: 0,
          farmerPaymentsCount: 0,
          packetsSold: 0,
          packetsReturned: 0,
          returnValue: 0,
        };
      }

      // Create a map of deliveries by ID for return lookup
      const deliveriesById = new Map<string, Delivery>(
        (deliveries as Delivery[]).filter(d => d.id).map(d => [d.id!, d])
      );

      // Helper to get selling price from delivery item
      const getItemSellingPrice = (item: any): number => {
        const v = Number((item as any)?.sellingPrice ?? (item as any)?.pricePerUnit ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      // Helper to get delivered quantity from delivery item
      const getItemDeliveredQty = (item: any): number => {
        const v = Number((item as any)?.deliveredQty ?? (item as any)?.quantity ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      // Helper to get returned quantity from delivery item
      const getItemReturnedQty = (item: any): number => {
        const v = Number((item as any)?.returnedQty ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      // DELIVERY VALUE CALCULATION (NET SOLD QUANTITY BASED)
      // Delivery value = Σ[(deliveredQty − returnedQty) × sellingPrice]
      for (const d of deliveries as Delivery[]) {
        const dt = toDateSafe((d as any).deliveryDate);
        if (!dt) continue;
        const k = dayKey(startOfDay(dt));
        if (!bucket[k]) continue;
        bucket[k].deliveriesCount += 1;

        // Calculate net sold value and packet counts for this delivery
        for (const item of d.items || []) {
          const deliveredQty = getItemDeliveredQty(item);
          const returnedQty = getItemReturnedQty(item);
          const netSoldQty = Math.max(0, deliveredQty - returnedQty);
          const sellingPrice = getItemSellingPrice(item);

          bucket[k].deliveriesAmount += netSoldQty * sellingPrice;
          bucket[k].packetsSold += netSoldQty;  // NET sold packets
          bucket[k].packetsReturned += returnedQty;
          bucket[k].returnValue += returnedQty * sellingPrice;  // INFO ONLY
        }
      }

      // PAYMENT VALUE CALCULATION (PAYABLE AMOUNT AFTER RETURNS)
      // Payment value = Σ[payable amount after returns]
      for (const p of payments as Payment[]) {
        const dt = toDateSafe((p as any).paymentDate);
        if (!dt) continue;
        const k = dayKey(startOfDay(dt));
        if (!bucket[k]) continue;
        bucket[k].paymentsCount += 1;

        // Calculate payable amount after returns
        let payableAmount = Number(p.amount || 0) || 0;
        if (p.deliveryId) {
          const delivery = deliveriesById.get(p.deliveryId);
          if (delivery) {
            let deliveryPayableValue = 0;
            for (const item of delivery.items || []) {
              const deliveredQty = getItemDeliveredQty(item);
              const returnedQty = getItemReturnedQty(item);
              const netSoldQty = Math.max(0, deliveredQty - returnedQty);
              const sellingPrice = getItemSellingPrice(item);
              deliveryPayableValue += netSoldQty * sellingPrice;
            }
            // Cap payment at payable value
            payableAmount = Math.min(payableAmount, deliveryPayableValue);
          }
        }
        bucket[k].paymentsAmount += payableAmount;
      }

      for (const p of purchases as FarmerPurchase[]) {
        const dt = toDateSafe((p as any).purchaseDate);
        if (!dt) continue;
        const k = dayKey(startOfDay(dt));
        if (!bucket[k]) continue;
        bucket[k].suppliesCount += 1;
        bucket[k].suppliesAmount += p.totalAmount || 0;
      }

      for (const s of legacySupplies as FarmerSupply[]) {
        const dt = toDateSafe((s as any).supplyDate);
        if (!dt) continue;
        const k = dayKey(startOfDay(dt));
        if (!bucket[k]) continue;
        bucket[k].suppliesCount += 1;
        bucket[k].suppliesAmount += s.totalPrice || 0;
      }

      for (const fp of farmerPayments as FarmerPayment[]) {
        const dt = toDateSafe((fp as any).paymentDate);
        if (!dt) continue;
        const k = dayKey(startOfDay(dt));
        if (!bucket[k]) continue;
        bucket[k].farmerPaymentsCount += 1;
        bucket[k].farmerPaymentsAmount += fp.amount || 0;
      }

      const list = Object.entries(bucket)
        .map(([k, v]) => ({ key: k, ...v }))
        .sort((a, b) => b.date.getTime() - a.date.getTime());

      setRows(list);
    } catch (error: any) {
      console.error('Error loading recent days report:', error);
      Alert.alert('Error', error?.message || 'Failed to load recent days report');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    navigation?.setOptions?.({ headerShown: false });
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, userId]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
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
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>🗓️ Recent Days</Text>
        <Text style={styles.headerSubtitle}>Last {days} days summary</Text>
      </View>

      <View style={styles.section}>
        {rows.map(r => (
          <TouchableOpacity
            key={r.key}
            style={styles.dayCard}
            onPress={() => navigation.navigate('DailyReportDetail', { dateMs: r.date.getTime() })}
          >
            <View style={styles.dayHeader}>
              <Text style={styles.dayTitle}>{r.date.toLocaleDateString()}</Text>
              <Text style={styles.dayHint}>Tap for details</Text>
            </View>

            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Deliveries</Text>
                <Text style={styles.metricValue}>{r.deliveriesCount}</Text>
                <Text style={styles.metricSub}>{formatMoney(r.deliveriesAmount)}</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Collections</Text>
                <Text style={styles.metricValue}>{r.paymentsCount}</Text>
                <Text style={[styles.metricSub, { color: '#27ae60' }]}>{formatMoney(r.paymentsAmount)}</Text>
              </View>
            </View>

            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Supplies</Text>
                <Text style={styles.metricValue}>{r.suppliesCount}</Text>
                <Text style={[styles.metricSub, { color: '#e67e22' }]}>{formatMoney(r.suppliesAmount)}</Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Farmer Payments</Text>
                <Text style={styles.metricValue}>{r.farmerPaymentsCount}</Text>
                <Text style={[styles.metricSub, { color: '#8e44ad' }]}>{formatMoney(r.farmerPaymentsAmount)}</Text>
              </View>
            </View>

            {/* Packet Summary Row */}
            <View style={styles.packetSummaryRow}>
              <Text style={styles.packetSummaryLabel}>📦 Packets:</Text>
              <Text style={styles.packetSummaryText}>
                Sold {r.packetsSold} • Returned {r.packetsReturned} • Net {r.packetsSold - r.packetsReturned}
              </Text>
            </View>
          </TouchableOpacity>
        ))}

        {rows.length === 0 && <Text style={styles.emptyText}>No data.</Text>}
      </View>
    </ScrollView>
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
    backgroundColor: '#16a085',
    padding: 20,
    paddingTop: 50,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#fff',
    opacity: 0.9,
    marginTop: 5,
  },
  backBtn: {
    marginBottom: 10,
    alignSelf: 'flex-start',
  },
  backText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  section: {
    padding: 15,
  },
  dayCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  dayTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#2c3e50',
  },
  dayHint: {
    fontSize: 12,
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metricBox: {
    width: '48%',
    backgroundColor: '#f8f9fa',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  metricLabel: {
    fontSize: 12,
    color: '#7f8c8d',
    fontWeight: '700',
  },
  metricValue: {
    fontSize: 20,
    color: '#2c3e50',
    fontWeight: '900',
    marginTop: 4,
  },
  metricSub: {
    fontSize: 12,
    color: '#2c3e50',
    marginTop: 4,
    fontWeight: '700',
  },
  emptyText: {
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  packetSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eef9f2',
    padding: 10,
    borderRadius: 8,
    marginTop: 5,
  },
  packetSummaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#27ae60',
    marginRight: 8,
  },
  packetSummaryText: {
    fontSize: 12,
    color: '#2c3e50',
    fontWeight: '600',
  },
});

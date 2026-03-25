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
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerSupplyService from '../services/FarmerSupplyService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import ShopService from '../services/ShopService';
import FarmerService from '../services/FarmerService';
import { Delivery, Payment, FarmerPurchase, FarmerPayment, Shop, Farmer, FarmerSupply } from '../types';
import { useAuth } from '../context/AuthContext';
import { addToBreakdown, formatBreakdown, type QuantityBreakdown } from '../utils/quantity';
import {
  buildDailyReportHtml,
  formatReportDateTitle,
  loadDailyReport,
  startOfDay,
  endOfDay,
  type DailyReportData,
} from '../services/DailyReportService';

function toDateSafe(value: any): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') return value.toDate();
  return null;
}

function formatMoney(amount: number) {
  return `Rs ${amount.toFixed(2)}`;
}

export default function DailyReportDetailScreen({ route, navigation }: any) {
  const { user } = useAuth();
  const userId = user?.uid;

  const dateISO = route?.params?.dateISO as string | undefined;
  const dateMs = route?.params?.dateMs as number | undefined;
  const date = useMemo(() => {
    if (typeof dateMs === 'number' && Number.isFinite(dateMs)) {
      const d = new Date(dateMs);
      return isNaN(d.getTime()) ? new Date() : d;
    }
    const d = dateISO ? new Date(dateISO) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
  }, [dateISO, dateMs]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [report, setReport] = useState<DailyReportData | null>(null);

  const load = async () => {
    try {
      if (!userId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      setLoading(true);
      const result = await loadDailyReport(userId, date);
      setReport(result);
    } catch (error: any) {
      console.error('Error loading daily report:', error);
      Alert.alert('Error', error?.message || 'Failed to load daily report');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    navigation?.setOptions?.({ headerShown: false });
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateISO, dateMs, userId]);

  const onRefresh = () => {
    setRefreshing(true);
    load();
  };

  const deliveries = report?.deliveries || [];
  const payments = report?.payments || [];
  const purchases = report?.purchases || [];
  const farmerPayments = report?.farmerPayments || [];

  const exportPdf = async () => {
    try {
      const isAvailable = await Sharing.isAvailableAsync();
      if (!isAvailable) {
        Alert.alert('Not Available', 'Sharing is not available on this device.');
        return;
      }

      const html = buildDailyReportHtml({
        ...(report || (await loadDailyReport(userId!, date))),
      });

      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: `Daily Report - ${formatReportDateTitle(date)}`,
      });
    } catch (error: any) {
      console.error('Error exporting PDF:', error);
      Alert.alert('Error', error?.message || 'Failed to export PDF');
    }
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
        <Text style={styles.headerTitle}>📅 Daily Report — {formatReportDateTitle(date)}</Text>
        <Text style={styles.headerSubtitle}>{date.toLocaleDateString()}</Text>
      </View>

      <View style={styles.section}>
        <TouchableOpacity style={styles.exportButton} onPress={exportPdf}>
          <Text style={styles.exportButtonText}>Export PDF</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Summary</Text>
        <View style={styles.summaryGrid}>
          <View style={[styles.summaryCard, { backgroundColor: '#3498db' }]}
            >
            <Text style={styles.summaryValue}>{deliveries.length}</Text>
            <Text style={styles.summaryLabel}>Deliveries</Text>
            <Text style={styles.summarySub}>{formatMoney(report?.deliveryTotal || 0)}</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: '#27ae60' }]}
            >
            <Text style={styles.summaryValue}>{payments.length}</Text>
            <Text style={styles.summaryLabel}>Shop Payments</Text>
            <Text style={styles.summarySub}>{formatMoney(report?.paymentTotal || 0)}</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: '#e67e22' }]}
            >
            <Text style={styles.summaryValue}>{purchases.length}</Text>
            <Text style={styles.summaryLabel}>Supplies</Text>
            <Text style={styles.summarySub}>{formatMoney(report?.supplyTotal || 0)}</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: '#8e44ad' }]}
            >
            <Text style={styles.summaryValue}>{farmerPayments.length}</Text>
            <Text style={styles.summaryLabel}>Farmer Payments</Text>
            <Text style={styles.summarySub}>{formatMoney(report?.farmerPaymentTotal || 0)}</Text>
          </View>
        </View>
      </View>

      {/* Packet Summary Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📦 Packet Summary</Text>
        <View style={styles.packetRow}>
          <View style={[styles.packetCard, { backgroundColor: '#3498db' }]}>
            <Text style={styles.packetValue}>{report?.packetsSold || 0}</Text>
            <Text style={styles.packetLabel}>Packets Sold</Text>
          </View>
          <View style={[styles.packetCard, { backgroundColor: '#e74c3c' }]}>
            <Text style={styles.packetValue}>{report?.packetsReturned || 0}</Text>
            <Text style={styles.packetLabel}>Packets Returned</Text>
            <Text style={styles.packetSub}>{formatMoney(report?.returnValue || 0)}</Text>
          </View>
          <View style={[styles.packetCard, { backgroundColor: '#27ae60' }]}>
            <Text style={styles.packetValue}>{report?.netPacketsSold || 0}</Text>
            <Text style={styles.packetLabel}>Net Packets</Text>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Deliveries by Shop</Text>
        {(report?.deliveriesByShop || []).length === 0 ? (
          <Text style={styles.emptyText}>No deliveries for this day.</Text>
        ) : (
          (report?.deliveriesByShop || []).map(item => (
            <View key={`d-${item.id}`} style={styles.rowCard}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{item.count} deliveries</Text>
                <Text style={styles.rowMetaValue}>{formatMoney(item.amount)}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Payments by Shop</Text>
        {(report?.paymentsByShop || []).length === 0 ? (
          <Text style={styles.emptyText}>No shop payments for this day.</Text>
        ) : (
          (report?.paymentsByShop || []).map(item => (
            <View key={`p-${item.id}`} style={styles.rowCard}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{item.count} payments</Text>
                <Text style={styles.rowMetaValue}>{formatMoney(item.amount)}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Supplies by Farmer</Text>
        {(report?.suppliesByFarmer || []).length === 0 ? (
          <Text style={styles.emptyText}>No farmer supplies for this day.</Text>
        ) : (
          (report?.suppliesByFarmer || []).map(item => (
            <View key={`s-${item.id}`} style={styles.rowCard}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{item.count} bills • Qty {formatBreakdown(item.qtyByUnit)}</Text>
                <Text style={styles.rowMetaValue}>{formatMoney(item.amount)}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Farmer Payments by Farmer</Text>
        {(report?.farmerPaymentsByFarmer || []).length === 0 ? (
          <Text style={styles.emptyText}>No farmer payments for this day.</Text>
        ) : (
          (report?.farmerPaymentsByFarmer || []).map(item => (
            <View key={`fp-${item.id}`} style={styles.rowCard}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{item.count} payments</Text>
                <Text style={styles.rowMetaValue}>{formatMoney(item.amount)}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Last updated: {new Date().toLocaleString()}</Text>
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
    backgroundColor: '#2c3e50',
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
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 12,
  },
  exportButton: {
    backgroundColor: '#27ae60',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  exportButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  summaryCard: {
    width: '48%',
    padding: 16,
    borderRadius: 12,
    marginBottom: 10,
  },
  summaryValue: {
    fontSize: 26,
    fontWeight: '900',
    color: '#fff',
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
    marginTop: 4,
  },
  summarySub: {
    fontSize: 12,
    color: '#fff',
    opacity: 0.9,
    marginTop: 6,
  },
  rowCard: {
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#2c3e50',
    marginBottom: 6,
  },
  rowMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowMetaText: {
    fontSize: 12,
    color: '#7f8c8d',
    fontWeight: '600',
    maxWidth: '70%',
  },
  rowMetaValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#2c3e50',
  },
  emptyText: {
    color: '#95a5a6',
    fontStyle: 'italic',
  },
  footer: {
    padding: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: '#95a5a6',
  },
  // Packet summary styles
  packetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  packetCard: {
    flex: 1,
    padding: 12,
    borderRadius: 10,
    marginHorizontal: 3,
    alignItems: 'center',
  },
  packetValue: {
    fontSize: 22,
    fontWeight: '900',
    color: '#fff',
  },
  packetLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
    marginTop: 2,
  },
  packetSub: {
    fontSize: 10,
    color: '#fff',
    opacity: 0.9,
    marginTop: 2,
  },
});

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Shop, Delivery, Payment } from '../types';
import ShopService from '../services/ShopService';
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import { refreshBus } from '../services/RefreshBus';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/format';
import { computeDeliverySettlement, indexShopPayments } from '../services/AccountingService';

interface ShopOutstanding {
  shop: Shop;
  totalDeliveries: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  deliveryCount: number;
}

export default function OutstandingScreen() {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const userId = user?.uid;

  const [outstandingList, setOutstandingList] = useState<ShopOutstanding[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [totalOutstanding, setTotalOutstanding] = useState(0);

  const outstandingCountRef = useRef(0);

  useEffect(() => {
    outstandingCountRef.current = outstandingList.length;
  }, [outstandingList.length]);

  const loadData = async (options?: { forceServer?: boolean; showLoading?: boolean }) => {
    try {
      const showLoading = options?.showLoading ?? true;
      if (showLoading) setLoading(true);
      if (!userId) return;

      const source = options?.forceServer ? 'server' : undefined;

      const [shops, deliveries, payments] = await Promise.all([
        ShopService.getAll(userId),
        DeliveryService.getAll(userId, { source }), // Get all deliveries, not just outstanding
        PaymentService.getAll(userId, { source }), // Get all payments for calculations
      ]);

      const shopMap = new Map<string, ShopOutstanding>();
      
      // Index all payments for accurate calculations
      const { byDeliveryId } = indexShopPayments(payments as Payment[]);

      shops.forEach((shop: Shop) => {
        if (!shop.id) return;
        shopMap.set(shop.id, {
          shop,
          totalDeliveries: 0,
          totalAmount: 0,
          paidAmount: 0,
          outstandingAmount: 0,
          deliveryCount: 0,
        });
      });

      deliveries.forEach((delivery: Delivery) => {
        const shopData = shopMap.get(delivery.shopId);
        if (!shopData || !delivery.id) return;
        
        // Use AccountingService for accurate calculations
        const paid = byDeliveryId.get(String(delivery.id)) || 0;
        const settlement = computeDeliverySettlement(delivery, paid, (delivery as any)?.paidAmount);
        
        shopData.totalDeliveries++;
        shopData.totalAmount += settlement.totalAmount;
        shopData.paidAmount += settlement.alreadyPaid;
        shopData.outstandingAmount += settlement.outstanding;
        shopData.deliveryCount++;
      });

      const outstanding = Array.from(shopMap.values())
        .filter(item => item.outstandingAmount > 0)
        .sort((a, b) => b.outstandingAmount - a.outstandingAmount);

      setOutstandingList(outstanding);
      setTotalOutstanding(outstanding.reduce((sum, item) => sum + item.outstandingAmount, 0));
    } catch (error: any) {
      console.error('Error loading outstanding:', error);
      Alert.alert('Error', error?.message || 'Failed to load outstanding balances. Pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      if (!userId) return;
      loadData({ forceServer: true, showLoading: outstandingCountRef.current === 0 });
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
        loadData({ forceServer: true, showLoading: false });
      }, 200);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData({ forceServer: true, showLoading: false });
  };

  const renderOutstandingItem = ({ item }: { item: ShopOutstanding }) => {
    const percentage = item.totalAmount > 0 ? (item.paidAmount / item.totalAmount) * 100 : 0;

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => {
          navigation.navigate('Shops');
        }}
      >
        <View style={styles.cardHeader}>
          <View style={styles.shopInfo}>
            <Text style={styles.shopName}>{item.shop.name}</Text>
            <Text style={styles.shopPhone}>{item.shop.phone}</Text>
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.deliveryCount}</Text>
            <Text style={styles.badgeLabel}>Pending</Text>
          </View>
        </View>

        <View style={styles.amountContainer}>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Total:</Text>
            <Text style={styles.amountValue}>{formatCurrency(item.totalAmount, 2)}</Text>
          </View>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Paid:</Text>
            <Text style={[styles.amountValue, { color: '#27ae60' }]}>{formatCurrency(item.paidAmount, 2)}</Text>
          </View>
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Outstanding:</Text>
            <Text style={[styles.amountValue, { color: '#e74c3c', fontSize: 18 }]}>
              {formatCurrency(item.outstandingAmount, 2)}
            </Text>
          </View>
        </View>

        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${Math.max(0, Math.min(percentage, 100))}%` }]} />
        </View>
        <Text style={styles.progressText}>{percentage.toFixed(1)}% Paid</Text>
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

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>⚠️ Outstanding Balance</Text>
        <Text style={styles.headerSubtitle}>
          {outstandingList.length} shops • {formatCurrency(totalOutstanding, 2)} pending
        </Text>
      </View>

      <FlatList
        data={outstandingList}
        renderItem={renderOutstandingItem}
        keyExtractor={(item) => item.shop.id || ''}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#27ae60']} />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>✅</Text>
            <Text style={styles.emptyText}>All Clear!</Text>
            <Text style={styles.emptySubtext}>No outstanding payments</Text>
          </View>
        }
      />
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
    backgroundColor: '#e67e22',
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
  card: {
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
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  shopInfo: {
    flex: 1,
  },
  shopName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 4,
  },
  shopPhone: {
    fontSize: 14,
    color: '#7f8c8d',
  },
  badge: {
    backgroundColor: '#e74c3c',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    alignItems: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  badgeLabel: {
    color: '#fff',
    fontSize: 10,
    marginTop: 2,
  },
  amountContainer: {
    marginBottom: 12,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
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
  progressBar: {
    height: 8,
    backgroundColor: '#ecf0f1',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#27ae60',
  },
  progressText: {
    fontSize: 12,
    color: '#7f8c8d',
    textAlign: 'right',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
  },
  emptyIcon: {
    fontSize: 64,
    marginBottom: 20,
  },
  emptyText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#27ae60',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 16,
    color: '#95a5a6',
  },
});

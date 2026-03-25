import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import ReturnStoreService, { DailyReturnSummary, ProductReturnSummary } from '../services/ReturnStoreService';
import { formatUnit } from '../utils/quantity';

const ReturnStoreScreen = () => {
  const { user } = useAuth();
  const navigation = useNavigation();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [returnSummary, setReturnSummary] = useState<DailyReturnSummary | null>(null);
  const [selectedDate, setSelectedDate] = useState(new Date());

  const loadReturnSummary = useCallback(async (showRefresh = false) => {
    if (!user?.uid) return;
    
    try {
      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      
      const summary = await ReturnStoreService.getDailyReturnSummary(user.uid, selectedDate);
      setReturnSummary(summary);
    } catch (error) {
      console.error('Failed to load return summary:', error);
      Alert.alert('Error', 'Failed to load return data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.uid, selectedDate]);

  useEffect(() => {
    loadReturnSummary();
  }, [loadReturnSummary]);

  const handleDateChange = useCallback((direction: 'prev' | 'next' | 'today') => {
    const newDate = new Date(selectedDate);
    
    switch (direction) {
      case 'prev':
        newDate.setDate(newDate.getDate() - 1);
        break;
      case 'next':
        newDate.setDate(newDate.getDate() + 1);
        break;
      case 'today':
        return setSelectedDate(new Date());
    }
    
    setSelectedDate(newDate);
  }, [selectedDate]);

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  };

  const renderProductItem = ({ item }: { item: ProductReturnSummary }) => {
    const unit = formatUnit(item.unit, item.totalReturned);
    
    return (
      <View style={styles.productCard}>
        <View style={styles.productHeader}>
          <Text style={styles.productName}>{item.productName}</Text>
          <Text style={styles.returnValue}>Rs {item.returnValue.toFixed(2)}</Text>
        </View>
        <View style={styles.productDetails}>
          <Text style={styles.returnQuantity}>
            {item.totalReturned} {unit} returned
          </Text>
          <Text style={styles.buyingPrice}>
            Buying Price: Rs {item.buyingPrice.toFixed(2)} per {item.unit}
          </Text>
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#e67e22" />
        <Text style={styles.loadingText}>Loading return data...</Text>
      </View>
    );
  }

  const hasReturns = returnSummary && returnSummary.totalItems > 0;

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => loadReturnSummary(true)} />
      }
    >
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📦 Return Store</Text>
        <Text style={styles.headerSubtitle}>Product-level return tracking</Text>
      </View>

      {/* Date Navigation */}
      <View style={styles.dateNavigation}>
        <TouchableOpacity style={styles.dateButton} onPress={() => handleDateChange('prev')}>
          <Text style={styles.dateButtonText}>←</Text>
        </TouchableOpacity>
        
        <View style={styles.dateContainer}>
          <TouchableOpacity onPress={() => handleDateChange('today')}>
            <Text style={styles.selectedDate}>{formatDate(selectedDate)}</Text>
            {selectedDate.toDateString() === new Date().toDateString() && (
              <Text style={styles.todayIndicator}>Today</Text>
            )}
          </TouchableOpacity>
        </View>
        
        <TouchableOpacity style={styles.dateButton} onPress={() => handleDateChange('next')}>
          <Text style={styles.dateButtonText}>→</Text>
        </TouchableOpacity>
      </View>

      {/* Summary Cards */}
      <View style={styles.summarySection}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>{returnSummary?.totalItems || 0}</Text>
          <Text style={styles.summaryLabel}>Total Items Returned</Text>
        </View>
        
        <View style={styles.summaryCard}>
          <Text style={styles.summaryValue}>Rs {(returnSummary?.totalValue || 0).toFixed(2)}</Text>
          <Text style={styles.summaryLabel}>Farmer-Side Value</Text>
        </View>
      </View>

      {/* Information Notice */}
      <View style={styles.infoSection}>
        <Text style={styles.infoTitle}>ℹ️ About Return Store</Text>
        <Text style={styles.infoText}>
          This shows total returned items by product across all shop deliveries for the selected date. 
          Values are calculated using farmer buying prices to represent settlement costs. 
          Farmer settlements are handled manually in the settlement screen.
        </Text>
      </View>

      {/* Product Returns List */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Product Returns</Text>
        
        {!hasReturns ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>📭</Text>
            <Text style={styles.emptyTitle}>No Returns</Text>
            <Text style={styles.emptySubtitle}>
              No items were returned on {formatDate(selectedDate)}
            </Text>
          </View>
        ) : (
          <View style={styles.productList}>
            {returnSummary!.products.map((product: ProductReturnSummary, index: number) => (
              <View key={product.productId}>
                {renderProductItem({ item: product })}
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Manual Settlement Notice */}
      {hasReturns && (
        <View style={styles.settlementNotice}>
          <Text style={styles.settlementTitle}>🧑‍🌾 Farmer Settlement</Text>
          <Text style={styles.settlementText}>
            To settle returns with individual farmers, use the manual farmer settlement feature. 
            This allows you to allocate returned items to specific farmers based on physical sorting.
          </Text>
          <TouchableOpacity 
            style={styles.settlementButton}
            onPress={() => navigation.navigate('FarmerReturnAdjustment' as never)}
          >
            <Text style={styles.settlementButtonText}>Go to Manual Settlement →</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.bottomSpacer} />
    </ScrollView>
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
  dateNavigation: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  dateButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#e67e22',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateButtonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  dateContainer: {
    alignItems: 'center',
  },
  selectedDate: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    textAlign: 'center',
  },
  todayIndicator: {
    fontSize: 12,
    color: '#e67e22',
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 2,
  },
  summarySection: {
    flexDirection: 'row',
    padding: 20,
    gap: 15,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#e67e22',
    marginBottom: 5,
  },
  summaryLabel: {
    fontSize: 12,
    color: '#6c757d',
    textAlign: 'center',
    fontWeight: '600',
  },
  infoSection: {
    backgroundColor: '#fff3cd',
    padding: 15,
    margin: 20,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#f39c12',
  },
  infoTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#f39c12',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: '#856404',
    lineHeight: 20,
  },
  section: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 15,
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#6c757d',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6c757d',
    textAlign: 'center',
    lineHeight: 20,
  },
  productList: {
    gap: 12,
  },
  productCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  productHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  productName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2c3e50',
    flex: 1,
  },
  returnValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#e67e22',
  },
  productDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  returnQuantity: {
    fontSize: 14,
    color: '#6c757d',
    fontWeight: '600',
  },
  buyingPrice: {
    fontSize: 12,
    color: '#6c757d',
  },
  settlementNotice: {
    backgroundColor: '#e8f5e9',
    padding: 20,
    margin: 20,
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#27ae60',
  },
  settlementTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#27ae60',
    marginBottom: 10,
  },
  settlementText: {
    fontSize: 14,
    color: '#2c3e50',
    lineHeight: 20,
    marginBottom: 15,
  },
  settlementButton: {
    backgroundColor: '#27ae60',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  settlementButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  bottomSpacer: {
    height: 20,
  },
});

export default ReturnStoreScreen;
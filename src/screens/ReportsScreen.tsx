import React, { useState, useEffect } from 'react';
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
import DeliveryService from '../services/DeliveryService';
import PaymentService from '../services/PaymentService';
import FarmerPurchaseService from '../services/FarmerPurchaseService';
import FarmerSupplyService from '../services/FarmerSupplyService';
import FarmerPaymentService from '../services/FarmerPaymentService';
import ShopService from '../services/ShopService';
import FarmerService from '../services/FarmerService';
import ProductService from '../services/ProductService';
import FarmerReturnAdjustmentService from '../services/FarmerReturnAdjustmentService';
import { refreshBus } from '../services/RefreshBus';
import { computePendingToFarmers } from '../services/AccountingService';
import { Delivery, Payment, FarmerPurchase, FarmerSupply, FarmerPayment, Product, Shop } from '../types';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/format';

type MonthTrendRow = {
  label: string;
  sales: number;
  purchases: number;
  profit: number;
};

type ProductValueRow = {
  productId: string;
  name: string;
  value: number;
};

type ShopDelayRow = {
  shopId: string;
  name: string;
  avgDays: number;
  sampleCount: number;
};

type AdvancedAnalytics = {
  todayProfit: number;
  monthProfit: number;
  todaySales: number;
  monthSales: number;
  todayReturnsQty: number;
  todayReturnsValue: number;
  monthReturnsQty: number;
  monthReturnsValue: number;
  todayPurchases: number;
  monthPurchases: number;
  last3Months: MonthTrendRow[];
  topProducts: ProductValueRow[];
  leastProducts: ProductValueRow[];
  fastPayingShops: ShopDelayRow[];
  delayedPayingShops: ShopDelayRow[];
  cashFlow: {
    collectedThisMonth: number;
    pendingFromShops: number;
    pendingToFarmers: number;
    expectedCashPosition: number;
  };
  insights: string[];
};

interface ReportStats {
  // Delivery Stats
  totalDeliveries: number;
  todayDeliveries: number;
  weekDeliveries: number;
  monthDeliveries: number;
  totalDeliveryAmount: number;
  
  // Payment Stats
  totalPayments: number;
  todayPayments: number;
  todayCollection: number;
  weekCollection: number;
  monthCollection: number;
  
  // Outstanding Stats
  totalOutstanding: number;
  shopsWithOutstanding: number;
  
  // Supply Stats
  todaySupplies: number;
  weekSupplies: number;
  monthSupplies: number;
  totalSupplyAmount: number;
  
  // Master Data
  totalShops: number;
  activeFarmers: number;
  totalProducts: number;
}

export default function ReportsScreen({ navigation }: any) {
  const { user } = useAuth();
  const userId = user?.uid;

  const [stats, setStats] = useState<ReportStats>({
    totalDeliveries: 0,
    todayDeliveries: 0,
    weekDeliveries: 0,
    monthDeliveries: 0,
    totalDeliveryAmount: 0,
    totalPayments: 0,
    todayPayments: 0,
    todayCollection: 0,
    weekCollection: 0,
    monthCollection: 0,
    totalOutstanding: 0,
    shopsWithOutstanding: 0,
    todaySupplies: 0,
    weekSupplies: 0,
    monthSupplies: 0,
    totalSupplyAmount: 0,
    totalShops: 0,
    activeFarmers: 0,
    totalProducts: 0,
  });
  
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [advanced, setAdvanced] = useState<AdvancedAnalytics>({
    todayProfit: 0,
    monthProfit: 0,
    todaySales: 0,
    monthSales: 0,
    todayReturnsQty: 0,
    todayReturnsValue: 0,
    monthReturnsQty: 0,
    monthReturnsValue: 0,
    todayPurchases: 0,
    monthPurchases: 0,
    last3Months: [],
    topProducts: [],
    leastProducts: [],
    fastPayingShops: [],
    delayedPayingShops: [],
    cashFlow: {
      collectedThisMonth: 0,
      pendingFromShops: 0,
      pendingToFarmers: 0,
      expectedCashPosition: 0,
    },
    insights: [],
  });

  useFocusEffect(
    React.useCallback(() => {
      loadReports({ forceServer: true });
    }, [userId])
  );

  useEffect(() => {
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = refreshBus.subscribe(evt => {
      if (!userId) return;
      if (!['all', 'deliveries', 'payments', 'farmers', 'shops', 'products', 'dashboard'].includes(evt.topic)) return;

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setRefreshing(true);
        loadReports({ forceServer: true });
      }, 250);
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [userId]);

  const loadReports = async (options?: { forceServer?: boolean }) => {
    try {
      if (!userId) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      setLoading(true);

      const source = options?.forceServer ? 'server' : undefined;
      
      const [deliveries, payments, purchases, legacySupplies, farmerPayments, shops, farmers, products] = await Promise.all([
        DeliveryService.getAll(userId, { source }),
        PaymentService.getAll(userId, { source }),
        FarmerPurchaseService.getAll(userId, { source }),
        FarmerSupplyService.getAll(userId, { source }),
        FarmerPaymentService.getAll(userId, { source }),
        ShopService.getAll(userId, { source }),
        FarmerService.getAll(userId, { source }),
        ProductService.getAll(userId, { source }),
      ]);

      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

      const toDate = (value: any): Date | null => {
        if (!value) return null;
        if (typeof value?.toDate === 'function') {
          const d = value.toDate();
          return d instanceof Date && Number.isFinite(d.getTime()) ? d : null;
        }
        const d = new Date(value);
        return Number.isFinite(d.getTime()) ? d : null;
      };

      const sumNumbers = (values: number[]) => values.reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);

      const deliveriesById = new Map<string, Delivery>(
        (deliveries as Delivery[]).filter(d => d.id).map(d => [d.id!, d])
      );

      const getDeliveryItemUnitPrice = (item: any): number => {
        const v = Number((item as any)?.sellingPrice ?? (item as any)?.pricePerUnit ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      const getDeliveryItemDeliveredQty = (item: any): number => {
        const v = Number((item as any)?.deliveredQty ?? (item as any)?.quantity ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      const getDeliveryItemReturnedQty = (item: any): number => {
        const v = Number((item as any)?.returnedQty ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      // Helper to get buying price from purchase item
      const getPurchaseItemBuyingPrice = (item: any): number => {
        const v = Number((item as any)?.buyingPrice ?? (item as any)?.pricePerUnit ?? 0);
        return Number.isFinite(v) ? v : 0;
      };

      // Build average buying price per product from all purchases
      // This is used to estimate cost for profit calculation
      const buildAvgBuyingPriceByProductId = (purchaseList: FarmerPurchase[], supplyList: FarmerSupply[]): Map<string, number> => {
        const totals = new Map<string, { totalCost: number; totalQty: number }>();
        
        // From FarmerPurchase items
        for (const p of purchaseList) {
          for (const item of (p.items || []) as any[]) {
            const productId = String(item?.productId || '');
            if (!productId) continue;
            const qty = Number(item?.quantity || 0) || 0;
            const price = getPurchaseItemBuyingPrice(item);
            if (qty <= 0) continue;
            const curr = totals.get(productId) || { totalCost: 0, totalQty: 0 };
            curr.totalCost += qty * price;
            curr.totalQty += qty;
            totals.set(productId, curr);
          }
        }
        
        // From legacy FarmerSupply
        for (const s of supplyList) {
          const productId = String((s as any)?.productId || '');
          if (!productId) continue;
          const qty = Number((s as any)?.quantity || 0) || 0;
          const price = Number((s as any)?.pricePerUnit || 0) || 0;
          if (qty <= 0) continue;
          const curr = totals.get(productId) || { totalCost: 0, totalQty: 0 };
          curr.totalCost += qty * price;
          curr.totalQty += qty;
          totals.set(productId, curr);
        }
        
        // Compute average price per product
        const avgPrices = new Map<string, number>();
        for (const [productId, { totalCost, totalQty }] of totals.entries()) {
          avgPrices.set(productId, totalQty > 0 ? totalCost / totalQty : 0);
        }
        return avgPrices;
      };

      // DELIVERY-BASED PROFIT CALCULATION
      // Revenue = Σ[(deliveredQty - returnedQty) × sellingPrice]
      // Cost = Σ[(deliveredQty - returnedQty) × avgBuyingPrice]
      // Profit = Revenue - Cost
      const computeDeliveryBasedProfit = (
        deliveryList: Delivery[],
        avgBuyingPriceByProductId: Map<string, number>
      ): { revenue: number; cost: number; profit: number } => {
        let revenue = 0;
        let cost = 0;
        
        for (const d of deliveryList) {
          for (const item of (d.items || []) as any[]) {
            const deliveredQty = getDeliveryItemDeliveredQty(item);
            const returnedQty = getDeliveryItemReturnedQty(item);
            const soldQty = Math.max(0, deliveredQty - returnedQty);
            
            // If soldQty <= 0, this delivery item contributes ZERO to profit
            if (soldQty <= 0) continue;
            
            const sellingPrice = getDeliveryItemUnitPrice(item);
            const productId = String(item?.productId || '');
            const buyingPrice = avgBuyingPriceByProductId.get(productId) || 0;
            
            revenue += soldQty * sellingPrice;
            cost += soldQty * buyingPrice;
          }
        }
        
        return { revenue, cost, profit: revenue - cost };
      };

      const computeDeliveryPayableTotal = (delivery: Delivery): number => {
        const items = (delivery.items || []) as any[];
        return items.reduce((sum, item) => {
          const deliveredQty = getDeliveryItemDeliveredQty(item);
          // RULE: Shop returns reduce shop payable (what shop owes us)
          const returnedQty = getDeliveryItemReturnedQty(item);
          const payableQty = Math.max(0, deliveredQty - returnedQty);
          const unitPrice = getDeliveryItemUnitPrice(item);
          return sum + payableQty * unitPrice;
        }, 0);
      };

      // RULE: Returns (returnedQty) have ZERO financial value.
      // They are QUANTITY ONLY - do NOT affect profit calculation.
      // This function is kept for INFO display but NOT used in profit math.
      const computeDeliveryNetFarmerCost = (delivery: Delivery): number => {
        // NOT USED IN PROFIT - kept for reference only
        return 0;
      };

      // computeReturnsForPayments: INFO ONLY - for display, NOT for profit calculation
      const computeReturnsForPayments = (arr: Payment[]) => {
        let qty = 0;
        let value = 0;

        for (const p of arr) {
          const byProduct = (p as any)?.returnsByProductId as Record<string, number> | undefined;
          if (!byProduct) continue;
          if (!p.deliveryId) continue;
          const delivery = deliveriesById.get(p.deliveryId);
          if (!delivery) continue;

          const items = (delivery.items || []) as any[];
          for (const [productId, rawQty] of Object.entries(byProduct)) {
            const returnedQty = Number(rawQty || 0) || 0;
            if (returnedQty <= 0) continue;
            qty += returnedQty;
            const item = items.find(i => i?.productId === productId);
            const unitPrice = item ? getDeliveryItemUnitPrice(item) : 0;
            value += returnedQty * unitPrice;
          }
        }

        return { qty, value };
      };

      const computeNetFarmerCostForPayments = (arr: Payment[]) => {
        const paidByDeliveryId: Record<string, number> = {};
        for (const p of arr) {
          if (!p.deliveryId) continue;
          const amt = Number(p.amount || 0) || 0;
          paidByDeliveryId[p.deliveryId] = (paidByDeliveryId[p.deliveryId] || 0) + amt;
        }

        let total = 0;
        for (const [deliveryId, paidAmount] of Object.entries(paidByDeliveryId)) {
          const delivery = deliveriesById.get(deliveryId);
          if (!delivery) continue;

          const payableTotal = Number(delivery.totalAmount || 0) || computeDeliveryPayableTotal(delivery);
          if (payableTotal <= 0) continue;

          const ratio = Math.max(0, Math.min(1, paidAmount / payableTotal));
          const cost = computeDeliveryNetFarmerCost(delivery);
          total += cost * ratio;
        }

        return total;
      };

      // Delivery Stats
      const todayDeliveries = deliveries.filter((d: Delivery) => 
        d.deliveryDate?.toDate() >= todayStart
      );
      const weekDeliveries = deliveries.filter((d: Delivery) => 
        d.deliveryDate?.toDate() >= weekStart
      );
      const monthDeliveries = deliveries.filter((d: Delivery) => 
        d.deliveryDate?.toDate() >= monthStart
      );
      const totalDeliveryAmount = deliveries.reduce((sum: number, d: Delivery) => sum + d.totalAmount, 0);

      // PROFIT CALCULATION RULE (DELIVERY-BASED):
      // Profit = Revenue - Cost
      // Revenue = Σ[(deliveredQty - returnedQty) × sellingPrice] from deliveries
      // Cost = Σ[(deliveredQty - returnedQty) × avgBuyingPrice] from purchases
      // Returns have ZERO financial value - returned items do NOT contribute to profit
      // Payment collection does NOT affect profit - only sold quantity matters
      const todayEndExclusive = new Date(todayStart);
      todayEndExclusive.setDate(todayEndExclusive.getDate() + 1);

      const monthEndExclusive = new Date(now.getFullYear(), now.getMonth() + 1, 1);

      // Build average buying price per product from ALL purchases (for cost estimation)
      const avgBuyingPriceByProductId = buildAvgBuyingPriceByProductId(
        purchases as FarmerPurchase[],
        legacySupplies as FarmerSupply[]
      );

      // Shop Payment Stats (cash collected - for cash flow display, NOT for profit)
      const todayPayments = payments.filter((p: Payment) => 
        p.paymentDate?.toDate() >= todayStart
      );
      const weekPayments = payments.filter((p: Payment) => 
        p.paymentDate?.toDate() >= weekStart
      );
      const monthPayments = payments.filter((p: Payment) => 
        p.paymentDate?.toDate() >= monthStart
      );
      const todayCollection = todayPayments.reduce((sum: number, p: Payment) => sum + p.amount, 0);
      const weekCollection = weekPayments.reduce((sum: number, p: Payment) => sum + p.amount, 0);
      const monthCollection = monthPayments.reduce((sum: number, p: Payment) => sum + p.amount, 0);

      // Returns - INFO ONLY, NOT used in profit calculation
      const todayReturns = computeReturnsForPayments(todayPayments as Payment[]);
      const monthReturns = computeReturnsForPayments(
        (payments as Payment[]).filter(p => {
          const d = toDate((p as any).paymentDate);
          return d ? d >= monthStart && d < monthEndExclusive : false;
        })
      );

      // Farmer Payments (actual cash paid to farmers - for cash flow display, NOT for profit)
      const todayFarmerPayments = (farmerPayments as FarmerPayment[]).filter(fp => {
        const d = toDate((fp as any).paymentDate);
        return d ? d >= todayStart && d < todayEndExclusive : false;
      });
      const monthFarmerPayments = (farmerPayments as FarmerPayment[]).filter(fp => {
        const d = toDate((fp as any).paymentDate);
        return d ? d >= monthStart && d < monthEndExclusive : false;
      });

      // Cash flow amounts (for display only - NOT for profit calculation)
      const todayCashPaidToFarmers = todayFarmerPayments.reduce((sum, fp) => sum + (Number(fp.amount) || 0), 0);
      const monthCashPaidToFarmers = monthFarmerPayments.reduce((sum, fp) => sum + (Number(fp.amount) || 0), 0);

      // DELIVERY-BASED PROFIT CALCULATION
      // Profit is calculated from SOLD quantity only (deliveredQty - returnedQty)
      // Payment collection and farmer payment timing do NOT affect profit
      const todayProfitResult = computeDeliveryBasedProfit(
        todayDeliveries as Delivery[],
        avgBuyingPriceByProductId
      );
      const monthProfitResult = computeDeliveryBasedProfit(
        monthDeliveries as Delivery[],
        avgBuyingPriceByProductId
      );

      const todaySales = todayProfitResult.revenue; // Revenue from sold items
      const monthSales = monthProfitResult.revenue; // Revenue from sold items
      const todayPurchasesCost = todayProfitResult.cost; // Cost of sold items
      const monthPurchasesCost = monthProfitResult.cost; // Cost of sold items
      const todayProfit = todayProfitResult.profit; // Revenue - Cost
      const monthProfit = monthProfitResult.profit; // Revenue - Cost

      // Outstanding Stats
      const outstandingDeliveries = await DeliveryService.getOutstandingDeliveries(userId);
      const totalOutstanding = outstandingDeliveries.reduce(
        (sum, d) => sum + (d.outstandingAmount || 0), 0
      );
      const shopsWithOutstanding = new Set(
        outstandingDeliveries.map(d => d.shopId)
      ).size;

      // Supply Stats
      const todaySupplies = purchases.filter((p: FarmerPurchase) =>
        p.purchaseDate?.toDate() >= todayStart
      );
      const weekSupplies = purchases.filter((p: FarmerPurchase) =>
        p.purchaseDate?.toDate() >= weekStart
      );
      const monthSupplies = purchases.filter((p: FarmerPurchase) =>
        p.purchaseDate?.toDate() >= monthStart
      );
      const legacyToday = legacySupplies.filter((s: FarmerSupply) => s.supplyDate?.toDate() >= todayStart);
      const legacyWeek = legacySupplies.filter((s: FarmerSupply) => s.supplyDate?.toDate() >= weekStart);
      const legacyMonth = legacySupplies.filter((s: FarmerSupply) => s.supplyDate?.toDate() >= monthStart);

      const totalSupplyAmount = purchases.reduce(
        (sum: number, p: FarmerPurchase) => sum + (p.totalAmount || 0),
        0
      ) + legacySupplies.reduce((sum: number, s: FarmerSupply) => sum + (s.totalPrice || 0), 0);

      // Monthly Trend Analysis (last 3 months)
      // RULE: Profit is DELIVERY-BASED = Revenue (sold qty × selling price) - Cost (sold qty × buying price)
      // Payment collection and farmer payment timing do NOT affect profit
      const buildMonthLabel = (date: Date) =>
        date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

      const last3Months: MonthTrendRow[] = [0, 1, 2].map(offset => {
        const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 1);
        
        // Filter deliveries in this month range
        const deliveriesInRange = (deliveries as Delivery[]).filter(d => {
          const date = toDate((d as any).deliveryDate);
          return date ? date >= start && date < end : false;
        });
        
        // Compute delivery-based profit for this month
        const monthResult = computeDeliveryBasedProfit(deliveriesInRange, avgBuyingPriceByProductId);
        
        return {
          label: buildMonthLabel(start),
          sales: monthResult.revenue,      // Revenue from sold items
          purchases: monthResult.cost,     // Cost of sold items
          profit: monthResult.profit,      // Revenue - Cost
        };
      }).reverse();

      // Product Performance (this month, by value)
      const productsById = new Map<string, Product>((products as Product[]).filter(p => p.id).map(p => [p.id!, p]));
      const monthDeliveriesForProducts = (deliveries as Delivery[]).filter(d => {
        const date = toDate((d as any).deliveryDate);
        return date ? date >= monthStart && date < monthEndExclusive : false;
      });

      const productValueById: Record<string, number> = {};
      for (const delivery of monthDeliveriesForProducts) {
        for (const item of delivery.items || []) {
          const pid = item.productId;
          if (!pid) continue;
          const deliveredQty = getDeliveryItemDeliveredQty(item);
          const returnedQty = getDeliveryItemReturnedQty(item);
          const payableQty = Math.max(0, deliveredQty - returnedQty);
          const unitPrice = getDeliveryItemUnitPrice(item);
          const v = payableQty * unitPrice;
          productValueById[pid] = (productValueById[pid] || 0) + (Number.isFinite(v) ? v : 0);
        }
      }

      const productValueRows: ProductValueRow[] = (products as Product[])
        .filter(p => p.id)
        .map(p => {
          const productId = p.id!;
          const value = Number(productValueById[productId] || 0);
          return { productId, name: p.name, value: Number.isFinite(value) ? value : 0 };
        });

      const topProducts = [...productValueRows]
        .filter(r => r.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 3);

      const leastProducts = [...productValueRows]
        .sort((a, b) => a.value - b.value)
        .slice(0, 3);

      // Shop Payment Behavior (average days to FULL payment per delivery)
      const paymentsByDeliveryId = new Map<string, Payment[]>();
      for (const p of payments as Payment[]) {
        if (!p.deliveryId) continue;
        const arr = paymentsByDeliveryId.get(p.deliveryId) || [];
        arr.push(p);
        paymentsByDeliveryId.set(p.deliveryId, arr);
      }
      for (const [deliveryId, arr] of paymentsByDeliveryId.entries()) {
        arr.sort((a, b) => {
          const aT = toDate((a as any).paymentDate)?.getTime() || 0;
          const bT = toDate((b as any).paymentDate)?.getTime() || 0;
          return aT - bT;
        });
      }

      const shopNameById = new Map<string, string>((shops as Shop[]).filter(s => s.id).map(s => [s.id!, s.name]));
      const delaySamplesByShopId: Record<string, number[]> = {};

      for (const d of deliveries as Delivery[]) {
        if (d.paymentStatus !== 'paid') continue;
        if (!d.id) continue;

        const deliveryDate = toDate((d as any).deliveryDate);
        if (!deliveryDate) continue;

        const deliveryPayments = paymentsByDeliveryId.get(d.id) || [];
        if (deliveryPayments.length === 0) continue;

        let cumulative = 0;
        let completionDate: Date | null = null;
        for (const p of deliveryPayments) {
          const pDate = toDate((p as any).paymentDate);
          if (!pDate) continue;
          cumulative += Number(p.amount || 0);
          if (cumulative >= Number(d.totalAmount || 0)) {
            completionDate = pDate;
            break;
          }
        }
        if (!completionDate) {
          // Fall back to last payment date if we can't find the exact completion moment.
          completionDate = toDate((deliveryPayments[deliveryPayments.length - 1] as any)?.paymentDate);
        }
        if (!completionDate) continue;

        const delayMs = completionDate.getTime() - deliveryDate.getTime();
        const delayDays = Math.max(0, delayMs / (24 * 60 * 60 * 1000));

        const shopId = d.shopId;
        if (!delaySamplesByShopId[shopId]) delaySamplesByShopId[shopId] = [];
        delaySamplesByShopId[shopId].push(delayDays);
      }

      const shopDelayRows: ShopDelayRow[] = Object.entries(delaySamplesByShopId)
        .map(([shopId, delays]) => {
          const avg = delays.length ? sumNumbers(delays) / delays.length : 0;
          return {
            shopId,
            name: shopNameById.get(shopId) || 'Unknown Shop',
            avgDays: avg,
            sampleCount: delays.length,
          };
        })
        .sort((a, b) => a.avgDays - b.avgDays);

      const fastPayingShops = shopDelayRows.slice(0, 3);
      const delayedPayingShops = [...shopDelayRows].reverse().slice(0, 3);

      // Cash Flow Snapshot
      // RULE: pending to farmers = total purchases - farmer payments - manual return adjustments
      // Shop returns (returnedQty) do NOT reduce farmer pending.
      const returnAdjustments = await FarmerReturnAdjustmentService.getAll(userId);
      const pending = computePendingToFarmers({
        purchases: purchases as FarmerPurchase[],
        legacySupplies: legacySupplies as FarmerSupply[],
        farmerPayments: farmerPayments as FarmerPayment[],
        returnAdjustments: returnAdjustments as any,
      });
      const pendingToFarmers = pending.pendingAmount;

      const cashFlow = {
        collectedThisMonth: monthCollection,
        pendingFromShops: totalOutstanding,
        pendingToFarmers,
        expectedCashPosition: monthCollection + totalOutstanding - pendingToFarmers,
      };

      // Business Insights
      const insights: string[] = [];
      if (monthProfit < 0) insights.push('Loss this month: expenses are higher than sales.');
      if (cashFlow.pendingFromShops > 0 && cashFlow.pendingFromShops >= cashFlow.collectedThisMonth * 0.5) {
        insights.push('High pending shop payments: consider follow-ups for collections.');
      }
      const currentMonthRow = last3Months[last3Months.length - 1];
      const previousMonthRow = last3Months[last3Months.length - 2];
      if (currentMonthRow && previousMonthRow) {
        const prev = previousMonthRow.sales || 0;
        const curr = currentMonthRow.sales || 0;
        if (prev > 0) {
          const changePct = ((curr - prev) / prev) * 100;
          if (changePct <= -10) insights.push(`Sales dropped ${Math.abs(changePct).toFixed(0)}% vs last month.`);
          if (changePct >= 10) insights.push(`Sales grew ${changePct.toFixed(0)}% vs last month.`);
        }
      }
      if (topProducts[0]) insights.push(`Best performing product this month: ${topProducts[0].name}.`);
      if (delayedPayingShops[0] && delayedPayingShops[0].avgDays >= 7) {
        insights.push(`Some shops pay slowly (avg ${delayedPayingShops[0].avgDays.toFixed(1)} days).`);
      }

      // FarmerPayment data is used for event-sourced pending-to-farmers calculations.

      setStats({
        totalDeliveries: deliveries.length,
        todayDeliveries: todayDeliveries.length,
        weekDeliveries: weekDeliveries.length,
        monthDeliveries: monthDeliveries.length,
        totalDeliveryAmount,
        totalPayments: payments.length,
        todayPayments: todayPayments.length,
        todayCollection,
        weekCollection,
        monthCollection,
        totalOutstanding,
        shopsWithOutstanding,
        todaySupplies: todaySupplies.length + legacyToday.length,
        weekSupplies: weekSupplies.length + legacyWeek.length,
        monthSupplies: monthSupplies.length + legacyMonth.length,
        totalSupplyAmount,
        totalShops: shops.length,
        activeFarmers: farmers.length,
        totalProducts: products.length,
      });

      setAdvanced({
        todayProfit,
        monthProfit,
        todaySales,
        monthSales,
        todayReturnsQty: todayReturns.qty,
        todayReturnsValue: todayReturns.value,
        monthReturnsQty: monthReturns.qty,
        monthReturnsValue: monthReturns.value,
        todayPurchases: todayPurchasesCost,
        monthPurchases: monthPurchasesCost,
        last3Months,
        topProducts,
        leastProducts,
        fastPayingShops,
        delayedPayingShops,
        cashFlow,
        insights,
      });
    } catch (error: any) {
      console.error('Error loading reports:', error);
      Alert.alert('Error', error?.message || 'Failed to load reports. Pull to refresh.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadReports({ forceServer: true });
  };

  const openTodayReport = () => {
    navigation.navigate('DailyReportDetail', { dateMs: new Date().getTime() });
  };

  const openRecentDays = () => {
    navigation.navigate('RecentDaysReport', { days: 7 });
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#27ae60" />
      </View>
    );
  }

  const topProductsDisplay = advanced.topProducts;
  const topProductIds = new Set(topProductsDisplay.map(p => p.productId));
  const leastProductsDisplay = advanced.leastProducts
    .filter(p => !topProductIds.has(p.productId))
    .slice(0, 3);
  const showLimitedProductDataNote =
    topProductsDisplay.length > 0 && leastProductsDisplay.length < 3;

  const formatAvgDaysLabel = (avgDays: number): string => {
    const rounded = Math.round((Number(avgDays) || 0) * 10) / 10;
    return rounded === 0 ? 'Same day' : `${rounded.toFixed(1)}d`;
  };

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#27ae60']} />
      }
    >
      <View style={styles.header}>
        <Text style={styles.headerTitle}>📊 Reports & Analytics</Text>
        <Text style={styles.headerSubtitle}>Business overview and insights</Text>
      </View>

      {/* Daily Reports */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📅 Daily Reports</Text>
        <View style={styles.dailyRow}>
          <TouchableOpacity
            style={[styles.dailyCard, { backgroundColor: '#2c3e50' }]}
            onPress={openTodayReport}
          >
            <Text style={styles.dailyCardTitle}>Today Report</Text>
            <Text style={styles.dailyCardSub}>View details and export PDF</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.dailyCard, { backgroundColor: '#16a085' }]}
            onPress={openRecentDays}
          >
            <Text style={styles.dailyCardTitle}>Recent Days</Text>
            <Text style={styles.dailyCardSub}>Last 7 days summary</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Sales & Collections */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📌 Sales & Collections</Text>
        <View style={styles.amountRow}>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Today Sales (Paid)</Text>
            <Text style={[styles.amountValue, { color: '#2c3e50' }]}>{formatCurrency(advanced.todaySales)}</Text>
          </View>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Returns Today (INFO ONLY)</Text>
            <Text style={[styles.amountValue, { color: '#95a5a6' }]}>{advanced.todayReturnsQty} packets</Text>
            <Text style={styles.helperText}>For tracking only - no financial impact</Text>
          </View>
        </View>
        <View style={styles.amountRow}>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>This Month Sales (Paid)</Text>
            <Text style={[styles.amountValue, { color: '#2c3e50' }]}>{formatCurrency(advanced.monthSales)}</Text>
          </View>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Returns This Month (INFO ONLY)</Text>
            <Text style={[styles.amountValue, { color: '#95a5a6' }]}>{advanced.monthReturnsQty} packets</Text>
            <Text style={styles.helperText}>For tracking only - no financial impact</Text>
          </View>
        </View>
      </View>

      {/* Profit & Loss Summary */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📈 Profit & Loss Summary</Text>
        <View style={styles.amountRow}>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Today Profit</Text>
            <Text
              style={[
                styles.amountValue,
                { color: advanced.todayProfit >= 0 ? '#27ae60' : '#e74c3c' },
              ]}
            >
              {formatCurrency(advanced.todayProfit)}
            </Text>
            <Text style={styles.helperText}>
              Cash In {formatCurrency(advanced.todaySales)} − Cash Out (Farmers) {formatCurrency(advanced.todayPurchases)}
            </Text>
          </View>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>This Month Profit</Text>
            <Text
              style={[
                styles.amountValue,
                { color: advanced.monthProfit >= 0 ? '#27ae60' : '#e74c3c' },
              ]}
            >
              {formatCurrency(advanced.monthProfit)}
            </Text>
            <Text style={styles.helperText}>
              Cash In {formatCurrency(advanced.monthSales)} − Cash Out (Farmers) {formatCurrency(advanced.monthPurchases)}
            </Text>
          </View>
        </View>
      </View>

      {/* Monthly Trend Analysis */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📆 Monthly Trend (Last 3 Months)</Text>
        <View style={styles.whiteCard}>
          {advanced.last3Months.length === 0 ? (
            <Text style={styles.mutedText}>No trend data available.</Text>
          ) : (
            advanced.last3Months.map(row => (
              <View
                key={row.label}
                style={[
                  styles.trendRow,
                  row.sales === 0 && row.purchases === 0 && styles.trendRowNoData,
                ]}
              >
                <Text
                  style={[
                    styles.trendMonth,
                    row.sales === 0 && row.purchases === 0 && styles.trendMonthNoData,
                  ]}
                >
                  {row.label}
                </Text>
                <View style={styles.trendCols}>
                  {row.sales === 0 && row.purchases === 0 ? (
                    <Text style={[styles.trendValue, styles.trendValueNoData]}>No data</Text>
                  ) : (
                    <>
                      <Text style={styles.trendValue}>S: {formatCurrency(row.sales, 0)}</Text>
                      <Text style={styles.trendValue}>P: {formatCurrency(row.purchases, 0)}</Text>
                      <Text
                        style={[
                          styles.trendValue,
                          { color: row.profit >= 0 ? '#27ae60' : '#e74c3c' },
                        ]}
                      >
                        Pr: {formatCurrency(row.profit, 0)}
                      </Text>
                    </>
                  )}
                </View>
              </View>
            ))
          )}
        </View>
      </View>

      {/* Product Performance Analysis */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🍄 Product Performance (This Month)</Text>
        <View style={styles.whiteCard}>
          <Text style={styles.subTitle}>Top Selling (by value)</Text>
          {topProductsDisplay.length === 0 ? (
            <Text style={styles.mutedText}>No sales this month.</Text>
          ) : (
            topProductsDisplay.map((p, idx) => (
              <View key={p.productId} style={styles.listRow}>
                <Text style={styles.listLeft}>{idx + 1}. {p.name}</Text>
                <Text style={styles.listRight}>{formatCurrency(p.value, 0)}</Text>
              </View>
            ))
          )}

          <View style={styles.divider} />
          <Text style={styles.subTitle}>Least Selling (by value)</Text>
          {topProductsDisplay.length === 0 ? (
            <Text style={styles.mutedText}>No sales this month.</Text>
          ) : leastProductsDisplay.length === 0 ? (
            <Text style={styles.mutedText}>Limited product data this month.</Text>
          ) : (
            leastProductsDisplay.map((p, idx) => (
              <View key={p.productId} style={styles.listRow}>
                <Text style={styles.listLeft}>{idx + 1}. {p.name}</Text>
                <Text style={styles.listRight}>{formatCurrency(p.value, 0)}</Text>
              </View>
            ))
          )}

          {showLimitedProductDataNote && (
            <Text style={[styles.mutedText, { marginTop: 8 }]}>Limited product data this month.</Text>
          )}
        </View>
      </View>

      {/* Shop Payment Behavior */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🏪 Shop Payment Behavior</Text>
        <View style={styles.whiteCard}>
          <Text style={styles.subTitle}>Fast Payments (avg days to full pay)</Text>
          {advanced.fastPayingShops.length === 0 ? (
            <Text style={styles.mutedText}>Not enough paid-delivery data yet.</Text>
          ) : (
            advanced.fastPayingShops.map(s => (
              <View key={s.shopId} style={styles.listRow}>
                <Text style={styles.listLeft}>{s.name}</Text>
                <Text style={styles.listRight}>{formatAvgDaysLabel(s.avgDays)} ({s.sampleCount})</Text>
              </View>
            ))
          )}

          <View style={styles.divider} />
          <Text style={styles.subTitle}>Delayed Payments (avg days to full pay)</Text>
          {advanced.delayedPayingShops.length === 0 ? (
            <Text style={styles.mutedText}>Not enough paid-delivery data yet.</Text>
          ) : (
            advanced.delayedPayingShops.map(s => (
              <View key={s.shopId} style={styles.listRow}>
                <Text style={styles.listLeft}>{s.name}</Text>
                <Text style={styles.listRight}>{formatAvgDaysLabel(s.avgDays)} ({s.sampleCount})</Text>
              </View>
            ))
          )}
        </View>
      </View>

      {/* Cash Flow Snapshot */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>💵 Cash Flow Snapshot</Text>
        <View style={styles.whiteCard}>
          <View style={styles.listRow}>
            <View style={styles.listLeftWrap}>
              <Text style={styles.listLeft}>Collected (This Month)</Text>
              <Text style={styles.listLeftSub}>Includes previous pending payments</Text>
            </View>
            <Text style={[styles.listRight, { color: '#27ae60' }]}>
              {formatCurrency(advanced.cashFlow.collectedThisMonth)}
            </Text>
          </View>
          <View style={styles.listRow}>
            <Text style={styles.listLeft}>Pending from Shops</Text>
            <Text style={[styles.listRight, { color: '#e74c3c' }]}>
              {formatCurrency(advanced.cashFlow.pendingFromShops)}
            </Text>
          </View>
          <View style={styles.listRow}>
            <Text style={styles.listLeft}>Pending to Farmers</Text>
            <Text style={[styles.listRight, { color: '#e67e22' }]}>
              {formatCurrency(advanced.cashFlow.pendingToFarmers)}
            </Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.listRow}>
            <Text style={[styles.listLeft, { fontWeight: '800' }]}>Expected Cash Position</Text>
            <Text
              style={[
                styles.listRight,
                {
                  fontWeight: '900',
                  color:
                    advanced.cashFlow.expectedCashPosition >= 0 ? '#27ae60' : '#e74c3c',
                },
              ]}
            >
              {formatCurrency(advanced.cashFlow.expectedCashPosition)}
            </Text>
          </View>
        </View>
      </View>

      {/* Business Insights */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🧠 Business Insights</Text>
        <View style={styles.whiteCard}>
          {advanced.insights.length === 0 ? (
            <Text style={styles.mutedText}>No insights yet. Add more data to unlock insights.</Text>
          ) : (
            advanced.insights.map((text, idx) => (
              <Text key={`${idx}-${text}`} style={styles.insightText}>
                • {text}
              </Text>
            ))
          )}
        </View>
      </View>

      {/* Delivery Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🚚 Delivery Statistics</Text>
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: '#3498db' }]}>
            <Text style={styles.statValue}>{stats.totalDeliveries}</Text>
            <Text style={styles.statLabel}>Total Deliveries</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#9b59b6' }]}>
            <Text style={styles.statValue}>{stats.todayDeliveries}</Text>
            <Text style={styles.statLabel}>Today</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#1abc9c' }]}>
            <Text style={styles.statValue}>{stats.weekDeliveries}</Text>
            <Text style={styles.statLabel}>This Week</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#16a085' }]}>
            <Text style={styles.statValue}>{stats.monthDeliveries}</Text>
            <Text style={styles.statLabel}>This Month</Text>
          </View>
        </View>
        <View style={styles.totalCard}>
          <Text style={styles.totalLabel}>Total Delivery Value</Text>
          <Text style={styles.totalValue}>{formatCurrency(stats.totalDeliveryAmount)}</Text>
        </View>
      </View>

      {/* Payment & Collection Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>💰 Collection Statistics</Text>
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: '#27ae60' }]}>
            <Text style={styles.statValue}>{stats.totalPayments}</Text>
            <Text style={styles.statLabel}>Total Payments</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#2ecc71' }]}>
            <Text style={styles.statValue}>{stats.todayPayments}</Text>
            <Text style={styles.statLabel}>Today</Text>
          </View>
        </View>
        <View style={styles.amountRow}>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Collected Today (includes previous pending payments)</Text>
            <Text style={[styles.amountValue, { color: '#27ae60' }]}>
              {formatCurrency(stats.todayCollection)}
            </Text>
          </View>
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Collected This Week (includes previous pending payments)</Text>
            <Text style={[styles.amountValue, { color: '#2ecc71' }]}>
              {formatCurrency(stats.weekCollection)}
            </Text>
          </View>
        </View>
        <View style={styles.totalCard}>
          <Text style={styles.totalLabel}>Collected This Month (includes previous pending payments)</Text>
          <Text style={[styles.totalValue, { color: '#27ae60' }]}>
            {formatCurrency(stats.monthCollection)}
          </Text>
        </View>
      </View>

      {/* Outstanding Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>⚠️ Outstanding Balance</Text>
        <View style={styles.outstandingCard}>
          <View style={styles.outstandingRow}>
            <Text style={styles.outstandingLabel}>Total Outstanding</Text>
            <Text style={[styles.outstandingValue, { color: '#e74c3c' }]}>
              {formatCurrency(stats.totalOutstanding)}
            </Text>
          </View>
          <View style={styles.outstandingRow}>
            <Text style={styles.outstandingLabel}>Shops with Pending</Text>
            <Text style={styles.outstandingValue}>{stats.shopsWithOutstanding}</Text>
          </View>
        </View>
      </View>

      {/* Supply Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>🌾 Farmer Supply Statistics</Text>
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: '#f39c12' }]}>
            <Text style={styles.statValue}>{stats.todaySupplies}</Text>
            <Text style={styles.statLabel}>Today Supplies</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#e67e22' }]}>
            <Text style={styles.statValue}>{stats.weekSupplies}</Text>
            <Text style={styles.statLabel}>This Week</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#d35400' }]}>
            <Text style={styles.statValue}>{stats.monthSupplies}</Text>
            <Text style={styles.statLabel}>This Month</Text>
          </View>
        </View>
        <View style={styles.totalCard}>
          <Text style={styles.totalLabel}>Total Supply Cost</Text>
          <Text style={[styles.totalValue, { color: '#e67e22' }]}>
            {formatCurrency(stats.totalSupplyAmount)}
          </Text>
        </View>
      </View>

      {/* Master Data Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>📋 Master Data Summary</Text>
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: '#34495e' }]}>
            <Text style={styles.statValue}>{stats.totalShops}</Text>
            <Text style={styles.statLabel}>Total Shops</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#2c3e50' }]}>
            <Text style={styles.statValue}>{stats.activeFarmers}</Text>
            <Text style={styles.statLabel}>Active Farmers</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#7f8c8d' }]}>
            <Text style={styles.statValue}>{stats.totalProducts}</Text>
            <Text style={styles.statLabel}>Products</Text>
          </View>
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          All values auto-calculated from recorded deliveries, payments, and purchases.
        </Text>
        <Text style={styles.footerText}>
          Last updated: {new Date().toLocaleString()}
        </Text>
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
    backgroundColor: '#8e44ad',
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
  section: {
    padding: 15,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 15,
  },
  dailyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dailyCard: {
    width: '48%',
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  dailyCardTitle: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 6,
  },
  dailyCardSub: {
    color: '#fff',
    fontSize: 12,
    opacity: 0.9,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  statCard: {
    width: '48%',
    padding: 20,
    borderRadius: 12,
    marginBottom: 10,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
  },
  statLabel: {
    fontSize: 12,
    color: '#fff',
    marginTop: 5,
    textAlign: 'center',
  },
  totalCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 12,
    marginTop: 10,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  totalLabel: {
    fontSize: 14,
    color: '#7f8c8d',
    marginBottom: 5,
  },
  totalValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  amountCard: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 12,
    marginHorizontal: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  amountLabel: {
    fontSize: 12,
    color: '#7f8c8d',
    marginBottom: 5,
  },
  amountValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  helperText: {
    fontSize: 11,
    color: '#95a5a6',
    marginTop: 6,
  },
  whiteCard: {
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  mutedText: {
    color: '#95a5a6',
    fontSize: 13,
  },
  trendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  trendRowNoData: {
    opacity: 0.55,
  },
  trendMonth: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2c3e50',
    width: '35%',
  },
  trendMonthNoData: {
    color: '#95a5a6',
  },
  trendCols: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    width: '65%',
  },
  trendValue: {
    fontSize: 12,
    color: '#2c3e50',
    fontWeight: '700',
  },
  trendValueNoData: {
    color: '#95a5a6',
    fontWeight: '800',
  },
  subTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2c3e50',
    marginBottom: 8,
  },
  divider: {
    height: 1,
    backgroundColor: '#ecf0f1',
    marginVertical: 12,
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  listLeft: {
    fontSize: 13,
    color: '#2c3e50',
    flex: 1,
    paddingRight: 10,
  },
  listLeftWrap: {
    flex: 1,
    paddingRight: 10,
  },
  listLeftSub: {
    fontSize: 11,
    color: '#95a5a6',
    marginTop: 2,
  },
  listRight: {
    fontSize: 13,
    color: '#2c3e50',
    fontWeight: '800',
  },
  insightText: {
    fontSize: 13,
    color: '#2c3e50',
    marginBottom: 8,
  },
  outstandingCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  outstandingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  outstandingLabel: {
    fontSize: 16,
    color: '#2c3e50',
  },
  outstandingValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  footer: {
    padding: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 12,
    color: '#95a5a6',
  },
});

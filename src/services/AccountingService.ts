import { Delivery, FarmerPayment, FarmerPurchase, FarmerSupply, Product, Payment, FarmerReturnAdjustment } from '../types';

const safeNumber = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const getBuyingPrice = (item: any) => safeNumber(item?.buyingPrice ?? item?.pricePerUnit ?? 0);
const getSellingPrice = (item: any) => safeNumber(item?.sellingPrice ?? item?.pricePerUnit ?? 0);

export type PurchaseSettlement = {
  suppliedTotal: number;
  returnedValue: number;
  netPayableTotal: number;
  alreadyPaid: number;
  outstanding: number;
};

export function indexFarmerPayments(payments: FarmerPayment[]): {
  byPurchaseId: Map<string, number>;
  bySupplyId: Map<string, number>;
  byFarmerId: Map<string, number>;
} {
  const byPurchaseId = new Map<string, number>();
  const bySupplyId = new Map<string, number>();
  const byFarmerId = new Map<string, number>();

  for (const p of payments || []) {
    const amount = safeNumber((p as any)?.amount);
    const purchaseId = String((p as any)?.purchaseId || '');
    const supplyId = String((p as any)?.supplyId || '');
    const farmerId = String((p as any)?.farmerId || '');

    if (purchaseId) byPurchaseId.set(purchaseId, (byPurchaseId.get(purchaseId) || 0) + amount);
    if (supplyId) bySupplyId.set(supplyId, (bySupplyId.get(supplyId) || 0) + amount);
    if (farmerId) byFarmerId.set(farmerId, (byFarmerId.get(farmerId) || 0) + amount);
  }

  return { byPurchaseId, bySupplyId, byFarmerId };
}

/**
 * Deterministic supplier settlement.
 *
 * RULE:
 * pending = totalPurchases - totalFarmerPayments
 * Shop returns (returnedQty) have ZERO financial impact on farmer payables.
 * Only manual FarmerReturnAdjustments can reduce what we owe farmers.
 */
export function computePurchaseSettlement(
  purchase: FarmerPurchase,
  paidAmountFromEvents: number,
  fallbackPaidAmount?: number
): PurchaseSettlement {
  const items = (purchase?.items || []) as any[];

  const suppliedTotal = items.reduce(
    (sum, it) => sum + safeNumber(it?.quantity) * getBuyingPrice(it),
    0
  );

  // RULE: returnedQty is QUANTITY ONLY - has ZERO financial value.
  // Shop returns do NOT reduce farmer payable.
  // Only manual FarmerReturnAdjustments can reduce what we owe farmers.
  // returnedValue is kept for display purposes only (INFO).
  const returnedValue = 0; // Not used in payable calculation

  // Payable = suppliedTotal (returns don't reduce this)
  const netPayableTotal = suppliedTotal;

  // Prefer event-sourced farmerPayments. If none exist, fall back to legacy cached paidAmount.
  const alreadyPaid = paidAmountFromEvents > 0 ? paidAmountFromEvents : safeNumber(fallbackPaidAmount);

  const outstanding = Math.max(0, netPayableTotal - alreadyPaid);

  return { suppliedTotal, returnedValue, netPayableTotal, alreadyPaid, outstanding };
}

export function computeLegacySupplySettlement(
  supply: FarmerSupply,
  paidAmountFromEvents: number,
  fallbackPaidAmount?: number
): { netPayableTotal: number; alreadyPaid: number; outstanding: number } {
  const netPayableTotal = Math.max(0, safeNumber((supply as any)?.totalPrice));
  const alreadyPaid = paidAmountFromEvents > 0 ? paidAmountFromEvents : safeNumber(fallbackPaidAmount);
  const outstanding = Math.max(0, netPayableTotal - alreadyPaid);
  return { netPayableTotal, alreadyPaid, outstanding };
}

export function computePendingToFarmers(params: {
  purchases: FarmerPurchase[];
  legacySupplies: FarmerSupply[];
  farmerPayments: FarmerPayment[];
  returnAdjustments?: FarmerReturnAdjustment[];
}): { pendingAmount: number; pendingCount: number } {
  const { byPurchaseId, bySupplyId } = indexFarmerPayments(params.farmerPayments);

  const creditsByFarmerId = new Map<string, number>();
  for (const adj of (params.returnAdjustments || []) as any[]) {
    const farmerId = String((adj as any)?.farmerId || '');
    if (!farmerId) continue;
    const amt = safeNumber((adj as any)?.adjustmentAmount);
    if (amt <= 0) continue;
    creditsByFarmerId.set(farmerId, (creditsByFarmerId.get(farmerId) || 0) + amt);
  }

  // Build outstanding rows so we can apply farmer-level credits deterministically.
  type OutstandingRow = {
    farmerId: string;
    outstanding: number;
    timeMs: number;
  };

  const purchaseRows: OutstandingRow[] = [];
  for (const p of params.purchases || []) {
    if (!p?.id) continue;
    const farmerId = String((p as any)?.farmerId || '');
    if (!farmerId) continue;
    const paid = byPurchaseId.get(String(p.id)) || 0;
    const settlement = computePurchaseSettlement(p, paid, (p as any)?.paidAmount);
    const timeMs =
      typeof (p as any)?.purchaseDate?.toDate === 'function' ? (p as any).purchaseDate.toDate().getTime() : 0;
    if (settlement.outstanding > 0.000001) {
      purchaseRows.push({ farmerId, outstanding: settlement.outstanding, timeMs });
    }
  }

  const supplyRows: OutstandingRow[] = [];
  for (const s of params.legacySupplies || []) {
    if (!s?.id) continue;
    const farmerId = String((s as any)?.farmerId || '');
    if (!farmerId) continue;
    const paid = bySupplyId.get(String(s.id)) || 0;
    const settlement = computeLegacySupplySettlement(s, paid, (s as any)?.paidAmount);
    const timeMs =
      typeof (s as any)?.supplyDate?.toDate === 'function' ? (s as any).supplyDate.toDate().getTime() : 0;
    if (settlement.outstanding > 0.000001) {
      supplyRows.push({ farmerId, outstanding: settlement.outstanding, timeMs });
    }
  }

  // Apply credits to most recent rows first (same approach as FarmerSuppliesScreen).
  const applyCredits = (rows: OutstandingRow[]) => {
    rows.sort((a, b) => b.timeMs - a.timeMs);
    for (const row of rows) {
      let remaining = creditsByFarmerId.get(row.farmerId) || 0;
      if (remaining <= 0) continue;
      const applied = Math.min(remaining, row.outstanding);
      row.outstanding = Math.max(0, row.outstanding - applied);
      remaining -= applied;
      creditsByFarmerId.set(row.farmerId, remaining);
    }
  };

  applyCredits(purchaseRows);
  applyCredits(supplyRows);

  const pendingAmount =
    purchaseRows.reduce((sum, r) => sum + safeNumber(r.outstanding), 0) +
    supplyRows.reduce((sum, r) => sum + safeNumber(r.outstanding), 0);
  const pendingCount =
    purchaseRows.filter(r => r.outstanding > 0.000001).length +
    supplyRows.filter(r => r.outstanding > 0.000001).length;

  return { pendingAmount, pendingCount };
}

export function computeStockByProductId(params: {
  purchases: FarmerPurchase[];
  legacySupplies: FarmerSupply[];
  deliveries: Delivery[];
  products?: Product[];
}): Array<{ productId: string; productName: string; unit: string; quantity: number }> {
  const productMeta = new Map<string, { name: string; unit: string }>();
  (params.products || []).forEach(p => {
    if (p.id) productMeta.set(p.id, { name: p.name, unit: p.unit });
  });

  const normalizeUnit = (u: any) => {
    const unit = String(u || '').toLowerCase();
    if (unit === 'kg' || unit === 'packet' || unit === 'box') return unit;
    return unit || 'unit';
  };

  const stockMap = new Map<string, { productId: string; productName: string; unit: string; quantity: number }>();

  for (const p of params.purchases || []) {
    for (const it of (p.items || []) as any[]) {
      const productId = String(it?.productId || '');
      if (!productId) continue;
      const meta = productMeta.get(productId);
      const existing = stockMap.get(productId) || {
        productId,
        productName: meta?.name || String(it?.productName || ''),
        unit: normalizeUnit(it?.unit || meta?.unit),
        quantity: 0,
      };
      existing.quantity += safeNumber(it?.quantity);
      stockMap.set(productId, existing);
    }
  }

  for (const s of params.legacySupplies || []) {
    const productId = String((s as any)?.productId || '');
    if (!productId) continue;
    const meta = productMeta.get(productId);
    const existing = stockMap.get(productId) || {
      productId,
      productName: meta?.name || String((s as any)?.productName || ''),
      unit: normalizeUnit((s as any)?.unit || meta?.unit),
      quantity: 0,
    };
    existing.quantity += safeNumber((s as any)?.quantity);
    stockMap.set(productId, existing);
  }

  for (const d of params.deliveries || []) {
    for (const item of (d.items || []) as any[]) {
      const productId = String(item?.productId || '');
      if (!productId) continue;
      const meta = productMeta.get(productId);
      const existing = stockMap.get(productId) || {
        productId,
        productName: meta?.name || String(item?.productName || ''),
        unit: normalizeUnit(item?.unit || meta?.unit),
        quantity: 0,
      };
      const delivered = safeNumber(item?.deliveredQty ?? item?.quantity);
      // CRITICAL: returns do NOT restore sellable stock.
      existing.quantity -= delivered;
      stockMap.set(productId, existing);
    }
  }

  return Array.from(stockMap.values()).filter(r => r.quantity > 0.0001);
}

// Shop payment indexing
export function indexShopPayments(payments: Payment[]): {
  byDeliveryId: Map<string, number>;
  byShopId: Map<string, number>;
} {
  const byDeliveryId = new Map<string, number>();
  const byShopId = new Map<string, number>();

  for (const p of payments || []) {
    const amount = safeNumber((p as any)?.amount);
    const deliveryId = String((p as any)?.deliveryId || '');
    const shopId = String((p as any)?.shopId || '');

    if (deliveryId) byDeliveryId.set(deliveryId, (byDeliveryId.get(deliveryId) || 0) + amount);
    if (shopId) byShopId.set(shopId, (byShopId.get(shopId) || 0) + amount);
  }

  return { byDeliveryId, byShopId };
}

// Shop settlement for a single delivery
export type DeliverySettlement = {
  totalAmount: number;
  returnedValue: number;
  netPayableTotal: number;
  alreadyPaid: number;
  outstanding: number;
};

export function computeDeliverySettlement(
  delivery: Delivery,
  paidAmountFromEvents: number,
  fallbackPaidAmount?: number
): DeliverySettlement {
  const items = (delivery?.items || []) as any[];

  // Calculate total delivered value at selling price
  const totalAmount = items.reduce(
    (sum, it) => {
      const delivered = safeNumber(it?.deliveredQty ?? it?.quantity);
      const sellingPrice = getSellingPrice(it);
      return sum + delivered * sellingPrice;
    },
    0
  );

  // Calculate returned value at selling price
  const returnedValue = items.reduce(
    (sum, it) => {
      const returned = safeNumber(it?.returnedQty);
      const sellingPrice = getSellingPrice(it);
      return sum + returned * sellingPrice;
    },
    0
  );

  const netPayableTotal = Math.max(0, totalAmount - returnedValue);

  // Prefer event-sourced payments. If none exist, fall back to legacy cached paidAmount.
  const alreadyPaid = paidAmountFromEvents > 0 ? paidAmountFromEvents : safeNumber(fallbackPaidAmount);

  const outstanding = Math.max(0, netPayableTotal - alreadyPaid);

  return { totalAmount, returnedValue, netPayableTotal, alreadyPaid, outstanding };
}

// Compute pending amounts to shops
export function computePendingToShops(params: {
  deliveries: Delivery[];
  shopPayments: Payment[];
}): { pendingAmount: number; pendingCount: number } {
  const { byDeliveryId } = indexShopPayments(params.shopPayments);

  let pendingAmount = 0;
  let pendingCount = 0;

  for (const d of params.deliveries || []) {
    if (!d?.id) continue;
    const paid = byDeliveryId.get(String(d.id)) || 0;
    const settlement = computeDeliverySettlement(d, paid, (d as any)?.paidAmount);
    if (settlement.outstanding > 0.000001) {
      pendingAmount += settlement.outstanding;
      pendingCount += 1;
    }
  }

  return { pendingAmount, pendingCount };
}

// Compute pending by shop ID for dashboard insights
export function computePendingByShop(params: {
  deliveries: Delivery[];
  shopPayments: Payment[];
}): Array<{ 
  shopId: string; 
  shopName: string; 
  pendingAmount: number; 
  oldestDeliveryTime: number;
  pendingDeliveries: Delivery[];
}> {
  const { byDeliveryId } = indexShopPayments(params.shopPayments);

  const shopMap = new Map<string, { 
    shopId: string; 
    shopName: string; 
    pendingAmount: number; 
    oldestDeliveryTime: number;
    pendingDeliveries: Delivery[];
  }>();

  const getTimeMs = (value: any): number => {
    if (!value) return 0;
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (typeof value?.seconds === 'number') return value.seconds * 1000;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
  };

  for (const d of params.deliveries || []) {
    if (!d?.id || !d?.shopId) continue;
    const paid = byDeliveryId.get(String(d.id)) || 0;
    const settlement = computeDeliverySettlement(d, paid, (d as any)?.paidAmount);
    
    if (settlement.outstanding <= 0.000001) continue;

    const shopId = String(d.shopId);
    const existing = shopMap.get(shopId) || {
      shopId,
      shopName: String(d.shopName || ''),
      pendingAmount: 0,
      oldestDeliveryTime: Number.MAX_SAFE_INTEGER,
      pendingDeliveries: [],
    };

    existing.pendingAmount += settlement.outstanding;
    existing.oldestDeliveryTime = Math.min(existing.oldestDeliveryTime, getTimeMs(d.deliveryDate));
    existing.pendingDeliveries.push(d);
    shopMap.set(shopId, existing);
  }

  return Array.from(shopMap.values());
}

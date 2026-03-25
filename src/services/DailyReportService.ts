import DeliveryService from './DeliveryService';
import PaymentService from './PaymentService';
import FarmerPurchaseService from './FarmerPurchaseService';
import FarmerSupplyService from './FarmerSupplyService';
import FarmerPaymentService from './FarmerPaymentService';
import ShopService from './ShopService';
import FarmerService from './FarmerService';
import {
  Delivery,
  Farmer,
  FarmerPayment,
  FarmerPurchase,
  FarmerSupply,
  Payment,
  Shop,
} from '../types';
import { addToBreakdown, formatBreakdown, type QuantityBreakdown } from '../utils/quantity';

export type DailyReportGroupRow = {
  id: string;
  name: string;
  count: number;
  amount: number;
};

export type DailyReportSupplyGroupRow = {
  id: string;
  name: string;
  count: number;
  qtyByUnit: QuantityBreakdown;
  amount: number;
};

export type DailyReportData = {
  date: Date;
  deliveries: Delivery[];
  payments: Payment[];
  purchases: FarmerPurchase[];
  farmerPayments: FarmerPayment[];
  shopsById: Record<string, Shop>;
  farmersById: Record<string, Farmer>;

  deliveryTotal: number;
  paymentTotal: number;
  supplyTotal: number;
  farmerPaymentTotal: number;

  // Packet counts
  packetsSold: number;
  packetsReturned: number;
  netPacketsSold: number;
  returnValue: number;

  deliveriesByShop: DailyReportGroupRow[];
  paymentsByShop: DailyReportGroupRow[];
  suppliesByFarmer: DailyReportSupplyGroupRow[];
  farmerPaymentsByFarmer: DailyReportGroupRow[];
};

export function startOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(date: Date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function formatReportDateTitle(date: Date): string {
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatMoney(amount: number) {
  return `Rs ${Number(amount || 0).toFixed(2)}`;
}

export async function loadDailyReport(userId: string, date: Date): Promise<DailyReportData> {
  const start = startOfDay(date);
  const end = endOfDay(date);

  const [dels, pays, prs, legacySupplies, fPays, shops, farmers] = await Promise.all([
    DeliveryService.getByDateRange(userId, start, end),
    PaymentService.getByDateRange(userId, start, end),
    FarmerPurchaseService.getByDateRange(userId, start, end),
    FarmerSupplyService.getByDateRange(userId, start, end),
    FarmerPaymentService.getByDateRange(userId, start, end),
    ShopService.getAll(userId),
    FarmerService.getAll(userId),
  ]);

  const shopMap: Record<string, Shop> = {};
  for (const s of shops as Shop[]) {
    if (s.id) shopMap[s.id] = s;
  }

  const farmerMap: Record<string, Farmer> = {};
  for (const f of farmers as any[]) {
    if (f.id) farmerMap[f.id] = f as Farmer;
  }

  const legacyAsPurchases: FarmerPurchase[] = (legacySupplies as FarmerSupply[]).map((s, idx) => ({
    id: s.id ? `legacy-${s.id}` : `legacy-${idx}`,
    farmerId: s.farmerId,
    farmerName: s.farmerName,
    purchaseDate: (s as any).supplyDate,
    items: [
      {
        productId: s.productId,
        productName: s.productName,
        quantity: s.quantity,
        unit: s.unit,
        buyingPrice: (s as any).pricePerUnit,
        totalPrice: (s as any).totalPrice,
      },
    ],
    totalAmount: (s as any).totalPrice,
    paymentStatus: ((s as any).paymentStatus as any) || 'pending',
    paidAmount: (s as any).paidAmount || 0,
    notes: (s as any).notes,
    createdAt: (s as any).createdAt,
  }));

  const purchases: FarmerPurchase[] = ([...(prs as FarmerPurchase[]), ...legacyAsPurchases] as FarmerPurchase[])
    .filter(p => p);

  const deliveries: Delivery[] = (dels as Delivery[]) || [];
  const payments: Payment[] = (pays as Payment[]) || [];
  const farmerPayments: FarmerPayment[] = (fPays as FarmerPayment[]) || [];

  // Build delivery map for return lookups
  const deliveriesById = new Map<string, Delivery>(
    deliveries.filter(d => d.id).map(d => [d.id!, d])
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
  // Fully returned deliveries contribute Rs 0.00
  let deliveryTotal = 0;
  let packetsSold = 0;      // NET sold quantity (delivered - returned)
  let packetsReturned = 0;  // Total returned quantity
  let returnValue = 0;      // INFO ONLY - return value for display

  for (const d of deliveries) {
    for (const item of d.items || []) {
      const deliveredQty = getItemDeliveredQty(item);
      const returnedQty = getItemReturnedQty(item);
      const netSoldQty = Math.max(0, deliveredQty - returnedQty);
      const sellingPrice = getItemSellingPrice(item);

      // Net sold quantity contributes to delivery value
      deliveryTotal += netSoldQty * sellingPrice;
      packetsSold += netSoldQty;  // NET sold packets
      packetsReturned += returnedQty;
      returnValue += returnedQty * sellingPrice;  // INFO ONLY
    }
  }

  // PAYMENT VALUE CALCULATION (PAYABLE AMOUNT AFTER RETURNS)
  // Payment value = Σ[payable amount after returns]
  // If netSoldQty = 0, payment value = 0 (regardless of payment.amount)
  let paymentTotal = 0;

  for (const p of payments) {
    if (!p.deliveryId) {
      // No linked delivery - use payment amount as-is
      paymentTotal += Number(p.amount || 0) || 0;
      continue;
    }

    const delivery = deliveriesById.get(p.deliveryId);
    if (!delivery) {
      // Delivery not found - use payment amount as-is
      paymentTotal += Number(p.amount || 0) || 0;
      continue;
    }

    // Calculate payable value for this delivery (after returns)
    let deliveryPayableValue = 0;
    for (const item of delivery.items || []) {
      const deliveredQty = getItemDeliveredQty(item);
      const returnedQty = getItemReturnedQty(item);
      const netSoldQty = Math.max(0, deliveredQty - returnedQty);
      const sellingPrice = getItemSellingPrice(item);
      deliveryPayableValue += netSoldQty * sellingPrice;
    }

    // Payment value is capped at payable value (can't exceed what's actually owed)
    const paymentAmount = Number(p.amount || 0) || 0;
    paymentTotal += Math.min(paymentAmount, deliveryPayableValue);
  }

  const netPacketsSold = packetsSold; // packetsSold is already NET

  const supplyTotal = purchases.reduce((sum, p) => sum + (p.totalAmount || 0), 0);
  const farmerPaymentTotal = farmerPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

  const deliveriesByShopMap = new Map<string, DailyReportGroupRow>();
  for (const d of deliveries) {
    const id = d.shopId || 'unknown';
    const name = id !== 'unknown' ? shopMap[id]?.name || 'Unknown Shop' : 'Unknown Shop';
    const curr = deliveriesByShopMap.get(id) || { id, name, count: 0, amount: 0 };
    curr.count += 1;
    // Calculate net sold value for this delivery
    let netValue = 0;
    for (const item of d.items || []) {
      const deliveredQty = getItemDeliveredQty(item);
      const returnedQty = getItemReturnedQty(item);
      const netSoldQty = Math.max(0, deliveredQty - returnedQty);
      const sellingPrice = getItemSellingPrice(item);
      netValue += netSoldQty * sellingPrice;
    }
    curr.amount += netValue;
    deliveriesByShopMap.set(id, curr);
  }

  const paymentsByShopMap = new Map<string, DailyReportGroupRow>();
  for (const p of payments) {
    const id = p.shopId || 'unknown';
    const name = id !== 'unknown' ? shopMap[id]?.name || 'Unknown Shop' : 'Unknown Shop';
    const curr = paymentsByShopMap.get(id) || { id, name, count: 0, amount: 0 };
    curr.count += 1;
    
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
    curr.amount += payableAmount;
    paymentsByShopMap.set(id, curr);
  }

  const suppliesByFarmerMap = new Map<string, DailyReportSupplyGroupRow>();
  for (const pr of purchases) {
    const id = pr.farmerId || 'unknown';
    const name = id !== 'unknown' ? farmerMap[id]?.name || 'Unknown Farmer' : 'Unknown Farmer';
    const curr = suppliesByFarmerMap.get(id) || {
      id,
      name,
      count: 0,
      qtyByUnit: {},
      amount: 0,
    };
    curr.count += 1;
    for (const i of pr.items || []) {
      addToBreakdown(curr.qtyByUnit, (i as any).quantity || 0, (i as any).unit);
    }
    curr.amount += pr.totalAmount || 0;
    suppliesByFarmerMap.set(id, curr);
  }

  const farmerPaymentsByFarmerMap = new Map<string, DailyReportGroupRow>();
  for (const p of farmerPayments) {
    const id = p.farmerId || 'unknown';
    const name = id !== 'unknown' ? farmerMap[id]?.name || 'Unknown Farmer' : 'Unknown Farmer';
    const curr = farmerPaymentsByFarmerMap.get(id) || { id, name, count: 0, amount: 0 };
    curr.count += 1;
    curr.amount += p.amount || 0;
    farmerPaymentsByFarmerMap.set(id, curr);
  }

  const byName = <T extends { name: string }>(arr: T[]) =>
    [...arr].sort((a, b) => a.name.localeCompare(b.name));

  return {
    date: new Date(date),
    deliveries,
    payments,
    purchases,
    farmerPayments,
    shopsById: shopMap,
    farmersById: farmerMap,

    deliveryTotal,
    paymentTotal,
    supplyTotal,
    farmerPaymentTotal,

    // Packet counts
    packetsSold,
    packetsReturned,
    netPacketsSold,
    returnValue,

    deliveriesByShop: byName(Array.from(deliveriesByShopMap.values())),
    paymentsByShop: byName(Array.from(paymentsByShopMap.values())),
    suppliesByFarmer: byName(Array.from(suppliesByFarmerMap.values())),
    farmerPaymentsByFarmer: byName(Array.from(farmerPaymentsByFarmerMap.values())),
  };
}

export function buildDailyReportHtml(report: DailyReportData): string {
  const {
    date,
    deliveries,
    payments,
    purchases,
    farmerPayments,
    deliveryTotal,
    paymentTotal,
    supplyTotal,
    farmerPaymentTotal,
    packetsSold,
    packetsReturned,
    netPacketsSold,
    returnValue,
    deliveriesByShop,
    paymentsByShop,
    suppliesByFarmer,
    farmerPaymentsByFarmer,
  } = report;

  const rows = (items: Array<{ name: string; count: number; amount: number }>) =>
    items
      .map(
        i => `
          <tr>
            <td>${i.name}</td>
            <td style="text-align:right;">${i.count}</td>
            <td style="text-align:right;">${formatMoney(i.amount)}</td>
          </tr>`
      )
      .join('');

  const supplyRows = suppliesByFarmer
    .map(
      i => `
        <tr>
          <td>${i.name}</td>
          <td style="text-align:right;">${i.count}</td>
          <td style="text-align:right;">${formatBreakdown(i.qtyByUnit)}</td>
          <td style="text-align:right;">${formatMoney(i.amount)}</td>
        </tr>`
    )
    .join('');

  const baseStyle = `
    body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; padding: 16px; color: #2c3e50; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    h2 { font-size: 16px; margin: 18px 0 8px; }
    .muted { color: #7f8c8d; font-size: 12px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .card { border: 1px solid #ecf0f1; border-radius: 10px; padding: 10px; }
    .value { font-size: 18px; font-weight: 800; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #ecf0f1; padding: 8px 6px; font-size: 12px; }
    th { text-align: left; background: #f8f9fa; }
  `;

  return `
    <html>
      <head>
        <meta charset="utf-8" />
        <style>${baseStyle}</style>
      </head>
      <body>
        <h1>Daily Report</h1>
        <div class="muted">Date: ${formatReportDateTitle(date)}</div>

        <div class="grid" style="margin-top: 12px;">
          <div class="card">
            <div class="muted">Deliveries</div>
            <div class="value">${deliveries.length}</div>
            <div class="muted">${formatMoney(deliveryTotal)}</div>
          </div>
          <div class="card">
            <div class="muted">Shop Payments</div>
            <div class="value">${payments.length}</div>
            <div class="muted">${formatMoney(paymentTotal)}</div>
          </div>
          <div class="card">
            <div class="muted">Farmer Supplies</div>
            <div class="value">${purchases.length}</div>
            <div class="muted">${formatMoney(supplyTotal)}</div>
          </div>
          <div class="card">
            <div class="muted">Farmer Payments</div>
            <div class="value">${farmerPayments.length}</div>
            <div class="muted">${formatMoney(farmerPaymentTotal)}</div>
          </div>
        </div>

        <h2>📦 Packet Summary</h2>
        <div class="grid">
          <div class="card">
            <div class="muted">Packets Sold</div>
            <div class="value">${packetsSold}</div>
          </div>
          <div class="card">
            <div class="muted">Packets Returned</div>
            <div class="value" style="color: #e74c3c;">${packetsReturned}</div>
            <div class="muted">${formatMoney(returnValue)}</div>
          </div>
          <div class="card">
            <div class="muted">Net Packets Sold</div>
            <div class="value" style="color: #27ae60;">${netPacketsSold}</div>
          </div>
        </div>

        <h2>Deliveries by Shop</h2>
        <table>
          <thead>
            <tr>
              <th>Shop</th>
              <th style="text-align:right;">Count</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows(deliveriesByShop)}
          </tbody>
        </table>

        <h2>Payments by Shop</h2>
        <table>
          <thead>
            <tr>
              <th>Shop</th>
              <th style="text-align:right;">Count</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows(paymentsByShop)}
          </tbody>
        </table>

        <h2>Supplies by Farmer</h2>
        <table>
          <thead>
            <tr>
              <th>Farmer</th>
              <th style="text-align:right;">Count</th>
              <th style="text-align:right;">Qty</th>
              <th style="text-align:right;">Cost</th>
            </tr>
          </thead>
          <tbody>
            ${supplyRows}
          </tbody>
        </table>

        <h2>Farmer Payments by Farmer</h2>
        <table>
          <thead>
            <tr>
              <th>Farmer</th>
              <th style="text-align:right;">Count</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows(farmerPaymentsByFarmer)}
          </tbody>
        </table>

        <div class="muted" style="margin-top: 18px;">
          Generated: ${new Date().toLocaleString()}
        </div>
      </body>
    </html>
  `;
}

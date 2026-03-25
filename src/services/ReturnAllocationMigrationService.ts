import { Timestamp, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import DeliveryService from './DeliveryService';
import FarmerPurchaseService from './FarmerPurchaseService';
import { UserSettingsService } from './UserSettingsService';
import { Delivery, FarmerPurchase } from '../types';
import { userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';

type PurchaseDocShape = {
  id: string;
  farmerId: string;
  farmerName: string;
  purchaseDate?: any;
  items: any[];
};

export class ReturnAllocationMigrationService {
  private static getTimeMs(value: any): number {
    if (!value) return 0;
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (typeof value?.seconds === 'number') return value.seconds * 1000;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
  }

  private static chunk<T>(arr: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  static async ensureMigrated(userId: string): Promise<void> {
    const userDocData = await UserSettingsService.getUserDoc(userId);
    const done = !!userDocData?.migrations?.returnAllocationV1?.done;

    // If previously marked as done, still defensively verify that no deliveries with
    // recorded returns are missing allocation history. This keeps the system correct
    // if older data was imported/created after the initial migration.
    if (done) {
      const deliveriesRaw = await DeliveryService.getAll(userId, { source: 'server' });
      const needsRepair = (deliveriesRaw as Delivery[]).some(d =>
        (d.items || []).some((it: any) => {
          const returned = Number(it?.returnedQty || 0) || 0;
          const sources = Array.isArray(it?.sources) ? it.sources : [];
          return returned > 0.0000001 && sources.length === 0;
        })
      );
      if (!needsRepair) return;
    }

    // Server reads to avoid stale local cache.
    const [purchasesRaw, deliveriesRaw] = await Promise.all([
      FarmerPurchaseService.getAll(userId, { source: 'server' }),
      DeliveryService.getAll(userId, { source: 'server' }),
    ]);

    const purchasesAsc = [...(purchasesRaw as FarmerPurchase[])]
      .filter(p => !!p.id)
      .sort((a: any, b: any) => {
        const diff = this.getTimeMs(a.purchaseDate) - this.getTimeMs(b.purchaseDate);
        if (diff !== 0) return diff;
        return String((a as any)?.id || '').localeCompare(String((b as any)?.id || ''));
      })
      .map(p => ({
        id: String((p as any).id),
        farmerId: String((p as any).farmerId || ''),
        farmerName: String((p as any).farmerName || ''),
        purchaseDate: (p as any).purchaseDate,
        items: Array.isArray((p as any).items) ? [...(p as any).items] : [],
      })) as PurchaseDocShape[];

    const deliveriesAsc = [...(deliveriesRaw as Delivery[])]
      .filter(d => !!d.id)
      .sort((a: any, b: any) => this.getTimeMs((a as any).deliveryDate) - this.getTimeMs((b as any).deliveryDate));

    // Build FIFO lots from PURCHASE QUANTITIES ONLY (delivered/returned will be recomputed from deliveries).
    // This makes the migration idempotent and avoids double-counting deliveredQty/returnedQty.
    const lotsByProductId = new Map<
      string,
      Array<{ purchaseId: string; purchaseItemIndex: number; farmerId: string; farmerName: string; buyingPrice: number; remaining: number }>
    >();

    for (const p of purchasesAsc) {
      const items = Array.isArray(p.items) ? p.items : [];
      items.forEach((it: any, idx: number) => {
        const productId = String(it?.productId || '');
        if (!productId) return;
        const qty = Number(it?.quantity) || 0;
        const remaining = Math.max(0, qty);
        if (remaining <= 0) return;
        const buyingPrice = Number(it?.buyingPrice ?? it?.pricePerUnit ?? 0) || 0;
        const row = lotsByProductId.get(productId) || [];
        row.push({
          purchaseId: p.id,
          purchaseItemIndex: idx,
          farmerId: p.farmerId,
          farmerName: p.farmerName,
          buyingPrice,
          remaining,
        });
        lotsByProductId.set(productId, row);
      });
    }

    const warnings: Array<{ deliveryId: string; productId: string; productName: string; unallocatedQty: number }> = [];
    const updatedDeliveryItemsByDeliveryId = new Map<string, any[]>();

    const consumeFromLot = (productId: string, purchaseId: string, purchaseItemIndex: number, qty: number) => {
      const lots = lotsByProductId.get(productId) || [];
      for (const lot of lots) {
        if (lot.purchaseId === purchaseId && lot.purchaseItemIndex === purchaseItemIndex) {
          lot.remaining = Math.max(0, Number(lot.remaining || 0) - qty);
          return;
        }
      }
    };

    // First pass: walk deliveries chronologically.
    // - If sources exist, consume them from lots so later allocations remain consistent.
    // - If sources are missing, allocate FIFO sources from lots and (if present) distribute returnedQty FIFO across sources.
    for (const d of deliveriesAsc) {
      const did = String((d as any).id);
      const items = Array.isArray((d as any).items) ? ((d as any).items as any[]) : [];
      let changed = false;

      const nextItems: any[] = [];
      for (const it of items) {
        const productId = String(it?.productId || '');
        const delivered = Number(it?.deliveredQty ?? it?.quantity) || 0;
        const returned = Number(it?.returnedQty || 0) || 0;
        const existingSources = Array.isArray(it?.sources) ? it.sources : [];

        if (!productId || delivered <= 0) {
          nextItems.push({ ...it, sources: existingSources });
          continue;
        }

        if (existingSources.length > 0) {
          // Consume existing allocations from lots.
          for (const s of existingSources) {
            const sid = String(s?.purchaseId || '');
            const sidx = Number(s?.purchaseItemIndex);
            const sqty = Number(s?.qty || 0) || 0;
            if (!sid || !Number.isFinite(sidx) || sqty <= 0) continue;
            consumeFromLot(productId, sid, sidx, sqty);
          }
          nextItems.push({ ...it, quantity: delivered, deliveredQty: delivered, sources: existingSources });
          continue;
        }

        // No sources: allocate.
        let remainingNeed = delivered;
        const lots = lotsByProductId.get(productId) || [];
        const sources: any[] = [];

        while (remainingNeed > 0.0000001) {
          // Skip depleted lots
          while (lots[0] && (Number(lots[0].remaining || 0) || 0) <= 0.0000001) lots.shift();
          const lot = lots[0];
          if (!lot) {
            warnings.push({
              deliveryId: did,
              productId,
              productName: String(it?.productName || productId),
              unallocatedQty: remainingNeed,
            });
            break;
          }

          const take = Math.min(Number(lot.remaining || 0) || 0, remainingNeed);
          if (take <= 0.0000001) break;

          sources.push({
            purchaseId: lot.purchaseId,
            purchaseItemIndex: lot.purchaseItemIndex,
            farmerId: lot.farmerId,
            farmerName: lot.farmerName,
            qty: take,
            buyingPrice: lot.buyingPrice,
            returnedQty: 0,
          });

          lot.remaining = Math.max(0, Number(lot.remaining || 0) - take);
          remainingNeed -= take;
        }

        // Allocate returns across newly-created sources FIFO.
        let remainingReturn = Math.min(returned, delivered);
        for (const s of sources) {
          if (remainingReturn <= 0.0000001) break;
          const capacity = Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0));
          if (capacity <= 0.0000001) continue;
          const take = Math.min(capacity, remainingReturn);
          s.returnedQty = (Number(s.returnedQty || 0) || 0) + take;
          remainingReturn -= take;
        }

        if (remainingReturn > 0.0000001) {
          warnings.push({
            deliveryId: did,
            productId,
            productName: String(it?.productName || productId),
            unallocatedQty: remainingReturn,
          });
        }

        changed = true;
        nextItems.push({
          ...it,
          quantity: delivered,
          deliveredQty: delivered,
          returnedQty: returned,
          payableQty: Math.max(0, delivered - returned),
          sources,
        });
      }

      if (changed) updatedDeliveryItemsByDeliveryId.set(did, nextItems);
    }

    // Second pass: recompute purchase deliveredQty/returnedQty from ALL deliveries' sources (existing + newly added).
    const recomputedPurchaseItemsById = new Map<string, any[]>();
    for (const p of purchasesAsc) {
      const items = Array.isArray(p.items) ? p.items : [];
      recomputedPurchaseItemsById.set(
        p.id,
        items.map((it: any) => ({
          ...it,
          deliveredQty: 0,
          returnedQty: 0,
        }))
      );
    }

    const getDeliveryItemsForRecompute = (deliveryId: string, originalItems: any[]) => {
      const patched = updatedDeliveryItemsByDeliveryId.get(deliveryId);
      return patched ? patched : originalItems;
    };

    for (const d of deliveriesAsc) {
      const did = String((d as any).id);
      const originalItems = Array.isArray((d as any).items) ? ((d as any).items as any[]) : [];
      const items = getDeliveryItemsForRecompute(did, originalItems);

      for (const it of items) {
        const sources = Array.isArray(it?.sources) ? it.sources : [];
        for (const s of sources) {
          const purchaseId = String(s?.purchaseId || '');
          const idx = Number(s?.purchaseItemIndex);
          const qty = Number(s?.qty || 0) || 0;
          const ret = Number(s?.returnedQty || 0) || 0;
          if (!purchaseId || !Number.isFinite(idx) || qty <= 0) continue;
          const purchaseItems = recomputedPurchaseItemsById.get(purchaseId);
          if (!purchaseItems || !purchaseItems[idx]) continue;

          purchaseItems[idx] = {
            ...purchaseItems[idx],
            deliveredQty: (Number(purchaseItems[idx]?.deliveredQty || 0) || 0) + qty,
            returnedQty: (Number(purchaseItems[idx]?.returnedQty || 0) || 0) + Math.max(0, ret),
          };
          recomputedPurchaseItemsById.set(purchaseId, purchaseItems);
        }
      }
    }

    const purchaseUpdates = Array.from(recomputedPurchaseItemsById.entries());

    // Write updates in batches (500 ops max).
    const deliveryUpdates = Array.from(updatedDeliveryItemsByDeliveryId.entries());

    for (const chunk of this.chunk(deliveryUpdates, 400)) {
      const batch = writeBatch(db);
      for (const [deliveryId, items] of chunk) {
        batch.update(userDoc(userId, 'deliveries', deliveryId), sanitizeForFirestore({ items, updatedAt: Timestamp.now() }) as any);
      }
      await batch.commit();
    }

    for (const chunk of this.chunk(purchaseUpdates, 400)) {
      const batch = writeBatch(db);
      for (const [purchaseId, items] of chunk) {
        batch.update(userDoc(userId, 'farmerPurchases', purchaseId), sanitizeForFirestore({ items, updatedAt: Timestamp.now() }) as any);
      }
      await batch.commit();
    }

    await UserSettingsService.updateUser(userId, {
      migrations: {
        returnAllocationV1: {
          done: true,
          at: Timestamp.now(),
          warningsCount: warnings.length,
        },
      },
    });
  }
}

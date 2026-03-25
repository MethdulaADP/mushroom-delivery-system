import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  query,
  where,
  orderBy,
  Timestamp,
  writeBatch,
  runTransaction,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { db } from '../config/firebase';
import { Delivery, DeliveryItem, FarmerPurchase } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import InvoiceService from './InvoiceService';
import { refreshBus } from './RefreshBus';
import FarmerPurchaseService from './FarmerPurchaseService';

class DeliveryService {
  private collectionName = 'deliveries';

  private getTimeMs(value: any): number {
    if (!value) return 0;
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (typeof value?.seconds === 'number') return value.seconds * 1000;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
  }

  private normalizeDeliveryItemsForSale(items: any[]): any[] {
    return (items || []).map(it => {
      const delivered = Number(it?.deliveredQty ?? it?.quantity) || 0;
      const sellingPrice = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;
      const totalPrice = delivered * sellingPrice;
      return {
        ...it,
        quantity: delivered,
        deliveredQty: delivered,
        returnedQty: 0,
        payableQty: delivered,
        sellingPrice,
        pricePerUnit: sellingPrice,
        lineTotal: totalPrice,
        totalPrice,
      };
    });
  }

  private allocateSourcesFromPurchases(
    purchasesAsc: Array<{ id: string; farmerId: string; farmerName: string; purchaseDate?: any; items: any[] }>,
    deliveryItems: any[]
  ): { deliveryItems: any[]; updatedPurchasesById: Map<string, any[]> } {
    // Build FIFO lots per product from purchase items.
    const lotsByProductId = new Map<
      string,
      Array<{
        purchaseId: string;
        farmerId: string;
        farmerName: string;
        itemIndex: number;
        buyingPrice: number;
        remaining: number;
      }>
    >();

    for (const p of purchasesAsc) {
      const items = Array.isArray(p.items) ? p.items : [];
      items.forEach((it: any, idx: number) => {
        const productId = String(it?.productId || '');
        if (!productId) return;
        const qty = Number(it?.quantity) || 0;
        const deliveredQty = Number(it?.deliveredQty || 0) || 0;
        const remaining = Math.max(0, qty - deliveredQty);
        if (remaining <= 0) return;
        const buyingPrice = Number(it?.buyingPrice ?? it?.pricePerUnit ?? 0) || 0;
        const row = lotsByProductId.get(productId) || [];
        row.push({
          purchaseId: p.id,
          farmerId: String(p.farmerId || ''),
          farmerName: String(p.farmerName || ''),
          itemIndex: idx,
          buyingPrice,
          remaining,
        });
        lotsByProductId.set(productId, row);
      });
    }

    const updatedPurchasesById = new Map<string, any[]>();

    const nextDeliveryItems = deliveryItems.map((it: any) => {
      const productId = String(it?.productId || '');
      const required = Number(it?.deliveredQty ?? it?.quantity) || 0;
      if (!productId || required <= 0) return { ...it, sources: [] };

      let remainingNeed = required;
      const lots = lotsByProductId.get(productId) || [];
      const sources: any[] = [];

      while (remainingNeed > 0.0000001) {
        const lot = lots[0];
        if (!lot) {
          throw new Error(`Insufficient stock to allocate ${required} for product ${it?.productName || productId}`);
        }
        const take = Math.min(lot.remaining, remainingNeed);
        sources.push({
          purchaseId: lot.purchaseId,
          purchaseItemIndex: lot.itemIndex,
          farmerId: lot.farmerId,
          farmerName: lot.farmerName,
          qty: take,
          buyingPrice: lot.buyingPrice,
          returnedQty: 0,
        });

        // Update purchase item deliveredQty.
        const currentItems = updatedPurchasesById.get(lot.purchaseId);
        if (!currentItems) {
          const purchase = purchasesAsc.find(pp => pp.id === lot.purchaseId);
          updatedPurchasesById.set(lot.purchaseId, Array.isArray(purchase?.items) ? [...purchase!.items] : []);
        }
        const itemsForPurchase = updatedPurchasesById.get(lot.purchaseId)!;
        const existingDelivered = Number(itemsForPurchase[lot.itemIndex]?.deliveredQty || 0) || 0;
        itemsForPurchase[lot.itemIndex] = {
          ...itemsForPurchase[lot.itemIndex],
          deliveredQty: existingDelivered + take,
        };

        lot.remaining -= take;
        remainingNeed -= take;
        if (lot.remaining <= 0.0000001) {
          lots.shift();
        }
      }

      return { ...it, sources };
    });

    return { deliveryItems: nextDeliveryItems, updatedPurchasesById };
  }

  private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  /**
   * Subscribe to all deliveries (real-time).
   * Returns an unsubscribe function.
   */
  subscribeAll(
    userId: string,
    onData: (deliveries: Delivery[]) => void,
    onError?: (error: unknown) => void
  ): Unsubscribe {
    const q = query(userCollection(userId, this.collectionName), orderBy('deliveryDate', 'desc'));
    return onSnapshot(
      q,
      snapshot => {
        const deliveries = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Delivery));
        onData(deliveries);
      },
      err => {
        if (onError) onError(err);
      }
    );
  }

  /**
   * Create an immediate-payment sale:
   * - creates a delivery marked PAID
   * - creates a linked payment
   * - uses the same invoice number for both
   */
  async quickSale(
    userId: string,
    input: {
      delivery: Omit<Delivery, 'id' | 'invoiceNumber'>;
      paymentMethod: 'cash' | 'card' | 'bank';
      paymentNotes?: string;
      paymentDate?: Timestamp;
    }
  ): Promise<{ deliveryId: string; paymentId: string; invoiceNumber: string }> {
    const { delivery, paymentMethod, paymentNotes, paymentDate } = input;

    const deliveriesRef = userCollection(userId, this.collectionName);
    const paymentsRef = userCollection(userId, 'payments');
    const deliveryRef = doc(deliveriesRef);
    const paymentRef = doc(paymentsRef);

    const invoiceDate: Date =
      typeof (delivery as any)?.deliveryDate?.toDate === 'function'
        ? (delivery as any).deliveryDate.toDate()
        : new Date();

    // NOTE: We fetch purchase IDs outside the transaction; the tx re-reads them for correctness.
    const purchases = (await FarmerPurchaseService.getAll(userId, { source: 'server' })) as FarmerPurchase[];
    const purchasesAsc = [...purchases]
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
        items: Array.isArray((p as any).items) ? (p as any).items : [],
      }));

    const result = await runTransaction(db, async tx => {
      // IMPORTANT: Firestore requires all reads to happen before any writes inside a transaction.
      // InvoiceService.generateNextDeliveryInvoiceNumberTx() performs a tx.set (write),
      // so we must read purchases first.

      // Re-read purchases inside tx for deliveredQty accuracy (PARALLEL reads for performance).
      const purchaseRefs = purchasesAsc.map(p => ({
        id: p.id,
        ref: userDoc(userId, 'farmerPurchases', p.id),
        fallback: p,
      }));
      const purchaseSnaps = await Promise.all(purchaseRefs.map(({ ref }) => tx.get(ref)));
      const purchasesTx: any[] = [];
      for (let i = 0; i < purchaseSnaps.length; i++) {
        const snap = purchaseSnaps[i];
        const { id, fallback } = purchaseRefs[i];
        if (!snap.exists()) continue;
        const data = snap.data() as any;
        purchasesTx.push({
          id,
          farmerId: String(data?.farmerId || fallback.farmerId || ''),
          farmerName: String(data?.farmerName || fallback.farmerName || ''),
          purchaseDate: data?.purchaseDate || fallback.purchaseDate,
          items: Array.isArray(data?.items) ? data.items : [],
        });
      }

      const items = Array.isArray((delivery as any).items) ? ((delivery as any).items as any[]) : [];
      const normalizedItems = this.normalizeDeliveryItemsForSale(items);
      const allocation = this.allocateSourcesFromPurchases(
        purchasesTx.sort((a: any, b: any) => {
          const diff = this.getTimeMs(a.purchaseDate) - this.getTimeMs(b.purchaseDate);
          if (diff !== 0) return diff;
          return String(a?.id || '').localeCompare(String(b?.id || ''));
        }),
        normalizedItems
      );
      const normalizedItemsWithSources = allocation.deliveryItems;

      const invoiceNumber = await InvoiceService.generateNextDeliveryInvoiceNumberTx(
        userId,
        invoiceDate,
        tx
      );

      // Persist deliveredQty updates back to purchases.
      for (const [purchaseId, updatedItems] of allocation.updatedPurchasesById.entries()) {
        const ref = userDoc(userId, 'farmerPurchases', purchaseId);
        tx.update(ref, sanitizeForFirestore({ items: updatedItems, updatedAt: Timestamp.now() }) as any);
      }

      const totalAmount = normalizedItemsWithSources.reduce(
        (sum: number, it: any) => sum + (Number(it?.totalPrice) || 0),
        0
      );

      const deliveryData = sanitizeForFirestore({
        ...delivery,
        invoiceNumber,
        items: normalizedItemsWithSources,
        totalAmount,
        paidAmount: totalAmount,
        outstandingAmount: 0,
        paymentStatus: 'paid',
        returnStatus: 'none',
        deliveryDate: (delivery as any).deliveryDate || Timestamp.now(),
        createdAt: Timestamp.now(),
      });

      const paymentData = sanitizeForFirestore({
        shopId: (delivery as any).shopId,
        shopName: (delivery as any).shopName,
        deliveryId: deliveryRef.id,
        amount: totalAmount,
        paymentMethod,
        paymentDate: paymentDate || Timestamp.now(),
        notes: paymentNotes || (delivery as any).notes || 'Quick Sale',
        invoiceNumber,
        createdAt: Timestamp.now(),
      });

      tx.set(deliveryRef, deliveryData as any);
      tx.set(paymentRef, paymentData as any);

      return { deliveryId: deliveryRef.id, paymentId: paymentRef.id, invoiceNumber };
    });

    refreshBus.emit('deliveries', 'quickSale');
    refreshBus.emit('payments', 'quickSale');
    refreshBus.emit('dashboard', 'quickSale');
    refreshBus.emit('farmers', 'quickSale');
    refreshBus.emit('shops', 'quickSale');
    return result;
  }

  private isIndexRequiredError(error: any) {
    const code = error?.code || error?.name;
    const message = `${error?.message || ''}`.toLowerCase();
    return code === 'failed-precondition' || message.includes('requires an index');
  }

  // Get all deliveries
  async getAll(userId: string, options?: { source?: 'server' }): Promise<Delivery[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        orderBy('deliveryDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Delivery;
      });
    } catch (error) {
      console.error('Error getting deliveries:', error);
      throw error;
    }
  }

  // Get deliveries by shop ID
  async getByShopId(userId: string, shopId: string, options?: { source?: 'server' }): Promise<Delivery[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('shopId', '==', shopId),
        orderBy('deliveryDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Delivery;
      });
    } catch (error) {
      if (this.isIndexRequiredError(error)) {
        const all = await this.getAll(userId, options);
        return all
          .filter(d => d.shopId === shopId)
          .sort((a: any, b: any) => {
            const aTime = a?.deliveryDate?.toDate ? a.deliveryDate.toDate().getTime() : 0;
            const bTime = b?.deliveryDate?.toDate ? b.deliveryDate.toDate().getTime() : 0;
            return bTime - aTime;
          });
      }
      console.error('Error getting shop deliveries:', error);
      throw error;
    }
  }

  // Get deliveries by date range
  async getByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    options?: { source?: 'server' }
  ): Promise<Delivery[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('deliveryDate', '>=', Timestamp.fromDate(startDate)),
        where('deliveryDate', '<=', Timestamp.fromDate(endDate)),
        orderBy('deliveryDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Delivery;
      });
    } catch (error) {
      console.error('Error getting deliveries by date:', error);
      throw error;
    }
  }

  // Get today's deliveries
  async getTodayDeliveries(userId: string, options?: { source?: 'server' }): Promise<Delivery[]> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      return await this.getByDateRange(userId, today, tomorrow, options);
    } catch (error) {
      console.error('Error getting today deliveries:', error);
      throw error;
    }
  }

  // Get delivery by ID
  async getById(userId: string, id: string): Promise<Delivery | null> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
        } as Delivery;
      }
      return null;
    } catch (error) {
      console.error('Error getting delivery:', error);
      throw error;
    }
  }

  // Add new delivery (auto-generates invoice number)
  async add(
    userId: string,
    delivery: Omit<Delivery, 'id' | 'invoiceNumber'>
  ): Promise<{ id: string; invoiceNumber: string }> {
    try {
      const collectionRef = userCollection(userId, this.collectionName);
      const deliveryRef = doc(collectionRef);

      const purchases = (await FarmerPurchaseService.getAll(userId, { source: 'server' })) as FarmerPurchase[];
      const purchasesAsc = [...purchases]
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
          items: Array.isArray((p as any).items) ? (p as any).items : [],
        }));

      const invoiceDate: Date =
        typeof (delivery as any)?.deliveryDate?.toDate === 'function'
          ? (delivery as any).deliveryDate.toDate()
          : new Date();

      const result = await runTransaction(db, async tx => {
        // IMPORTANT: Firestore requires all reads to happen before any writes inside a transaction.
        // InvoiceService.generateNextDeliveryInvoiceNumberTx() performs a tx.set (write),
        // so we must read purchases first.

        // Re-read purchases inside tx (PARALLEL reads for performance).
        const purchaseRefs = purchasesAsc.map(p => ({
          id: p.id,
          ref: userDoc(userId, 'farmerPurchases', p.id),
          fallback: p,
        }));
        const purchaseSnaps = await Promise.all(purchaseRefs.map(({ ref }) => tx.get(ref)));
        const purchasesTx: any[] = [];
        for (let i = 0; i < purchaseSnaps.length; i++) {
          const snap = purchaseSnaps[i];
          const { id, fallback } = purchaseRefs[i];
          if (!snap.exists()) continue;
          const data = snap.data() as any;
          purchasesTx.push({
            id,
            farmerId: String(data?.farmerId || fallback.farmerId || ''),
            farmerName: String(data?.farmerName || fallback.farmerName || ''),
            purchaseDate: data?.purchaseDate || fallback.purchaseDate,
            items: Array.isArray(data?.items) ? data.items : [],
          });
        }

        const inputItems = Array.isArray((delivery as any).items) ? ((delivery as any).items as any[]) : [];
        const normalizedItems = this.normalizeDeliveryItemsForSale(inputItems);
        const allocation = this.allocateSourcesFromPurchases(
          purchasesTx.sort((a: any, b: any) => {
            const diff = this.getTimeMs(a.purchaseDate) - this.getTimeMs(b.purchaseDate);
            if (diff !== 0) return diff;
            return String(a?.id || '').localeCompare(String(b?.id || ''));
          }),
          normalizedItems
        );

        const invoiceNumber = await InvoiceService.generateNextDeliveryInvoiceNumberTx(
          userId,
          invoiceDate,
          tx
        );

        for (const [purchaseId, updatedItems] of allocation.updatedPurchasesById.entries()) {
          const ref = userDoc(userId, 'farmerPurchases', purchaseId);
          tx.update(ref, sanitizeForFirestore({ items: updatedItems, updatedAt: Timestamp.now() }) as any);
        }

        const totalAmount = allocation.deliveryItems.reduce(
          (sum: number, it: any) => sum + (Number(it?.totalPrice) || 0),
          0
        );

        const deliveryData = sanitizeForFirestore({
          ...delivery,
          invoiceNumber,
          items: allocation.deliveryItems,
          totalAmount,
          deliveryDate: (delivery as any).deliveryDate || Timestamp.now(),
          createdAt: Timestamp.now(),
        });

        tx.set(deliveryRef, deliveryData as any);
        return { id: deliveryRef.id, invoiceNumber };
      });

      refreshBus.emit('deliveries', 'add');
      refreshBus.emit('dashboard', 'add');
      refreshBus.emit('farmers', 'addDelivery');
      refreshBus.emit('shops', 'addDelivery');
      return result;
    } catch (error) {
      console.error('Error adding delivery:', error);
      throw error;
    }
  }

  // Update delivery
  async update(userId: string, id: string, delivery: Partial<Delivery>): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const payload = sanitizeForFirestore({
        ...delivery,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('deliveries', 'update');
      refreshBus.emit('dashboard', 'update');
      refreshBus.emit('shops', 'updateDelivery');
    } catch (error) {
      console.error('Error updating delivery:', error);
      throw error;
    }
  }

  /**
   * Delete delivery and release stock allocation.
   * 
   * STOCK ROLLBACK LOGIC:
   * - Reads the delivery items and their sources before deletion.
   * - For each source, reduces deliveredQty on the purchase item to release stock.
   * - Runs atomically: if deletion fails, stock is NOT modified.
   */
  async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);

      await runTransaction(db, async tx => {
        // Step 1: Read delivery to get items and sources
        const deliverySnap = await tx.get(docRef);
        if (!deliverySnap.exists()) {
          // Delivery already deleted, nothing to do
          return;
        }

        const deliveryData = deliverySnap.data() as any;
        const items = Array.isArray(deliveryData?.items) ? deliveryData.items : [];

        // Step 2: Build a map of purchase item reductions
        // Map: purchaseId -> { itemIndex: reductionQty }
        const reductionsByPurchaseId = new Map<string, Map<number, number>>();

        for (const item of items) {
          const deliveredQty = Number((item as any)?.deliveredQty ?? (item as any)?.quantity ?? 0) || 0;
          const returnedQty = Number((item as any)?.returnedQty ?? 0) || 0;
          // Only release quantity that was NOT already returned
          // releasedQty = deliveredQty - returnedQty
          const releasedQty = Math.max(0, deliveredQty - returnedQty);

          const sources = Array.isArray((item as any)?.sources) ? (item as any).sources : [];

          // If sources exist, use them to determine which purchase items to update
          if (sources.length > 0) {
            for (const src of sources) {
              const purchaseId = String(src?.purchaseId || '');
              const itemIndex = Number(src?.purchaseItemIndex ?? -1);
              const srcQty = Number(src?.qty ?? 0) || 0;
              const srcReturnedQty = Number(src?.returnedQty ?? 0) || 0;
              // Only release the portion not already returned
              const releaseFromSource = Math.max(0, srcQty - srcReturnedQty);

              if (!purchaseId || itemIndex < 0 || releaseFromSource <= 0) continue;

              if (!reductionsByPurchaseId.has(purchaseId)) {
                reductionsByPurchaseId.set(purchaseId, new Map());
              }
              const itemMap = reductionsByPurchaseId.get(purchaseId)!;
              const current = itemMap.get(itemIndex) || 0;
              itemMap.set(itemIndex, current + releaseFromSource);
            }
          }
        }

        // Step 3: Read all affected purchases and compute updated items
        const purchaseUpdates: Array<{ purchaseId: string; updatedItems: any[] }> = [];

        for (const [purchaseId, itemReductions] of reductionsByPurchaseId.entries()) {
          const purchaseRef = userDoc(userId, 'farmerPurchases', purchaseId);
          const purchaseSnap = await tx.get(purchaseRef);
          if (!purchaseSnap.exists()) continue;

          const purchaseData = purchaseSnap.data() as any;
          const purchaseItems = Array.isArray(purchaseData?.items) ? [...purchaseData.items] : [];

          for (const [itemIndex, reductionQty] of itemReductions.entries()) {
            if (itemIndex >= purchaseItems.length) continue;
            const currentDeliveredQty = Number(purchaseItems[itemIndex]?.deliveredQty ?? 0) || 0;
            // Reduce deliveredQty, but never below 0
            purchaseItems[itemIndex] = {
              ...purchaseItems[itemIndex],
              deliveredQty: Math.max(0, currentDeliveredQty - reductionQty),
            };
          }

          purchaseUpdates.push({ purchaseId, updatedItems: purchaseItems });
        }

        // Step 4: Write all purchase updates
        for (const { purchaseId, updatedItems } of purchaseUpdates) {
          const purchaseRef = userDoc(userId, 'farmerPurchases', purchaseId);
          tx.update(purchaseRef, sanitizeForFirestore({ items: updatedItems, updatedAt: Timestamp.now() }) as any);
        }

        // Step 5: Delete the delivery
        tx.delete(docRef);
      });

      refreshBus.emit('deliveries', 'delete');
      refreshBus.emit('dashboard', 'delete');
      refreshBus.emit('shops', 'deleteDelivery');
      refreshBus.emit('farmers', 'deleteDelivery'); // Also notify farmers screen for stock update
    } catch (error) {
      console.error('Error deleting delivery:', error);
      throw error;
    }
  }

  // Calculate total amount for delivery
  calculateDeliveryTotal(items: DeliveryItem[]): number {
    return items.reduce((total, item) => total + item.totalPrice, 0);
  }

  // Get outstanding deliveries (not fully paid)
  async getOutstandingDeliveries(userId: string, options?: { source?: 'server' }): Promise<Delivery[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        orderBy('deliveryDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      const deliveries = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Delivery;
      });

      return deliveries.filter(d =>
        ['pending', 'partial'].includes((d.paymentStatus as any) || 'pending')
      );
    } catch (error) {
      console.error('Error getting outstanding deliveries:', error);
      throw error;
    }
  }

  // Get deliveries for a shop with outstanding balance
  async getShopOutstandingDeliveries(
    userId: string,
    shopId: string,
    options?: { source?: 'server' }
  ): Promise<Delivery[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('shopId', '==', shopId)
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      const deliveries = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Delivery;
      });

      const getTime = (value: any) => {
        if (!value) return 0;
        if (typeof value?.toDate === 'function') return value.toDate().getTime();
        if (typeof value?.seconds === 'number') return value.seconds * 1000;
        const time = new Date(value).getTime();
        return Number.isFinite(time) ? time : 0;
      };

      return deliveries
        .filter(d => ['pending', 'partial'].includes((d.paymentStatus as any) || 'pending'))
        .sort((a, b) => getTime(b.deliveryDate) - getTime(a.deliveryDate));
    } catch (error) {
      console.error('Error getting shop outstanding deliveries:', error);
      throw error;
    }
  }

  // Update payment status based on paid amount
  async updatePaymentStatus(
    userId: string,
    deliveryId: string,
    paidAmount: number
  ): Promise<void> {
    try {
      const delivery = await this.getById(userId, deliveryId);
      if (!delivery) {
        throw new Error('Delivery not found');
      }

      let paymentStatus: 'pending' | 'partial' | 'paid' = 'pending';
      if (paidAmount >= delivery.totalAmount) {
        paymentStatus = 'paid';
      } else if (paidAmount > 0) {
        paymentStatus = 'partial';
      }

      await this.update(userId, deliveryId, {
        paidAmount,
        outstandingAmount: delivery.totalAmount - paidAmount,
        paymentStatus,
      });
    } catch (error) {
      console.error('Error updating payment status:', error);
      throw error;
    }
  }
}

export default new DeliveryService();

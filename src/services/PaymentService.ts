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
import { FarmerPurchase, Payment } from '../types';
import DeliveryService from './DeliveryService';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import InvoiceService from './InvoiceService';
import { refreshBus } from './RefreshBus';
import FarmerPurchaseService from './FarmerPurchaseService';

class PaymentService {
  private collectionName = 'payments';

  private getTimeMs(value: any): number {
    if (!value) return 0;
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (typeof value?.seconds === 'number') return value.seconds * 1000;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
  }

  private ensureDeliverySourcesAndApplyReturns(
    purchasesAsc: Array<{ id: string; farmerId: string; farmerName: string; purchaseDate?: any; items: any[] }>,
    deliveryItems: any[],
    returnsByProductId: Record<string, number>
  ): { updatedDeliveryItems: any[]; updatedPurchasesById: Map<string, any[]> } {
    const hasAnyReturnRequest = Object.values(returnsByProductId || {}).some(v => (Number(v || 0) || 0) > 0);

    // Build FIFO lots per product from purchase items (remaining uses quantity - deliveredQty).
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
    const getOrInitPurchaseItems = (purchaseId: string) => {
      const existing = updatedPurchasesById.get(purchaseId);
      if (existing) return existing;
      const purchase = purchasesAsc.find(pp => pp.id === purchaseId);
      const arr = Array.isArray(purchase?.items) ? [...purchase!.items] : [];
      updatedPurchasesById.set(purchaseId, arr);
      return arr;
    };

    // Step 1: Ensure sources exist (allocate if missing).
    const withSources = deliveryItems.map((it: any) => {
      const productId = String(it?.productId || '');
      const delivered = Number(it?.deliveredQty ?? it?.quantity) || 0;
      const existingSources = Array.isArray(it?.sources) ? it.sources : [];
      if (!productId || delivered <= 0) return { ...it, sources: existingSources };

      if (existingSources.length > 0) {
        // Sources already exist; do not touch purchase deliveredQty here.
        return { ...it, sources: existingSources };
      }

      let remainingNeed = delivered;
      const lots = lotsByProductId.get(productId) || [];
      const sources: any[] = [];

      while (remainingNeed > 0.0000001) {
        const lot = lots[0];
        if (!lot) {
          if (hasAnyReturnRequest) {
            throw new Error(
              `Cannot record returns: missing farmer allocation history for ${it?.productName || productId}. ` +
                `Please ensure all farmer supplies/purchases were recorded before this delivery.`
            );
          }
          // No returns requested: allow payment recording without forcing allocations.
          break;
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

        // Update purchase item deliveredQty (this is historical allocation).
        const purchaseItems = getOrInitPurchaseItems(lot.purchaseId);
        const existingDelivered = Number(purchaseItems[lot.itemIndex]?.deliveredQty || 0) || 0;
        purchaseItems[lot.itemIndex] = {
          ...purchaseItems[lot.itemIndex],
          deliveredQty: existingDelivered + take,
        };

        lot.remaining -= take;
        remainingNeed -= take;
        if (lot.remaining <= 0.0000001) lots.shift();
      }

      return { ...it, sources };
    });

    // Step 2: Apply returns to sources and purchase items.
    const updatedDeliveryItems = withSources.map((it: any) => {
      const productId = String(it?.productId || '');
      const delivered = Number(it?.deliveredQty ?? it?.quantity) || 0;
      const sellingPrice = Number(it?.sellingPrice ?? it?.pricePerUnit ?? 0) || 0;

      const previousReturned = Number(it?.returnedQty || 0) || 0;
      const desiredReturnedRaw = returnsByProductId[productId];
      const desiredReturned = Number.isFinite(Number(desiredReturnedRaw))
        ? Math.max(0, Number(desiredReturnedRaw))
        : previousReturned;

      if (desiredReturned > delivered) {
        throw new Error(`Returned qty cannot exceed delivered qty for ${it.productName || 'an item'}`);
      }

      const sources = (Array.isArray(it?.sources) ? it.sources : []).map((s: any) => ({
        ...s,
        returnedQty: Number(s?.returnedQty || 0) || 0,
      }));

      let delta = desiredReturned - previousReturned;

      if (delta > 0.0000001 && (!Array.isArray(it?.sources) || it.sources.length === 0)) {
        throw new Error(
          `Cannot record returns: delivery item ${it.productName || productId} is missing farmer allocation history.`
        );
      }
      if (Math.abs(delta) <= 0.0000001) {
        const payableQty = Math.max(0, delivered - desiredReturned);
        const totalPrice = payableQty * sellingPrice;
        return {
          ...it,
          returnedQty: desiredReturned,
          payableQty,
          sellingPrice,
          pricePerUnit: sellingPrice,
          lineTotal: totalPrice,
          totalPrice,
          sources,
        };
      }

      const applyToPurchaseItemReturnedQty = (purchaseId: string, idx: number, change: number) => {
        const purchaseItems = getOrInitPurchaseItems(purchaseId);
        const existingReturned = Number(purchaseItems[idx]?.returnedQty || 0) || 0;
        const nextReturned = existingReturned + change;
        if (nextReturned < -0.0000001) {
          throw new Error('Internal error: purchase returnedQty would go negative');
        }
        purchaseItems[idx] = {
          ...purchaseItems[idx],
          returnedQty: Math.max(0, nextReturned),
        };
      };

      if (delta > 0) {
        let remainingToAllocate = delta;
        for (const s of sources) {
          if (remainingToAllocate <= 0.0000001) break;
          const capacity = Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0));
          if (capacity <= 0.0000001) continue;
          const take = Math.min(capacity, remainingToAllocate);
          s.returnedQty = (Number(s.returnedQty || 0) || 0) + take;
          applyToPurchaseItemReturnedQty(String(s.purchaseId), Number(s.purchaseItemIndex), take);
          remainingToAllocate -= take;
        }
        if (remainingToAllocate > 0.0000001) {
          throw new Error(`Cannot allocate returned qty back to farmer batches for ${it.productName || productId}`);
        }
      } else {
        // delta < 0 : user reduced returns; unwind from the end.
        let remainingToUnwind = Math.abs(delta);
        for (let i = sources.length - 1; i >= 0; i--) {
          if (remainingToUnwind <= 0.0000001) break;
          const s = sources[i];
          const canRemove = Math.max(0, Number(s.returnedQty || 0));
          if (canRemove <= 0.0000001) continue;
          const take = Math.min(canRemove, remainingToUnwind);
          s.returnedQty = (Number(s.returnedQty || 0) || 0) - take;
          applyToPurchaseItemReturnedQty(String(s.purchaseId), Number(s.purchaseItemIndex), -take);
          remainingToUnwind -= take;
        }
        if (remainingToUnwind > 0.0000001) {
          throw new Error(`Cannot reduce returned qty safely for ${it.productName || productId}`);
        }
      }

      const payableQty = Math.max(0, delivered - desiredReturned);
      const totalPrice = payableQty * sellingPrice;
      return {
        ...it,
        returnedQty: desiredReturned,
        payableQty,
        sellingPrice,
        pricePerUnit: sellingPrice,
        lineTotal: totalPrice,
        totalPrice,
        sources,
      };
    });

    return { updatedDeliveryItems, updatedPurchasesById };
  }

  private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  /**
   * Subscribe to all payments (real-time).
   * Returns an unsubscribe function.
   */
  subscribeAll(
    userId: string,
    onData: (payments: Payment[]) => void,
    onError?: (error: unknown) => void
  ): Unsubscribe {
    const q = query(userCollection(userId, this.collectionName), orderBy('paymentDate', 'desc'));
    return onSnapshot(
      q,
      snapshot => {
        const payments = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) } as Payment));
        onData(payments);
      },
      err => {
        if (onError) onError(err);
      }
    );
  }

  private isIndexRequiredError(error: any) {
    const code = error?.code || error?.name;
    const message = `${error?.message || ''}`.toLowerCase();
    return code === 'failed-precondition' || message.includes('requires an index');
  }

  // Get all payments
  async getAll(userId: string, options?: { source?: 'server' }): Promise<Payment[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        orderBy('paymentDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Payment;
      });
    } catch (error) {
      console.error('Error getting payments:', error);
      throw error;
    }
  }

  // Get payments by shop ID
  async getByShopId(userId: string, shopId: string, options?: { source?: 'server' }): Promise<Payment[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('shopId', '==', shopId),
        orderBy('paymentDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Payment;
      });
    } catch (error) {
      if (this.isIndexRequiredError(error)) {
        const all = await this.getAll(userId, options);
        return all
          .filter(p => p.shopId === shopId)
          .sort((a: any, b: any) => {
            const aTime = a?.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
            const bTime = b?.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
            return bTime - aTime;
          });
      }
      console.error('Error getting shop payments:', error);
      throw error;
    }
  }

  // Get payments by date range
  async getByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    options?: { source?: 'server' }
  ): Promise<Payment[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('paymentDate', '>=', Timestamp.fromDate(startDate)),
        where('paymentDate', '<=', Timestamp.fromDate(endDate)),
        orderBy('paymentDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Payment;
      });
    } catch (error) {
      console.error('Error getting payments by date:', error);
      throw error;
    }
  }

  // Get today's payments
  async getTodayPayments(userId: string, options?: { source?: 'server' }): Promise<Payment[]> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      return await this.getByDateRange(userId, today, tomorrow, options);
    } catch (error) {
      console.error('Error getting today payments:', error);
      throw error;
    }
  }

  // Get payment by ID
  async getById(userId: string, id: string): Promise<Payment | null> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
        } as Payment;
      }
      return null;
    } catch (error) {
      console.error('Error getting payment:', error);
      throw error;
    }
  }

  // Add new payment and update linked delivery atomically.
  // Every new payment is expected to be linked to a delivery invoice.
  async add(
    userId: string,
    payment: Omit<Payment, 'id'>,
    options?: {
      returnsByProductId?: Record<string, number>;
    }
  ): Promise<{ id: string; invoiceNumber: string }> {
    try {
      if (!payment.deliveryId) {
        throw new Error('Please select an invoice/delivery to pay');
      }

      const paymentsRef = userCollection(userId, this.collectionName);
      const paymentRef = doc(paymentsRef);
      const deliveryRef = userDoc(userId, 'deliveries', payment.deliveryId);

      // Preload purchases list; tx re-reads for correctness.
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
        const deliverySnap = await tx.get(deliveryRef);
        if (!deliverySnap.exists()) throw new Error('Delivery not found');

        const delivery = deliverySnap.data() as any;
        const originalItems = Array.isArray(delivery.items) ? delivery.items : [];
        const existingPaid = Number(delivery.paidAmount || 0);

        const paymentAmount = Number(payment.amount || 0);

        const returnsByProductId = (options?.returnsByProductId || {}) as Record<string, number>;

        // Re-read purchases inside tx so allocation is consistent (PARALLEL reads for performance).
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

        // Normalize delivery items and auto-link returns back to farmer batches.
        const normalized = originalItems.map((it: any) => {
          const delivered = Number(it.deliveredQty ?? it.quantity) || 0;
          const sellingPrice = Number(it.sellingPrice ?? it.pricePerUnit ?? 0) || 0;
          return {
            ...it,
            quantity: delivered,
            deliveredQty: delivered,
            sellingPrice,
            pricePerUnit: sellingPrice,
          };
        });

        const linking = this.ensureDeliverySourcesAndApplyReturns(
          purchasesTx.sort((a: any, b: any) => {
            const diff = this.getTimeMs(a.purchaseDate) - this.getTimeMs(b.purchaseDate);
            if (diff !== 0) return diff;
            return String(a?.id || '').localeCompare(String(b?.id || ''));
          }),
          normalized,
          returnsByProductId
        );

        const updatedItems = linking.updatedDeliveryItems;

        const payableTotal = updatedItems.reduce(
          (sum: number, it: any) => sum + (Number(it.totalPrice) || 0),
          0
        );

        const hasReturns = updatedItems.some((it: any) => (Number(it.returnedQty) || 0) > 0);

        if (!Number.isFinite(paymentAmount) || paymentAmount < 0) {
          throw new Error('Invalid payment amount');
        }
        if (payableTotal > 0 && paymentAmount <= 0) {
          throw new Error('Invalid payment amount');
        }

        const invoiceDate: Date =
          typeof delivery?.deliveryDate?.toDate === 'function'
            ? delivery.deliveryDate.toDate()
            : new Date();

        const invoiceNumber: string = delivery.invoiceNumber
          ? String(delivery.invoiceNumber)
          : await InvoiceService.generateNextDeliveryInvoiceNumberTx(userId, invoiceDate, tx);

        const newPaid = existingPaid + paymentAmount;
        const outstanding = Math.max(0, payableTotal - newPaid);
        const paymentStatus: 'pending' | 'partial' | 'paid' =
          newPaid >= payableTotal ? 'paid' : newPaid > 0 ? 'partial' : 'pending';

        // Update delivery with invoice number (if missing) and new payment status.
        tx.update(
          deliveryRef,
          sanitizeForFirestore({
            invoiceNumber,
            items: updatedItems,
            totalAmount: payableTotal,
            paidAmount: newPaid,
            outstandingAmount: outstanding,
            paymentStatus,
            returnStatus: hasReturns ? 'partially_returned' : 'none',
            updatedAt: Timestamp.now(),
          }) as any
        );

        // Persist any purchase deliveredQty/returnedQty updates.
        for (const [purchaseId, updatedPurchaseItems] of linking.updatedPurchasesById.entries()) {
          const ref = userDoc(userId, 'farmerPurchases', purchaseId);
          tx.update(ref, sanitizeForFirestore({ items: updatedPurchaseItems, updatedAt: Timestamp.now() }) as any);
        }

        // Record invoice-linked payment.
        const paymentData = sanitizeForFirestore({
          ...payment,
          invoiceNumber,
          returnsByProductId: hasReturns ? returnsByProductId : undefined,
          paymentDate: (payment as any).paymentDate || Timestamp.now(),
          createdAt: Timestamp.now(),
        });

        tx.set(paymentRef, paymentData as any);
        return { id: paymentRef.id, invoiceNumber };
      });

      // A payment impacts both payments and linked delivery/outstanding balances.
      refreshBus.emit('payments', 'add');
      refreshBus.emit('deliveries', 'addPayment');
      refreshBus.emit('dashboard', 'addPayment');
      refreshBus.emit('farmers', 'shopPaymentWithReturns');
      refreshBus.emit('shops', 'addPayment');
      return result;
    } catch (error) {
      console.error('Error adding payment:', error);
      throw error;
    }
  }

  // Update payment
  async update(userId: string, id: string, payment: Partial<Payment>): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const payload = sanitizeForFirestore({
        ...payment,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('payments', 'update');
      refreshBus.emit('dashboard', 'updatePayment');
      refreshBus.emit('shops', 'updatePayment');
    } catch (error) {
      console.error('Error updating payment:', error);
      throw error;
    }
  }

  // Delete payment and update delivery status
  async delete(userId: string, id: string): Promise<void> {
    try {
      // Get payment first to update delivery
      const payment = await this.getById(userId, id);
      
      // Delete payment
      const docRef = userDoc(userId, this.collectionName, id);
      await deleteDoc(docRef);

      // Update delivery if payment was linked to one
      if (payment && payment.deliveryId) {
        const delivery = await DeliveryService.getById(userId, payment.deliveryId);
        if (delivery) {
          const newPaidAmount = (delivery.paidAmount || 0) - payment.amount;
          await DeliveryService.updatePaymentStatus(
            userId,
            payment.deliveryId,
            Math.max(0, newPaidAmount)
          );
        }
      }

      refreshBus.emit('payments', 'delete');
      refreshBus.emit('deliveries', 'deletePayment');
      refreshBus.emit('dashboard', 'deletePayment');
      refreshBus.emit('shops', 'deletePayment');
    } catch (error) {
      console.error('Error deleting payment:', error);
      throw error;
    }
  }

  // Calculate total payments for a shop
  async getShopTotalPayments(userId: string, shopId: string): Promise<number> {
    try {
      const payments = await this.getByShopId(userId, shopId);
      return payments.reduce((total, payment) => total + payment.amount, 0);
    } catch (error) {
      console.error('Error calculating shop total payments:', error);
      throw error;
    }
  }

  // Get today's collection total
  async getTodayCollectionTotal(userId: string): Promise<number> {
    try {
      const payments = await this.getTodayPayments(userId);
      return payments.reduce((total, payment) => total + payment.amount, 0);
    } catch (error) {
      console.error('Error calculating today collection:', error);
      throw error;
    }
  }

  // Get payments by payment method
  async getByPaymentMethod(
    userId: string,
    method: 'cash' | 'card' | 'bank'
  ): Promise<Payment[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('paymentMethod', '==', method),
        orderBy('paymentDate', 'desc')
      );
      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as Payment;
      });
    } catch (error) {
      console.error('Error getting payments by method:', error);
      throw error;
    }
  }
}

export default new PaymentService();

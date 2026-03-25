import { Timestamp, doc, runTransaction, type Transaction } from 'firebase/firestore';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { db } from '../config/firebase';

function pad3(n: number) {
  return String(n).padStart(3, '0');
}

function yyyymmdd(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function formatInvoiceNumber(date: Date, sequence: number) {
  return `INV-${yyyymmdd(date)}-${pad3(sequence)}`;
}

function counterDocId(dateKey: string) {
  return `deliveryInvoices-${dateKey}`;
}

export type InvoiceCounterDoc = {
  dateKey: string;
  seq: number;
  updatedAt?: any;
};

class InvoiceService {
  private counterCollectionName = 'counters';

  private getCounterRef(userId: string, date: Date) {
    const dateKey = yyyymmdd(date);
    return {
      dateKey,
      ref: userDoc(userId, this.counterCollectionName, counterDocId(dateKey)),
    };
  }

  async generateNextDeliveryInvoiceNumberTx(
    userId: string,
    invoiceDate: Date,
    tx: Transaction
  ): Promise<string> {
    const { dateKey, ref } = this.getCounterRef(userId, invoiceDate);
    const snap = await tx.get(ref);

    const currentSeq = snap.exists() ? Number((snap.data() as any)?.seq ?? 0) : 0;
    const nextSeq = Number.isFinite(currentSeq) ? currentSeq + 1 : 1;

    tx.set(
      ref,
      sanitizeForFirestore({
        dateKey,
        seq: nextSeq,
        updatedAt: Timestamp.now(),
      }) as any,
      { merge: true }
    );

    return formatInvoiceNumber(invoiceDate, nextSeq);
  }

  /**
   * Ensures a delivery has an invoice number.
   * - Uses the delivery's deliveryDate (or now if missing) for the invoice date.
   * - Writes invoiceNumber into the delivery doc only if missing.
   */
  async ensureDeliveryInvoiceNumber(userId: string, deliveryId: string): Promise<string> {
    const deliveries = userCollection(userId, 'deliveries');
    const deliveryRef = doc(deliveries, deliveryId);

    return await runTransaction(db, async tx => {
      const snap = await tx.get(deliveryRef);
      if (!snap.exists()) throw new Error('Delivery not found');

      const data = snap.data() as any;
      if (data.invoiceNumber) return String(data.invoiceNumber);

      const invoiceDate: Date =
        typeof data?.deliveryDate?.toDate === 'function'
          ? data.deliveryDate.toDate()
          : new Date();

      const invoiceNumber = await this.generateNextDeliveryInvoiceNumberTx(userId, invoiceDate, tx);
      tx.update(
        deliveryRef,
        sanitizeForFirestore({
          invoiceNumber,
          updatedAt: Timestamp.now(),
        }) as any
      );

      return invoiceNumber;
    });
  }
}

export default new InvoiceService();

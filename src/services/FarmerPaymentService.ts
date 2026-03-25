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
  Timestamp,
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { db } from '../config/firebase';
import { FarmerPayment } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';

class FarmerPaymentService {
  private collectionName = 'farmerPayments';

  private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  async getAll(userId: string, options?: { source?: 'server' }): Promise<FarmerPayment[]> {
    try {
      const q = query(userCollection(userId, this.collectionName));
      const querySnapshot = await this.getDocsForQuery(q, options);
      const payments = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPayment;
      });

      return payments.sort((a, b) => {
        const aTime = a.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
        const bTime = b.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting farmer payments:', error);
      throw error;
    }
  }

  async getByFarmerId(userId: string, farmerId: string): Promise<FarmerPayment[]> {
    try {
      const q = query(userCollection(userId, this.collectionName), where('farmerId', '==', farmerId));
      const querySnapshot = await this.getDocsForQuery(q);
      const payments = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPayment;
      });

      return payments.sort((a, b) => {
        const aTime = a.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
        const bTime = b.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting farmer payments by farmer:', error);
      throw error;
    }
  }

  async getBySupplyId(userId: string, supplyId: string): Promise<FarmerPayment[]> {
    try {
      const q = query(userCollection(userId, this.collectionName), where('supplyId', '==', supplyId));
      const querySnapshot = await this.getDocsForQuery(q);
      const payments = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPayment;
      });

      return payments.sort((a, b) => {
        const aTime = a.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
        const bTime = b.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting farmer payments by supply:', error);
      throw error;
    }
  }

  async getByPurchaseId(userId: string, purchaseId: string): Promise<FarmerPayment[]> {
    try {
      const q = query(userCollection(userId, this.collectionName), where('purchaseId', '==', purchaseId));
      const querySnapshot = await this.getDocsForQuery(q);
      const payments = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPayment;
      });

      return payments.sort((a, b) => {
        const aTime = a.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
        const bTime = b.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting farmer payments by purchase:', error);
      throw error;
    }
  }

  async getByDateRange(userId: string, startDate: Date, endDate: Date): Promise<FarmerPayment[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('paymentDate', '>=', Timestamp.fromDate(startDate)),
        where('paymentDate', '<=', Timestamp.fromDate(endDate))
      );
      const querySnapshot = await this.getDocsForQuery(q);
      const payments = querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPayment;
      });

      return payments.sort((a, b) => {
        const aTime = a.paymentDate?.toDate ? a.paymentDate.toDate().getTime() : 0;
        const bTime = b.paymentDate?.toDate ? b.paymentDate.toDate().getTime() : 0;
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting farmer payments by date:', error);
      throw error;
    }
  }

  async add(userId: string, payment: Omit<FarmerPayment, 'id'>): Promise<string> {
    try {
      const paymentData = sanitizeForFirestore({
        ...payment,
        paymentDate: payment.paymentDate || Timestamp.now(),
        createdAt: Timestamp.now(),
      });

      const docRef = await addDoc(userCollection(userId, this.collectionName), paymentData);

      refreshBus.emit('farmers', 'addFarmerPayment');
      refreshBus.emit('dashboard', 'addFarmerPayment');
      refreshBus.emit('payments', 'addFarmerPayment');
      return docRef.id;
    } catch (error) {
      console.error('Error adding farmer payment:', error);
      throw error;
    }
  }

  async update(userId: string, id: string, payment: Partial<FarmerPayment>): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const payload = sanitizeForFirestore({
        ...payment,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('farmers', 'updateFarmerPayment');
      refreshBus.emit('dashboard', 'updateFarmerPayment');
      refreshBus.emit('payments', 'updateFarmerPayment');
    } catch (error) {
      console.error('Error updating farmer payment:', error);
      throw error;
    }
  }

  async getById(userId: string, id: string): Promise<FarmerPayment | null> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
        } as FarmerPayment;
      }
      return null;
    } catch (error) {
      console.error('Error getting farmer payment:', error);
      throw error;
    }
  }

  async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      await deleteDoc(docRef);

      refreshBus.emit('farmers', 'deleteFarmerPayment');
      refreshBus.emit('dashboard', 'deleteFarmerPayment');
      refreshBus.emit('payments', 'deleteFarmerPayment');
    } catch (error) {
      console.error('Error deleting farmer payment:', error);
      throw error;
    }
  }
}

export default new FarmerPaymentService();

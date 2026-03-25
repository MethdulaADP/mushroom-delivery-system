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
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { db } from '../config/firebase';
import { FarmerPurchase } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';

class FarmerPurchaseService {
  private collectionName = 'farmerPurchases';

  private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  private isIndexRequiredError(error: any) {
    const code = error?.code || error?.name;
    const message = `${error?.message || ''}`.toLowerCase();
    return code === 'failed-precondition' || message.includes('requires an index');
  }

  async getAll(userId: string, options?: { source?: 'server' }): Promise<FarmerPurchase[]> {
    try {
      const q = query(userCollection(userId, this.collectionName), orderBy('purchaseDate', 'desc'));
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPurchase;
      });
    } catch (error) {
      console.error('Error getting farmer purchases:', error);
      throw error;
    }
  }

  async getByFarmerId(userId: string, farmerId: string, options?: { source?: 'server' }): Promise<FarmerPurchase[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('farmerId', '==', farmerId),
        orderBy('purchaseDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPurchase;
      });
    } catch (error) {
      if (this.isIndexRequiredError(error)) {
        const all = await this.getAll(userId, options);
        return all
          .filter(p => p.farmerId === farmerId)
          .sort((a: any, b: any) => {
            const aTime = a?.purchaseDate?.toDate ? a.purchaseDate.toDate().getTime() : 0;
            const bTime = b?.purchaseDate?.toDate ? b.purchaseDate.toDate().getTime() : 0;
            return bTime - aTime;
          });
      }
      console.error('Error getting farmer purchases by farmer:', error);
      throw error;
    }
  }

  async getByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    options?: { source?: 'server' }
  ): Promise<FarmerPurchase[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('purchaseDate', '>=', Timestamp.fromDate(startDate)),
        where('purchaseDate', '<=', Timestamp.fromDate(endDate)),
        orderBy('purchaseDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerPurchase;
      });
    } catch (error) {
      console.error('Error getting farmer purchases by date:', error);
      throw error;
    }
  }

  async getTodayPurchases(userId: string, options?: { source?: 'server' }): Promise<FarmerPurchase[]> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return await this.getByDateRange(userId, today, tomorrow, options);
    } catch (error) {
      console.error('Error getting today farmer purchases:', error);
      throw error;
    }
  }

  async getById(userId: string, id: string): Promise<FarmerPurchase | null> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
        } as FarmerPurchase;
      }
      return null;
    } catch (error) {
      console.error('Error getting farmer purchase:', error);
      throw error;
    }
  }

  async add(userId: string, purchase: Omit<FarmerPurchase, 'id'>): Promise<string> {
    try {
      const totalAmount =
        typeof purchase.totalAmount === 'number'
          ? purchase.totalAmount
          : (purchase.items || []).reduce((sum, i: any) => sum + (i.totalPrice || 0), 0);

      const paymentStatus = (purchase.paymentStatus || 'pending') as 'paid' | 'pending';
      const paidAmount =
        typeof purchase.paidAmount === 'number'
          ? purchase.paidAmount
          : paymentStatus === 'paid'
            ? totalAmount
            : 0;

      const purchaseData = sanitizeForFirestore({
        ...purchase,
        totalAmount,
        paymentStatus,
        paidAmount,
        purchaseDate: purchase.purchaseDate || Timestamp.now(),
        createdAt: Timestamp.now(),
      });

      const docRef = await addDoc(userCollection(userId, this.collectionName), purchaseData);

      refreshBus.emit('farmers', 'addPurchase');
      refreshBus.emit('dashboard', 'addPurchase');
      refreshBus.emit('payments', 'addPurchase');
      return docRef.id;
    } catch (error) {
      console.error('Error adding farmer purchase:', error);
      throw error;
    }
  }

  async update(userId: string, id: string, purchase: Partial<FarmerPurchase>): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const payload = sanitizeForFirestore({
        ...purchase,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('farmers', 'updatePurchase');
      refreshBus.emit('dashboard', 'updatePurchase');
      refreshBus.emit('payments', 'updatePurchase');
    } catch (error) {
      console.error('Error updating farmer purchase:', error);
      throw error;
    }
  }

  async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      await deleteDoc(docRef);

      refreshBus.emit('farmers', 'deletePurchase');
      refreshBus.emit('dashboard', 'deletePurchase');
      refreshBus.emit('payments', 'deletePurchase');
    } catch (error) {
      console.error('Error deleting farmer purchase:', error);
      throw error;
    }
  }
}

export default new FarmerPurchaseService();

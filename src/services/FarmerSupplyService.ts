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
import { FarmerSupply } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';

class FarmerSupplyService {
  private collectionName = 'farmerSupplies';

  private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  private isIndexRequiredError(error: any) {
    const code = error?.code || error?.name;
    const message = `${error?.message || ''}`.toLowerCase();
    return code === 'failed-precondition' || message.includes('requires an index');
  }

  // Get all supplies
  async getAll(userId: string, options?: { source?: 'server' }): Promise<FarmerSupply[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        orderBy('supplyDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerSupply;
      });
    } catch (error) {
      console.error('Error getting supplies:', error);
      throw error;
    }
  }

  // Get supplies by farmer ID
  async getByFarmerId(userId: string, farmerId: string, options?: { source?: 'server' }): Promise<FarmerSupply[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('farmerId', '==', farmerId),
        orderBy('supplyDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerSupply;
      });
    } catch (error) {
      if (this.isIndexRequiredError(error)) {
        const all = await this.getAll(userId, options);
        return all
          .filter(s => s.farmerId === farmerId)
          .sort((a: any, b: any) => {
            const aTime = a?.supplyDate?.toDate ? a.supplyDate.toDate().getTime() : 0;
            const bTime = b?.supplyDate?.toDate ? b.supplyDate.toDate().getTime() : 0;
            return bTime - aTime;
          });
      }
      console.error('Error getting farmer supplies:', error);
      throw error;
    }
  }

  // Get supplies by date range
  async getByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    options?: { source?: 'server' }
  ): Promise<FarmerSupply[]> {
    try {
      const q = query(
        userCollection(userId, this.collectionName),
        where('supplyDate', '>=', Timestamp.fromDate(startDate)),
        where('supplyDate', '<=', Timestamp.fromDate(endDate)),
        orderBy('supplyDate', 'desc')
      );
      const querySnapshot = await this.getDocsForQuery(q, options);
      return querySnapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
        } as FarmerSupply;
      });
    } catch (error) {
      console.error('Error getting supplies by date:', error);
      throw error;
    }
  }

  // Get today's supplies
  async getTodaySupplies(userId: string, options?: { source?: 'server' }): Promise<FarmerSupply[]> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      return await this.getByDateRange(userId, today, tomorrow, options);
    } catch (error) {
      console.error('Error getting today supplies:', error);
      throw error;
    }
  }

  // Get supply by ID
  async getById(userId: string, id: string): Promise<FarmerSupply | null> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
        } as FarmerSupply;
      }
      return null;
    } catch (error) {
      console.error('Error getting supply:', error);
      throw error;
    }
  }

  // Add new supply
  async add(userId: string, supply: Omit<FarmerSupply, 'id'>): Promise<string> {
    try {
      const supplyData = sanitizeForFirestore({
        ...supply,
        paymentStatus: supply.paymentStatus || 'pending',
        paidAmount:
          typeof (supply as any).paidAmount === 'number'
            ? (supply as any).paidAmount
            : (supply.paymentStatus || 'pending') === 'paid'
              ? supply.totalPrice
              : 0,
        supplyDate: supply.supplyDate || Timestamp.now(),
        createdAt: Timestamp.now(),
      });

      const docRef = await addDoc(userCollection(userId, this.collectionName), supplyData);

      refreshBus.emit('farmers', 'addSupply');
      refreshBus.emit('dashboard', 'addSupply');
      return docRef.id;
    } catch (error) {
      console.error('Error adding supply:', error);
      throw error;
    }
  }

  // Update supply
  async update(userId: string, id: string, supply: Partial<FarmerSupply>): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      const payload = sanitizeForFirestore({
        ...supply,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('farmers', 'updateSupply');
      refreshBus.emit('dashboard', 'updateSupply');
    } catch (error) {
      console.error('Error updating supply:', error);
      throw error;
    }
  }

  // Delete supply
  async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.collectionName, id);
      await deleteDoc(docRef);

      refreshBus.emit('farmers', 'deleteSupply');
      refreshBus.emit('dashboard', 'deleteSupply');
    } catch (error) {
      console.error('Error deleting supply:', error);
      throw error;
    }
  }

  // Get total quantity supplied by farmer
  async getFarmerTotalQuantity(userId: string, farmerId: string): Promise<number> {
    try {
      const supplies = await this.getByFarmerId(userId, farmerId);
      return supplies.reduce((total, supply) => total + supply.quantity, 0);
    } catch (error) {
      console.error('Error calculating farmer total:', error);
      throw error;
    }
  }

  // Get total amount paid to farmer
  async getFarmerTotalPaid(userId: string, farmerId: string): Promise<number> {
    try {
      const supplies = await this.getByFarmerId(userId, farmerId);
      return supplies.reduce((total, supply) => total + supply.totalPrice, 0);
    } catch (error) {
      console.error('Error calculating farmer payments:', error);
      throw error;
    }
  }
}

export default new FarmerSupplyService();

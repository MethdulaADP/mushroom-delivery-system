import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  query,
  orderBy,
  Timestamp,
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { db } from '../config/firebase';
import { Farmer } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';

export class FarmerService {
  private static COLLECTION = 'farmers';

  private static getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  /**
   * Get all farmers
   */
  static async getAll(userId: string, options?: { source?: 'server' }): Promise<Farmer[]> {
    try {
      const q = query(
        userCollection(userId, this.COLLECTION),
        orderBy('name', 'asc')
      );
      const snapshot = await this.getDocsForQuery(q, options);
      return snapshot.docs.map(d => {
        const data = d.data() as any;
        return {
          id: d.id,
          ...data,
          createdAt: data?.createdAt?.toDate?.() ?? new Date(),
          updatedAt: data?.updatedAt?.toDate?.() ?? new Date(),
        } as Farmer;
      });
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch farmers');
    }
  }

  /**
   * Get a single farmer by ID
   */
  static async getById(userId: string, id: string): Promise<Farmer | null> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      const docSnap = await getDoc(docRef);
      
      if (docSnap.exists()) {
        const data = docSnap.data() as any;
        return {
          id: docSnap.id,
          ...data,
          createdAt: data?.createdAt?.toDate?.() ?? new Date(),
          updatedAt: data?.updatedAt?.toDate?.() ?? new Date(),
        } as Farmer;
      }
      return null;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch farmer');
    }
  }

  /**
   * Add a new farmer
   */
  static async add(
    userId: string,
    farmerData: Omit<Farmer, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<string> {
    try {
      const now = Timestamp.now();
      const payload = sanitizeForFirestore({
        ...farmerData,
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(userCollection(userId, this.COLLECTION), payload);

      refreshBus.emit('farmers', 'add');
      refreshBus.emit('dashboard', 'addFarmer');
      return docRef.id;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to add farmer');
    }
  }

  /**
   * Update an existing farmer
   */
  static async update(
    userId: string,
    id: string,
    farmerData: Partial<Omit<Farmer, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      const payload = sanitizeForFirestore({
        ...farmerData,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('farmers', 'update');
      refreshBus.emit('dashboard', 'updateFarmer');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to update farmer');
    }
  }

  /**
   * Delete a farmer
   */
  static async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      await deleteDoc(docRef);

      refreshBus.emit('farmers', 'delete');
      refreshBus.emit('dashboard', 'deleteFarmer');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to delete farmer');
    }
  }
}

export default FarmerService;

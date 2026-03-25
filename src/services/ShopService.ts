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
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { db } from '../config/firebase';
import { Shop } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';

export class ShopService {
  private static COLLECTION = 'shops';

  private static getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  /**
   * Subscribe to all shops (real-time).
   * Returns an unsubscribe function.
   */
  static subscribeAll(
    userId: string,
    onData: (shops: Shop[]) => void,
    onError?: (error: unknown) => void
  ): Unsubscribe {
    const q = query(userCollection(userId, this.COLLECTION), orderBy('name', 'asc'));
    return onSnapshot(
      q,
      snapshot => {
        const shops = snapshot.docs.map(d => {
          const data = d.data() as any;
          return {
            id: d.id,
            ...data,
            createdAt: data?.createdAt?.toDate?.() ?? new Date(),
            updatedAt: data?.updatedAt?.toDate?.() ?? new Date(),
          } as Shop;
        });
        onData(shops);
      },
      err => {
        if (onError) onError(err);
      }
    );
  }

  /**
   * Get all shops
   */
  static async getAll(userId: string, options?: { source?: 'server' }): Promise<Shop[]> {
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
        } as Shop;
      });
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch shops');
    }
  }

  /**
   * Get a single shop by ID
   */
  static async getById(userId: string, id: string): Promise<Shop | null> {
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
        } as Shop;
      }
      return null;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch shop');
    }
  }

  /**
   * Add a new shop
   */
  static async add(userId: string, shopData: Omit<Shop, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
    try {
      const now = Timestamp.now();
      const payload = sanitizeForFirestore({
        ...shopData,
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(userCollection(userId, this.COLLECTION), payload);

      refreshBus.emit('shops', 'add');
      refreshBus.emit('dashboard', 'addShop');
      refreshBus.emit('payments', 'newShop');
      return docRef.id;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to add shop');
    }
  }

  /**
   * Update an existing shop
   */
  static async update(
    userId: string,
    id: string,
    shopData: Partial<Omit<Shop, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      const payload = sanitizeForFirestore({
        ...shopData,
        updatedAt: Timestamp.now(),
      });
      await updateDoc(docRef, payload);

      refreshBus.emit('shops', 'update');
      refreshBus.emit('dashboard', 'updateShop');
      refreshBus.emit('payments', 'updateShop');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to update shop');
    }
  }

  /**
   * Delete a shop
   */
  static async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      await deleteDoc(docRef);

      refreshBus.emit('shops', 'delete');
      refreshBus.emit('dashboard', 'deleteShop');
      refreshBus.emit('payments', 'deleteShop');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to delete shop');
    }
  }

  /**
   * Search shops by name
   */
  static async search(userId: string, searchTerm: string): Promise<Shop[]> {
    try {
      const allShops = await this.getAll(userId);
      return allShops.filter(shop =>
        shop.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        shop.phone.includes(searchTerm)
      );
    } catch (error: any) {
      throw new Error(error.message || 'Failed to search shops');
    }
  }
}

export default ShopService;

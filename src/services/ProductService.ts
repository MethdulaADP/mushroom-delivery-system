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
import { Product } from '../types';
import { userCollection, userDoc } from './userScopedFirestore';
import { refreshBus } from './RefreshBus';

export class ProductService {
  private static COLLECTION = 'products';

  private static getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
    // Use graceful fallback: try server first, fall back to cache if offline
    return getDocsWithFallback(queryRef, options?.source === 'server');
  }

  /**
   * Subscribe to all products (real-time).
   * Returns an unsubscribe function.
   */
  static subscribeAll(
    userId: string,
    onData: (products: Product[]) => void,
    onError?: (error: unknown) => void
  ): Unsubscribe {
    const q = query(userCollection(userId, this.COLLECTION), orderBy('name', 'asc'));
    return onSnapshot(
      q,
      snapshot => {
        const products = snapshot.docs.map(d => {
          const data = d.data() as any;
          return {
            id: d.id,
            ...data,
          } as Product;
        });
        onData(products);
      },
      err => {
        if (onError) onError(err);
      }
    );
  }

  /**
   * Get all products
   */
  static async getAll(userId: string, options?: { source?: 'server' }): Promise<Product[]> {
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
        } as Product;
      });
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch products');
    }
  }

  /**
   * Get a single product by ID
   */
  static async getById(userId: string, id: string): Promise<Product | null> {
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
        } as Product;
      }
      return null;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to fetch product');
    }
  }

  /**
   * Add a new product
   */
  static async add(
    userId: string,
    productData: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<string> {
    try {
      const now = Timestamp.now();
      const docRef = await addDoc(userCollection(userId, this.COLLECTION), {
        ...productData,
        createdAt: now,
        updatedAt: now,
      });

      refreshBus.emit('products', 'add');
      refreshBus.emit('dashboard', 'addProduct');
      return docRef.id;
    } catch (error: any) {
      throw new Error(error.message || 'Failed to add product');
    }
  }

  /**
   * Update an existing product
   */
  static async update(
    userId: string,
    id: string,
    productData: Partial<Omit<Product, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      await updateDoc(docRef, {
        ...productData,
        updatedAt: Timestamp.now(),
      });

      refreshBus.emit('products', 'update');
      refreshBus.emit('dashboard', 'updateProduct');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to update product');
    }
  }

  /**
   * Delete a product
   */
  static async delete(userId: string, id: string): Promise<void> {
    try {
      const docRef = userDoc(userId, this.COLLECTION, id);
      await deleteDoc(docRef);

      refreshBus.emit('products', 'delete');
      refreshBus.emit('dashboard', 'deleteProduct');
    } catch (error: any) {
      throw new Error(error.message || 'Failed to delete product');
    }
  }
}

export default ProductService;

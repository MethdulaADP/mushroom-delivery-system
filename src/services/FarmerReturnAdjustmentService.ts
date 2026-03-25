import {
	addDoc,
	getDocs,
	orderBy,
	query,
	Timestamp,
} from 'firebase/firestore';
import { getDocsWithFallback } from './firestoreQueryHelper';
import { FarmerReturnAdjustment } from '../types';
import { sanitizeForFirestore } from './firestoreSanitize';
import { refreshBus } from './RefreshBus';
import { userCollection } from './userScopedFirestore';

class FarmerReturnAdjustmentService {
	private collectionName = 'farmerReturnAdjustments';

	private getDocsForQuery(queryRef: any, options?: { source?: 'server' }) {
		// Use graceful fallback: try server first, fall back to cache if offline
		return getDocsWithFallback(queryRef, options?.source === 'server');
	}

	async getAll(userId: string, options?: { source?: 'server' }): Promise<FarmerReturnAdjustment[]> {
		const q = query(userCollection(userId, this.collectionName), orderBy('adjustmentDate', 'desc'));
		const snap = await this.getDocsForQuery(q, options);
		return snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }) as FarmerReturnAdjustment);
	}

	async createReturnAdjustment(
		userId: string,
		adjustment: Omit<FarmerReturnAdjustment, 'id' | 'createdAt' | 'updatedAt'>
	): Promise<string> {
		const payload = sanitizeForFirestore({
			...adjustment,
			adjustmentDate: adjustment.adjustmentDate || Timestamp.now(),
			createdAt: Timestamp.now(),
		});

		const ref = await addDoc(userCollection(userId, this.collectionName), payload);

		refreshBus.emit('farmers', 'returnAdjustment');
		refreshBus.emit('dashboard', 'returnAdjustment');
		refreshBus.emit('all', 'returnAdjustment');
		return ref.id;
	}
}

export default new FarmerReturnAdjustmentService();

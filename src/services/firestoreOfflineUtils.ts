import { onSnapshotsInSync, enableNetwork, disableNetwork } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Firestore Offline/Sync Utilities
 * 
 * These utilities help manage and monitor Firestore's offline capabilities.
 */

/**
 * Listen for when all pending writes have been synchronized.
 * Useful for showing a "syncing" indicator in the UI.
 * 
 * @param onSync - Callback fired when snapshots are in sync
 * @returns Unsubscribe function
 * 
 * @example
 * useEffect(() => {
 *   const unsubscribe = onSyncComplete(() => {
 *     console.log('All data synced!');
 *   });
 *   return unsubscribe;
 * }, []);
 */
export function onSyncComplete(onSync: () => void) {
  return onSnapshotsInSync(db, onSync);
}

/**
 * Manually disable network access (force offline mode).
 * Useful for testing offline behavior.
 * 
 * @example
 * await goOffline(); // App now works in offline mode
 */
export async function goOffline() {
  await disableNetwork(db);
  console.log('[Firestore] Network disabled - operating in offline mode');
}

/**
 * Re-enable network access after going offline.
 * Pending writes will automatically sync.
 * 
 * @example
 * await goOnline(); // Pending writes will sync
 */
export async function goOnline() {
  await enableNetwork(db);
  console.log('[Firestore] Network enabled - syncing pending writes');
}

/**
 * Check if a document snapshot came from cache or server.
 * 
 * @param snapshot - Firestore document or query snapshot
 * @returns true if data came from local cache
 * 
 * @example
 * const snapshot = await getDocs(query);
 * if (isFromCache(snapshot)) {
 *   console.log('Data loaded from offline cache');
 * }
 */
export function isFromCache(snapshot: { metadata: { fromCache: boolean } }): boolean {
  return snapshot.metadata.fromCache;
}

/**
 * Check if a document has pending writes (not yet synced to server).
 * 
 * @param snapshot - Firestore document snapshot
 * @returns true if document has unsynced changes
 * 
 * @example
 * if (hasPendingWrites(docSnapshot)) {
 *   // Show "saving..." indicator
 * }
 */
export function hasPendingWrites(snapshot: { metadata: { hasPendingWrites: boolean } }): boolean {
  return snapshot.metadata.hasPendingWrites;
}

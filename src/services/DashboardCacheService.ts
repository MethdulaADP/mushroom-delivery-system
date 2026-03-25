/**
 * DashboardCacheService
 *
 * WHY THIS EXISTS
 * ─────────────────────────────────────────────────────────────────────────────
 * The dashboard currently fetches 12 full Firestore collections on every screen
 * focus, then computes aggregates client-side. With thousands of documents this
 * takes 3–10 seconds on a typical 4G connection, showing a blank loading spinner.
 *
 * This service implements a "stale-while-revalidate" pattern:
 *   1. On screen open  → load cached snapshot from AsyncStorage immediately
 *                        (< 50 ms, always available offline).
 *   2. In background   → fetch fresh data from Firestore.
 *   3. On fetch done   → update the cache and re-render with fresh values.
 *
 * This means the user sees real numbers instantly on every navigation, even if
 * those numbers are up to ~1 minute old. The fresh fetch updates them silently.
 *
 * CACHE INVALIDATION
 * ─────────────────────────────────────────────────────────────────────────────
 * • The cache is per-user (keyed by userId) — multi-account safe.
 * • The cache is invalidated (cleared) whenever a manual pull-to-refresh is done.
 * • The cache auto-expires after MAX_AGE_MS (default 10 minutes) so stale data
 *   is never shown after a very long app background session.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface DashboardSnapshot {
  /** ISO timestamp of when this snapshot was written */
  savedAt: string;

  todayBoughtQtyText: string;
  todayBoughtAmount: number;
  pendingFarmerAmount: number;
  pendingFarmerCount: number;
  todaySoldAmount: number;
  todayCollectedAmount: number;
  pendingShopsAmount: number;
  todayPacketsSold: number;
  todayPacketsReturned: number;

  stockRows: Array<{
    productId: string;
    productName: string;
    unit: string;
    quantity: number;
  }>;

  shopPendingRows: Array<{
    shopId: string;
    shopName: string;
    pendingAmount: number;
    daysOverdue: number;
  }>;
}

// ─── Constants ───────────────────────────────────────────────────────────────

/** Cache expires after 10 minutes. After this the stale data is not shown. */
const MAX_AGE_MS = 10 * 60 * 1000;

const cacheKey = (userId: string) => `@dashboard:snapshot:${userId}`;

// ─── Service ─────────────────────────────────────────────────────────────────

export const DashboardCacheService = {
  /**
   * Load a snapshot for the given user.
   * Returns null if nothing is cached or the cache has expired.
   */
  async load(userId: string): Promise<DashboardSnapshot | null> {
    try {
      if (!userId) return null;
      const raw = await AsyncStorage.getItem(cacheKey(userId));
      if (!raw) return null;

      const snapshot: DashboardSnapshot = JSON.parse(raw);

      // Expire stale snapshots
      const age = Date.now() - new Date(snapshot.savedAt).getTime();
      if (age > MAX_AGE_MS) {
        await AsyncStorage.removeItem(cacheKey(userId));
        return null;
      }

      return snapshot;
    } catch {
      return null; // corrupt data — silently ignore
    }
  },

  /**
   * Write a new snapshot for the given user.
   * Call this after a successful Firestore load completes.
   */
  async save(userId: string, snapshot: Omit<DashboardSnapshot, 'savedAt'>): Promise<void> {
    try {
      if (!userId) return;
      const full: DashboardSnapshot = { ...snapshot, savedAt: new Date().toISOString() };
      await AsyncStorage.setItem(cacheKey(userId), JSON.stringify(full));
    } catch {
      // Silently ignore — cache failure must never crash the app
    }
  },

  /**
   * Delete the stored snapshot for a user.
   * Call this on manual pull-to-refresh so stale data is not shown before
   * the fresh fetch completes.
   */
  async clear(userId: string): Promise<void> {
    try {
      if (!userId) return;
      await AsyncStorage.removeItem(cacheKey(userId));
    } catch {
      // ignore
    }
  },
};

import { getDocs, getDocsFromServer, Query, DocumentData } from 'firebase/firestore';

export type FetchSource = 'server' | 'cache' | 'default';

export interface FetchResult<T> {
  data: T;
  fromCache: boolean;
}

/** Default timeout for server queries (10 seconds) */
const SERVER_QUERY_TIMEOUT_MS = 10000;

/**
 * Creates a promise that rejects after a specified timeout.
 */
function createTimeoutPromise(ms: number): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error(`Query timed out after ${ms}ms`));
    }, ms);
  });
}

/**
 * Wraps a promise with a timeout. If the promise doesn't resolve
 * within the specified time, it rejects with a timeout error.
 */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, createTimeoutPromise(ms)]);
}

/**
 * Fetches documents with graceful fallback to cache if server fetch fails.
 * 
 * This solves the "Failed to get documents from server" error that occurs when:
 * - Device has poor/intermittent connectivity
 * - Network timeouts occur
 * - User is temporarily offline
 * - Firestore query hangs due to missing indexes
 * 
 * @param queryRef - The Firestore query to execute
 * @param preferServer - If true, tries server first, then falls back to cache on failure
 * @param timeoutMs - Maximum time to wait for server response (default: 10 seconds)
 * @returns The query snapshot
 */
export async function getDocsWithFallback<T = DocumentData>(
  queryRef: Query<T>,
  preferServer: boolean = true,
  timeoutMs: number = SERVER_QUERY_TIMEOUT_MS
) {
  if (!preferServer) {
    // Just use default behavior (cache-first with network sync)
    return getDocs(queryRef);
  }

  try {
    // Try to fetch from server first for fresh data, with timeout protection
    return await withTimeout(getDocsFromServer(queryRef), timeoutMs);
  } catch (error: any) {
    // Check if it's a network/offline/timeout error
    const errorMessage = error?.message || '';
    const isNetworkOrTimeoutError = 
      errorMessage.includes('Failed to get documents from server') ||
      errorMessage.includes('offline') ||
      errorMessage.includes('network') ||
      errorMessage.includes('unavailable') ||
      errorMessage.includes('timed out') ||
      errorMessage.includes('timeout') ||
      error?.code === 'unavailable' ||
      error?.code === 'failed-precondition';

    if (isNetworkOrTimeoutError) {
      // Gracefully fall back to cache
      console.warn('[Firestore] Server fetch failed or timed out, falling back to cache:', errorMessage);
      return getDocs(queryRef);
    }

    // Re-throw other errors (auth errors, permission errors, etc.)
    throw error;
  }
}

/**
 * Helper to determine if we should prefer server based on options.
 * Use this in service methods to maintain backward compatibility.
 */
export function shouldPreferServer(options?: { source?: 'server' }): boolean {
  return options?.source === 'server';
}

export type RefreshTopic =
  | 'deliveries'
  | 'payments'
  | 'shops'
  | 'products'
  | 'farmers'
  | 'dashboard'
  | 'all';

export type RefreshEvent = {
  topic: RefreshTopic;
  reason?: string;
  at: number;
};

type Listener = (event: RefreshEvent) => void;

/**
 * A tiny in-memory event bus used to invalidate UI state after Firestore writes.
 *
 * Why this exists:
 * - Real-time listeners can be unreliable in some release builds / network conditions.
 * - Some screens still use one-shot fetches.
 * - After ANY mutation we want a deterministic "refresh" trigger.
 */
class RefreshBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(topic: RefreshTopic, reason?: string): void {
    const event: RefreshEvent = { topic, reason, at: Date.now() };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        // Never let a bad listener break refresh propagation.
        console.warn('RefreshBus listener error', error);
      }
    }
  }
}

export const refreshBus = new RefreshBus();

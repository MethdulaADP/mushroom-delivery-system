/**
 * PrintQueue — Sequential Bluetooth print job executor.
 *
 * WHY THIS IS REQUIRED
 * ─────────────────────────────────────────────────────────────────────────────
 * Bluetooth SPP (Serial Port Profile) is a raw byte stream. The printer has no
 * concept of "job boundaries" at the transport level. If two ESC/POS byte
 * sequences arrive while the printer is still executing the first (e.g. during
 * paper-cut motor movement), the second sequence is prepended into the active
 * job's output buffer — causing merged bills, garbled text, or a stall.
 *
 * This queue guarantees:
 *   1. Only one print job is active at any moment.
 *   2. A configurable POST_JOB_DELAY_MS pause follows every job so the printer
 *      physically completes its cut cycle before the next job's bytes are sent.
 *   3. Errors in one job do not prevent subsequent jobs from running.
 *   4. Callers await individually — each gets its own resolved/rejected promise.
 *
 * TUNING POST_JOB_DELAY_MS
 * ─────────────────────────────────────────────────────────────────────────────
 * • 800 ms  : minimum safe value for partial-cut (GS V 1) printers.
 * • 1200 ms : recommended default for full-cut (GS V 0 / GS V 66) printers.
 * • 1800 ms : use if the printer still merges bills at 1200 ms.
 * • Your printer uses GS V 66 0 (partial cut). 1200 ms is the safe default.
 */

type PrintJob = () => Promise<void>;

interface QueueEntry {
  job: PrintJob;
  resolve: () => void;
  reject: (error: unknown) => void;
  label: string; // for debug logging
}

class PrintQueue {
  /**
   * Milliseconds to wait after a job finishes before starting the next.
   * Covers the physical paper-cut cycle of most 58mm thermal printers.
   */
  static POST_JOB_DELAY_MS = 1200;

  private _queue: QueueEntry[] = [];
  private _running = false;

  /**
   * Add a print job to the queue. Returns a Promise that resolves when the
   * job completes, or rejects if the job throws.
   *
   * @param job   Async function that performs the actual print operation.
   * @param label Human-readable label used in debug logs.
   */
  enqueue(job: PrintJob, label = 'PrintJob'): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this._queue.push({ job, resolve, reject, label });
      if (!this._running) {
        this._processNext();
      }
    });
  }

  /** Number of jobs waiting (excludes the currently executing job). */
  get pendingCount(): number {
    return this._queue.length;
  }

  /** Whether a job is currently executing. */
  get isRunning(): boolean {
    return this._running;
  }

  /**
   * Discard all waiting jobs (the currently executing job is not affected).
   * Each discarded job's promise rejects with a cancellation error.
   */
  clearPending(): void {
    const dropped = this._queue.splice(0);
    for (const entry of dropped) {
      entry.reject(new Error(`PrintQueue: job "${entry.label}" was cancelled`));
    }
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  private async _processNext(): Promise<void> {
    const entry = this._queue.shift();
    if (!entry) {
      this._running = false;
      return;
    }

    this._running = true;

    try {
      await entry.job();
      entry.resolve();
    } catch (err) {
      // Surface the error to the specific caller; other queued jobs still run.
      entry.reject(err);
    } finally {
      // Always delay before the next job — even on error — so the printer
      // has time to finish any in-progress cut or reset cycle.
      await this._delay(PrintQueue.POST_JOB_DELAY_MS);
      // Do not await — tail-recursive, runs _processNext on its own micro-tick.
      this._processNext();
    }
  }

  private _delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Global singleton queue. All print operations in the app share this queue
 * so that prints triggered from different screens still serialize correctly.
 */
export const printQueue = new PrintQueue();

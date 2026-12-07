import { Logger } from '@nestjs/common';

/**
 * Minimal in-process work queue: concurrency limit, de-duplication by key,
 * and delayed jobs. It holds no state worth keeping: every job's durable state
 * lives in a database row, and services re-enqueue pending rows on boot. That
 * split is what makes a crash survivable without Redis.
 */
export class TaskQueue {
  private readonly logger: Logger;
  private readonly pending: { key: string; run: () => Promise<void> }[] = [];
  private readonly queued = new Set<string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly inFlight = new Set<Promise<void>>();
  private active = 0;
  private stopped = false;

  constructor(
    name: string,
    private readonly concurrency: number,
  ) {
    this.logger = new Logger(`TaskQueue:${name}`);
  }

  /** Queue `run` under `key`. A key already queued or scheduled (not yet started) is ignored. */
  enqueue(key: string, run: () => Promise<void>, delayMs = 0) {
    if (this.stopped || this.queued.has(key)) return;
    this.queued.add(key);
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        this.timers.delete(key);
        this.pending.push({ key, run });
        this.pump();
      }, delayMs);
      timer.unref?.();
      this.timers.set(key, timer);
      return;
    }
    this.pending.push({ key, run });
    this.pump();
  }

  private pump() {
    while (!this.stopped && this.active < this.concurrency && this.pending.length) {
      const job = this.pending.shift()!;
      // Release the key when the job STARTS, so a running job may re-queue
      // itself (retries). Double execution is prevented by the row claim.
      this.queued.delete(job.key);
      this.active++;
      const p = job
        .run()
        .catch((err) => this.logger.error(`job ${job.key} crashed: ${String(err)}`))
        .finally(() => {
          this.active--;
          this.inFlight.delete(p);
          this.pump();
        });
      this.inFlight.add(p);
    }
  }

  /** Wait until nothing is running or waiting to run (timers excluded). Used by tests. */
  async drain() {
    while (this.inFlight.size || this.pending.length) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  async stop() {
    this.stopped = true;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    await Promise.allSettled([...this.inFlight]);
  }
}

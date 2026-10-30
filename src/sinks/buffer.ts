import type { AuditEvent } from '../audit/types.js';
import type { AuditSink, SinkFailureMode } from './types.js';

/**
 * Non-blocking bounded buffer in front of a sink.
 * emit() enqueues and returns immediately; a single worker drains the queue.
 */
export class BufferedSink implements AuditSink {
  readonly name: string;
  private readonly queue: AuditEvent[] = [];
  private pumping = false;
  private closed = false;
  private readonly pendingFlush: Array<{
    resolve: () => void;
    reject: (err: Error) => void;
  }> = [];
  private lastError: Error | null = null;

  constructor(
    private readonly inner: AuditSink,
    private readonly bufferSize: number,
    private readonly failureMode: SinkFailureMode,
  ) {
    this.name = `buffered:${inner.name}`;
  }

  async emit(event: AuditEvent): Promise<void> {
    if (this.closed) {
      if (this.failureMode === 'fail-closed') {
        throw new Error(`Sink ${this.name} is closed`);
      }
      return;
    }
    if (this.queue.length >= this.bufferSize) {
      if (this.failureMode === 'fail-closed') {
        throw new Error(
          `Audit sink buffer full (${this.bufferSize}) for ${this.inner.name}`,
        );
      }
      // fail-open: drop oldest
      this.queue.shift();
    }
    this.queue.push(event);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length > 0) {
        const event = this.queue.shift()!;
        try {
          await this.inner.emit(event);
          this.lastError = null;
        } catch (err) {
          this.lastError =
            err instanceof Error ? err : new Error(String(err));
          if (this.failureMode === 'fail-closed') {
            // Re-queue at front so flush/close can surface the error
            this.queue.unshift(event);
            break;
          }
          // fail-open: drop this event and continue
        }
      }
    } finally {
      this.pumping = false;
      if (this.queue.length === 0 || this.failureMode === 'fail-closed') {
        const waiters = this.pendingFlush.splice(0);
        for (const w of waiters) {
          if (this.lastError && this.failureMode === 'fail-closed') {
            w.reject(this.lastError);
          } else {
            w.resolve();
          }
        }
      }
      if (this.queue.length > 0 && !this.closed && this.failureMode === 'fail-open') {
        void this.pump();
      }
    }
  }

  async flush(): Promise<void> {
    if (this.queue.length === 0 && !this.pumping) {
      if (this.inner.flush) await this.inner.flush();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      this.pendingFlush.push({ resolve, reject });
      void this.pump();
    });
    if (this.inner.flush) await this.inner.flush();
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.flush().catch(() => undefined);
    if (this.inner.close) await this.inner.close();
  }
}

import type { AuditEvent } from '../audit/types.js';
import { BufferedSink } from './buffer.js';
import type { AuditSink, SinkFailureMode } from './types.js';

export interface AuditEmitterOptions {
  sinks: AuditSink[];
  bufferSize?: number;
  failureMode?: SinkFailureMode;
}

/** Fan-out emitter with per-sink bounded buffers. */
export class AuditEmitter {
  private readonly sinks: BufferedSink[];
  private readonly failureMode: SinkFailureMode;

  constructor(opts: AuditEmitterOptions) {
    this.failureMode = opts.failureMode ?? 'fail-open';
    const bufferSize = opts.bufferSize ?? 1000;
    this.sinks = opts.sinks.map(
      (s) => new BufferedSink(s, bufferSize, this.failureMode),
    );
  }

  /** Non-blocking fan-out. Under fail-open, sink errors are swallowed after buffer handling. */
  emit(event: AuditEvent): void {
    for (const sink of this.sinks) {
      void sink.emit(event).catch((err) => {
        if (this.failureMode === 'fail-closed') {
          console.error(`[audit] fail-closed sink error (${sink.name}):`, err);
        }
      });
    }
  }

  async emitAwait(event: AuditEvent): Promise<void> {
    const results = await Promise.allSettled(this.sinks.map((s) => s.emit(event)));
    if (this.failureMode === 'fail-closed') {
      const rejected = results.find((r) => r.status === 'rejected');
      if (rejected && rejected.status === 'rejected') {
        throw rejected.reason;
      }
    }
  }

  async flush(): Promise<void> {
    await Promise.all(this.sinks.map((s) => s.flush()));
  }

  async close(): Promise<void> {
    await Promise.all(this.sinks.map((s) => s.close()));
  }
}

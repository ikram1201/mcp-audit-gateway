import type { AuditEvent } from '../audit/types.js';

export type SinkFailureMode = 'fail-open' | 'fail-closed';

export interface AuditSink {
  readonly name: string;
  emit(event: AuditEvent): Promise<void>;
  flush?(): Promise<void>;
  close?(): Promise<void>;
}

export interface SinkRuntimeOptions {
  /** Max events buffered in memory before drop (fail-open) or reject (fail-closed). */
  bufferSize: number;
  failureMode: SinkFailureMode;
}

import type { AuditEvent } from '../audit/types.js';
import type { AuditSink } from './types.js';

export class StdoutJsonlSink implements AuditSink {
  readonly name = 'stdout-jsonl';

  async emit(event: AuditEvent): Promise<void> {
    process.stdout.write(`${JSON.stringify(event)}\n`);
  }
}

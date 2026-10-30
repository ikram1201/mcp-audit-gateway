import type { AuditEvent } from '../audit/types.js';
import type { AuditSink } from './types.js';

export interface SplunkHecSinkOptions {
  url: string;
  token: string;
  index?: string;
  source?: string;
  sourcetype?: string;
  timeoutMs?: number;
}

/** Splunk HTTP Event Collector sink. */
export class SplunkHecSink implements AuditSink {
  readonly name = 'splunk-hec';
  private readonly url: string;
  private readonly token: string;
  private readonly index?: string;
  private readonly source?: string;
  private readonly sourcetype: string;
  private readonly timeoutMs: number;

  constructor(opts: SplunkHecSinkOptions) {
    this.url = opts.url.replace(/\/$/, '');
    this.token = opts.token;
    this.index = opts.index;
    this.source = opts.source;
    this.sourcetype = opts.sourcetype ?? 'mcp:audit:tool_invocation';
    this.timeoutMs = opts.timeoutMs ?? 5_000;
  }

  async emit(event: AuditEvent): Promise<void> {
    const payload: Record<string, unknown> = {
      event,
      sourcetype: this.sourcetype,
      time: Math.floor(Date.parse(event.time) / 1000),
    };
    if (this.index) payload.index = this.index;
    if (this.source) payload.source = this.source;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.url}/services/collector`, {
        method: 'POST',
        headers: {
          Authorization: `Splunk ${this.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Splunk HEC HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

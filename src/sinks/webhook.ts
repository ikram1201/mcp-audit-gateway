import type { AuditEvent } from '../audit/types.js';
import type { AuditSink } from './types.js';

export interface WebhookSinkOptions {
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export class WebhookSink implements AuditSink {
  readonly name = 'http-webhook';
  private readonly url: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;

  constructor(opts: WebhookSinkOptions) {
    this.url = opts.url;
    this.headers = {
      'content-type': 'application/json',
      ...(opts.headers ?? {}),
    };
    this.timeoutMs = opts.timeoutMs ?? 5_000;
  }

  async emit(event: AuditEvent): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(event),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Webhook sink HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

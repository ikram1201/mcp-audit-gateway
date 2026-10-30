import type { IncomingMessage } from 'node:http';
import type { IdentityConfig } from '../config/types.js';

export interface ClientIdentity {
  clientId: string;
  clientName?: string | null;
  clientVersion?: string | null;
  principal?: string | null;
}

export function resolveIdentity(
  req: IncomingMessage | undefined,
  config: IdentityConfig | undefined,
  initializeClientInfo?: { name?: string; version?: string },
): ClientIdentity {
  const headerName = (config?.clientIdHeader ?? 'x-mcp-client-id').toLowerCase();
  let clientId: string | undefined;
  if (req?.headers) {
    const raw = req.headers[headerName];
    if (typeof raw === 'string' && raw.trim()) clientId = raw.trim();
    else if (Array.isArray(raw) && raw[0]) clientId = raw[0].trim();
  }
  if (!clientId) {
    clientId = config?.defaultClientId ?? 'anonymous';
  }
  return {
    clientId,
    clientName: initializeClientInfo?.name ?? null,
    clientVersion: initializeClientInfo?.version ?? null,
    principal: null,
  };
}

/** Extract W3C / SEP-414 / SEP-2817-style correlation from request params._meta */
export function extractCorrelation(meta: unknown): {
  traceparent?: string | null;
  tracestate?: string | null;
  turn_id?: string | null;
  request_id?: string | null;
} {
  if (!meta || typeof meta !== 'object') {
    return {
      traceparent: null,
      tracestate: null,
      turn_id: null,
      request_id: null,
    };
  }
  const m = meta as Record<string, unknown>;
  const ai =
    m['aiInvocation'] && typeof m['aiInvocation'] === 'object'
      ? (m['aiInvocation'] as Record<string, unknown>)
      : null;
  return {
    traceparent: typeof m.traceparent === 'string' ? m.traceparent : null,
    tracestate: typeof m.tracestate === 'string' ? m.tracestate : null,
    turn_id:
      typeof ai?.turnId === 'string'
        ? ai.turnId
        : typeof m.turnId === 'string'
          ? m.turnId
          : typeof m['io.integrationmcp/turn_id'] === 'string'
            ? (m['io.integrationmcp/turn_id'] as string)
            : null,
    request_id: typeof m.requestId === 'string' ? m.requestId : null,
  };
}

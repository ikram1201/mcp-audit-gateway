/** CloudEvents 1.0 + MCP tool-invocation audit record (extension io.integrationmcp/audit-event). */

export const EXTENSION_ID = 'io.integrationmcp/audit-event' as const;
export const EXTENSION_VERSION = '1.0.0' as const;
export const EVENT_TYPE = 'io.integrationmcp.audit.tool_invocation.v1' as const;
export const CLOUDEVENTS_SPEC = '1.0' as const;

export type AuditOutcome = 'completed' | 'denied' | 'failed';
export type PolicyDecision = 'allow' | 'deny';
export type RedactionMode = 'none' | 'sha256' | 'allowlist';
export type UpstreamTransport = 'stdio' | 'streamable-http' | 'sse' | 'unknown';

export interface RedactedPayload {
  mode: RedactionMode;
  digest?: string | null;
  fields?: Record<string, unknown> | null;
  omitted?: boolean;
}

export interface AuditEventData {
  extension: {
    id: typeof EXTENSION_ID;
    version: typeof EXTENSION_VERSION;
  };
  actor: {
    client_id: string;
    client_name?: string | null;
    client_version?: string | null;
    principal?: string | null;
  };
  session: {
    id: string;
  };
  server: {
    name: string;
    version?: string | null;
    transport?: UpstreamTransport;
  };
  tool: {
    name: string;
  };
  outcome: AuditOutcome;
  policy: {
    decision: PolicyDecision;
    rule_id?: string | null;
    reason?: string | null;
  };
  duration_ms: number;
  error?: {
    code?: string | number | null;
    message: string;
    retriable?: boolean | null;
  } | null;
  args: RedactedPayload;
  result: RedactedPayload;
  correlation: {
    traceparent?: string | null;
    tracestate?: string | null;
    turn_id?: string | null;
    request_id?: string | null;
  };
}

export interface AuditEvent {
  specversion: typeof CLOUDEVENTS_SPEC;
  id: string;
  source: string;
  type: typeof EVENT_TYPE;
  time: string;
  datacontenttype: 'application/json';
  subject?: string;
  data: AuditEventData;
}

export interface BuildAuditEventInput {
  source: string;
  actor: AuditEventData['actor'];
  sessionId: string;
  server: AuditEventData['server'];
  toolName: string;
  outcome: AuditOutcome;
  policy: AuditEventData['policy'];
  durationMs: number;
  error?: AuditEventData['error'];
  args: RedactedPayload;
  result: RedactedPayload;
  correlation?: AuditEventData['correlation'];
  eventId?: string;
  time?: string;
}

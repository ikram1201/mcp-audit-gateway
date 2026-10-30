import { randomUUID } from 'node:crypto';
import {
  CLOUDEVENTS_SPEC,
  EVENT_TYPE,
  EXTENSION_ID,
  EXTENSION_VERSION,
  type AuditEvent,
  type BuildAuditEventInput,
} from './types.js';

export function buildAuditEvent(input: BuildAuditEventInput): AuditEvent {
  const id = input.eventId ?? randomUUID();
  const time = input.time ?? new Date().toISOString();
  return {
    specversion: CLOUDEVENTS_SPEC,
    id,
    source: input.source,
    type: EVENT_TYPE,
    time,
    datacontenttype: 'application/json',
    subject: input.toolName,
    data: {
      extension: {
        id: EXTENSION_ID,
        version: EXTENSION_VERSION,
      },
      actor: input.actor,
      session: { id: input.sessionId },
      server: input.server,
      tool: { name: input.toolName },
      outcome: input.outcome,
      policy: input.policy,
      duration_ms: Math.max(0, Math.round(input.durationMs)),
      error: input.error ?? null,
      args: input.args,
      result: input.result,
      correlation: {
        traceparent: input.correlation?.traceparent ?? null,
        tracestate: input.correlation?.tracestate ?? null,
        turn_id: input.correlation?.turn_id ?? null,
        request_id: input.correlation?.request_id ?? null,
      },
    },
  };
}

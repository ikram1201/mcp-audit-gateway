import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAuditEvent } from '../../src/audit/build.js';
import { validateAuditEvent } from '../../src/audit/validate.js';
import { redactPayload } from '../../src/audit/redact.js';

describe('audit event schema', () => {
  it('loads draft 2020-12 schema', () => {
    const schema = JSON.parse(
      readFileSync(new URL('../../schema/audit-event-v1.json', import.meta.url), 'utf8'),
    );
    expect(schema.$schema).toContain('2020-12');
    expect(schema.properties.type.const).toBe(
      'io.integrationmcp.audit.tool_invocation.v1',
    );
  });

  it('validates a built completed event', () => {
    const event = buildAuditEvent({
      source: 'urn:test',
      actor: { client_id: 'c1' },
      sessionId: 's1',
      server: { name: 'srv', version: '1', transport: 'stdio' },
      toolName: 'echo',
      outcome: 'completed',
      policy: { decision: 'allow', rule_id: 'r1', reason: 'ok' },
      durationMs: 5,
      args: redactPayload({ message: 'hi' }, { mode: 'sha256' }),
      result: redactPayload({ content: [] }, { mode: 'none' }),
      correlation: {
        traceparent: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
        turn_id: 't1',
      },
    });
    const { valid, errors } = validateAuditEvent(event);
    expect(valid, JSON.stringify(errors)).toBe(true);
  });

  it('rejects missing required fields', () => {
    const { valid } = validateAuditEvent({ specversion: '1.0' });
    expect(valid).toBe(false);
  });
});

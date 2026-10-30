import { describe, expect, it } from 'vitest';
import { redactPayload } from '../../src/audit/redact.js';

describe('redactPayload', () => {
  it('omits content in none mode', () => {
    const r = redactPayload({ ssn: '123' }, { mode: 'none' });
    expect(r.mode).toBe('none');
    expect(r.omitted).toBe(true);
    expect(r.digest).toBeNull();
    expect(r.fields).toBeNull();
  });

  it('produces stable sha256 digests', () => {
    const a = redactPayload({ b: 1, a: 2 }, { mode: 'sha256' });
    const b = redactPayload({ a: 2, b: 1 }, { mode: 'sha256' });
    expect(a.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(a.digest).toBe(b.digest);
  });

  it('keeps only allowlisted fields', () => {
    const r = redactPayload(
      { customer_id: 'c1', ssn: '999', api_key: 'k' },
      { mode: 'allowlist', allowlist: ['customer_id'] },
    );
    expect(r.fields).toEqual({ customer_id: 'c1' });
  });
});

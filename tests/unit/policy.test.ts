import { describe, expect, it } from 'vitest';
import { PolicyEngine } from '../../src/policy/engine.js';

describe('PolicyEngine', () => {
  const engine = new PolicyEngine({
    defaultEffect: 'deny',
    rules: [
      { id: 'r1', client: 'alice', tool: 'echo', effect: 'allow' },
      { id: 'r2', client: '*', tool: 'admin_*', effect: 'deny', reason: 'no admin' },
      { id: 'r3', client: 'bob', tool: '*', effect: 'allow' },
    ],
  });

  it('allows matching client+tool', () => {
    expect(engine.evaluate('alice', 'echo').decision).toBe('allow');
  });

  it('denies by default', () => {
    const d = engine.evaluate('alice', 'secret_lookup');
    expect(d.decision).toBe('deny');
    expect(d.ruleId).toBeNull();
  });

  it('matches tool prefix globs', () => {
    const d = engine.evaluate('anyone', 'admin_wipe');
    expect(d.decision).toBe('deny');
    expect(d.ruleId).toBe('r2');
  });

  it('filters tool lists', () => {
    const tools = [{ name: 'echo' }, { name: 'admin_wipe' }, { name: 'x' }];
    expect(engine.filterTools('alice', tools).map((t) => t.name)).toEqual(['echo']);
    expect(engine.filterTools('bob', tools).map((t) => t.name)).toEqual([
      'echo',
      'x',
    ]);
  });
});

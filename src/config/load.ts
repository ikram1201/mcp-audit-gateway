import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { ControlPlaneConfig } from './types.js';

export function loadConfig(path: string): ControlPlaneConfig {
  const raw = readFileSync(path, 'utf8');
  const doc = parseYaml(raw) as ControlPlaneConfig;
  if (!doc || typeof doc !== 'object') {
    throw new Error(`Invalid config at ${path}`);
  }
  if (!doc.upstream) {
    throw new Error('Config missing required "upstream" section');
  }
  if (!doc.policy) {
    throw new Error('Config missing required "policy" section');
  }
  if (!doc.policy.rules) {
    doc.policy.rules = [];
  }
  if (!doc.policy.defaultEffect) {
    doc.policy.defaultEffect = 'deny';
  }
  return doc;
}

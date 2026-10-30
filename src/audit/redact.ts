import { createHash } from 'node:crypto';
import type { RedactedPayload, RedactionMode } from './types.js';

export interface RedactionConfig {
  /** Default never raw: none | sha256 | allowlist */
  mode: RedactionMode;
  /** Dot-paths or top-level keys retained when mode is allowlist */
  allowlist?: string[];
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function sha256Digest(value: unknown): string {
  const hex = createHash('sha256').update(stableStringify(value)).digest('hex');
  return `sha256:${hex}`;
}

function pickAllowlisted(
  value: unknown,
  allowlist: string[],
): Record<string, unknown> | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of allowlist) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      out[key] = obj[key];
    }
  }
  return out;
}

/** Redact tool args or result. Default policy is never emit raw payloads. */
export function redactPayload(
  value: unknown,
  config: RedactionConfig,
): RedactedPayload {
  const mode = config.mode ?? 'none';
  if (value === undefined) {
    return { mode, omitted: true, digest: null, fields: null };
  }
  switch (mode) {
    case 'none':
      return { mode: 'none', omitted: true, digest: null, fields: null };
    case 'sha256':
      return {
        mode: 'sha256',
        digest: sha256Digest(value),
        fields: null,
        omitted: false,
      };
    case 'allowlist':
      return {
        mode: 'allowlist',
        digest: null,
        fields: pickAllowlisted(value, config.allowlist ?? []),
        omitted: false,
      };
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
}

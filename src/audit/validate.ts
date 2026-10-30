import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js';
import type { AuditEvent } from './types.js';

const require = createRequire(import.meta.url);
// ajv-formats is CJS; load via createRequire for reliable default export under NodeNext.
const addFormats = require('ajv-formats') as (
  ajv: Ajv2020,
  opts?: unknown,
) => Ajv2020;

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadSchema(): object {
  const candidates = [
    join(__dirname, '../../schema/audit-event-v1.json'),
    join(process.cwd(), 'schema/audit-event-v1.json'),
  ];
  for (const path of candidates) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as object;
    } catch {
      // try next
    }
  }
  throw new Error('Could not locate schema/audit-event-v1.json');
}

let validator: ((data: unknown) => boolean) | undefined;
let ajvErrors: ErrorObject[] | null | undefined;

export function getAuditEventValidator(): (data: unknown) => boolean {
  if (!validator) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const schema = loadSchema();
    const validate = ajv.compile(schema);
    validator = (data: unknown) => {
      const ok = validate(data) as boolean;
      ajvErrors = validate.errors;
      return ok;
    };
  }
  return validator;
}

export function validateAuditEvent(event: unknown): {
  valid: boolean;
  errors: unknown;
} {
  const ok = getAuditEventValidator()(event);
  return { valid: ok, errors: ok ? null : ajvErrors };
}

export function assertValidAuditEvent(event: AuditEvent): void {
  const { valid, errors } = validateAuditEvent(event);
  if (!valid) {
    throw new Error(`Audit event failed schema validation: ${JSON.stringify(errors)}`);
  }
}

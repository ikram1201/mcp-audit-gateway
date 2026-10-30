# Contributing

Thanks for helping improve **Integration MCP Control Plane**.

## Development

```bash
npm install
npm run typecheck
npm test
npm run lint
```

## Guidelines

1. Keep audit events conforming to `schema/audit-event-v1.json` (draft 2020-12). Add or update Vitest coverage for schema changes.
2. Never emit raw tool arguments or results by default. Redaction modes are `none`, `sha256`, and `allowlist` only.
3. Sinks must be non-blocking with a bounded buffer. Document fail-open vs fail-closed behavior when you change emitter semantics.
4. Spec language in `docs/audit-event-spec.md` uses RFC 2119 keywords (MUST / SHOULD / MAY).
5. This project is the reference implementation for the proposed MCP Extensions Track SEP `io.integrationmcp/audit-event`. Design changes that affect the wire format should update the schema, the spec doc, examples, and tests in the same change.

## Pull requests

- Include tests for new behavior.
- Run `npm test` and `npm run typecheck` before opening a PR.
- Do not commit secrets, tokens, or real PII in fixtures.

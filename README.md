# Integration MCP Control Plane

**Policy gateway + standardized SIEM-friendly audit events for MCP tool invocations.**

This is the open-source reference implementation for the proposed MCP Extensions Track SEP:

> **Standardized Audit Event Extension for MCP Tool Invocations**  
> Extension id: `io.integrationmcp/audit-event`

It sits between MCP clients and upstream MCP servers, enforces allow/deny tool policy per client identity, and emits a CloudEvents 1.0 audit record for every tool call (`completed`, `denied`, or `failed`).

> SEP-414 covers **tracing** via `_meta.traceparent`. SEP-2577 deprecated MCP Logging. This project fills the **audit / accountability** gap.

## Features

- Proxies MCP `tools/list` and `tools/call` (other methods can be extended)
- Client-facing **Streamable HTTP**; upstream **stdio** or **Streamable HTTP**
- YAML allow/deny policy with `*` and prefix globs
- Audit events validated against JSON Schema draft 2020-12
- Redaction modes: `none` (default-safe omit), `sha256`, `allowlist` — **never raw by default**
- Correlation: W3C `traceparent` (SEP-414) + optional `turn_id` (SEP-2817-compatible)
- Non-blocking bounded-buffer sinks: stdout JSONL, rotating file, HTTP webhook, Splunk HEC
- Configurable fail-open / fail-closed

## Quick start

```bash
npm install
npm test
npm run demo
```

### Run gateway manually

```bash
# terminal 1 — optional if using stdio upstream via config
npm run demo:gateway   # uses examples/config.demo.yaml

# terminal 2
GATEWAY_URL=http://127.0.0.1:3100/mcp CLIENT_ID=demo-client npm run demo:client
```

Audit JSONL lines are written to stdout and `./tmp/audit.jsonl`.

## Configuration

See [`examples/config.demo.yaml`](examples/config.demo.yaml). Important knobs:

| Key | Meaning |
| --- | --- |
| `identity.clientIdHeader` | Header for client id (default `x-mcp-client-id`) |
| `upstream` | `stdio` command or `streamable-http` URL |
| `policy.rules` | First-match allow/deny rules |
| `audit.redaction.mode` | `none` \| `sha256` \| `allowlist` |
| `audit.sinks` | stdout / file / webhook / splunk |
| `audit.failureMode` | `fail-open` (default) or `fail-closed` |

## Schema & spec

- JSON Schema: [`schema/audit-event-v1.json`](schema/audit-event-v1.json)
- Spec (MUST/SHOULD): [`docs/audit-event-spec.md`](docs/audit-event-spec.md)
- Sample events: [`examples/sample-events/`](examples/sample-events/)

### Example event (shape)

```json
{
  "specversion": "1.0",
  "id": "…",
  "source": "urn:integrationmcp:control-plane:demo",
  "type": "io.integrationmcp.audit.tool_invocation.v1",
  "time": "2026-10-29T18:00:00.000Z",
  "datacontenttype": "application/json",
  "subject": "echo",
  "data": {
    "extension": { "id": "io.integrationmcp/audit-event", "version": "1.0.0" },
    "actor": { "client_id": "demo-client" },
    "session": { "id": "…" },
    "server": { "name": "sample-upstream", "transport": "stdio" },
    "tool": { "name": "echo" },
    "outcome": "completed",
    "policy": { "decision": "allow", "rule_id": "allow-demo-echo" },
    "duration_ms": 12,
    "args": { "mode": "sha256", "digest": "sha256:…" },
    "result": { "mode": "sha256", "digest": "sha256:…" },
    "correlation": {
      "traceparent": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      "turn_id": "turn-demo-1"
    }
  }
}
```

## Demo (Docker)

```bash
docker compose -f demo/docker-compose.yml up --build
```

If Docker is unavailable, `npm run demo` runs the same processes with Node.

## Development

```bash
npm run typecheck
npm run lint
npm test
```

## License

Apache-2.0 © Anonymous Authors

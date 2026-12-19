# Standardized Audit Event Extension for MCP Tool Invocations

**Extension identifier:** `io.integrationmcp/audit-event`  
**Version:** `1.0.0`  
**Status:** Experimental (reference implementation)  
**Envelope:** [CloudEvents 1.0](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md)  
**JSON Schema:** [`schema/audit-event-v1.json`](../schema/audit-event-v1.json) (JSON Schema draft 2020-12)

This document uses RFC 2119 keywords (MUST, SHOULD, MAY).

## 1. Motivation

MCP deployments need a consistent, SIEM-ingestible record of **who invoked which tool, when, with what policy decision, and what happened**. Existing related work does not fill this gap:

- **[SEP-414](https://modelcontextprotocol.io/seps/414-request-meta)** documents W3C `traceparent` / `tracestate` / `baggage` in request `_meta` for **distributed tracing**, not durable audit/accountability records.
- **[SEP-2577](https://modelcontextprotocol.io/seps/2577-deprecate-roots-sampling-and-logging)** deprecated MCP's Logging feature, leaving no purpose-built audit channel in core MCP.
- Client-asserted AI invocation context proposals (e.g. [PR #2817](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2817)) complement this extension via optional `turn_id` correlation; they do not define a server/gateway audit record.

## 2. Extension advertisement

Implementations that emit or consume this extension MUST advertise it using the reverse-DNS identifier `io.integrationmcp/audit-event`.

Per the [MCP Extensions overview](https://modelcontextprotocol.io/extensions/overview):

- On protocol revisions that negotiate extensions during `initialize`, servers SHOULD include:

```json
"capabilities": {
  "extensions": {
    "io.integrationmcp/audit-event": {
      "version": "1.0.0"
    }
  }
}
```

- Extensions are disabled by default for peers that do not opt in; emitting audit records to a configured sink does not require the downstream MCP client to understand the extension. Clients that wish to signal awareness MAY advertise the same extension id in their capabilities.

## 3. Event model

### 3.1 CloudEvents envelope

Each audit record MUST be a CloudEvents 1.0 JSON object with:

| Field | Requirement | Value |
| --- | --- | --- |
| `specversion` | MUST | `"1.0"` |
| `id` | MUST | Unique id (UUID recommended) |
| `source` | MUST | URI identifying the emitting control plane / gateway instance |
| `type` | MUST | `io.integrationmcp.audit.tool_invocation.v1` |
| `time` | MUST | RFC 3339 UTC timestamp |
| `datacontenttype` | MUST | `application/json` |
| `subject` | SHOULD | Tool name |
| `data` | MUST | Object conforming to §3.2 |

### 3.2 `data` object

| Field | Requirement | Description |
| --- | --- | --- |
| `extension.id` | MUST | `io.integrationmcp/audit-event` |
| `extension.version` | MUST | Semver of the audit schema (currently `1.0.0`) |
| `actor.client_id` | MUST | Stable client identity used for policy |
| `actor.client_name` / `client_version` / `principal` | SHOULD | When known |
| `session.id` | MUST | MCP session id or gateway-generated correlation id |
| `server.name` | MUST | Upstream MCP server name |
| `server.version` / `transport` | SHOULD | Upstream version and transport kind |
| `tool.name` | MUST | Invoked tool name |
| `outcome` | MUST | `completed` \| `denied` \| `failed` |
| `policy.decision` | MUST | `allow` \| `deny` |
| `policy.rule_id` / `reason` | SHOULD | Matched rule metadata |
| `duration_ms` | MUST | Non-negative integer milliseconds |
| `error` | MUST when failed/useful | `{ message, code?, retriable? }` or `null` |
| `args` / `result` | MUST | Redacted payloads (§4) |
| `correlation.traceparent` | SHOULD | From request `_meta` per SEP-414 |
| `correlation.turn_id` | MAY | AI turn / invocation id (SEP-2817-compatible) |

### 3.3 Outcomes

- **`completed`**: Policy allowed the call and the upstream tool returned a non-error result.
- **`denied`**: Policy blocked the call; upstream MUST NOT be invoked.
- **`failed`**: Policy allowed the call, but the upstream call threw or returned `isError: true`, or the gateway failed while proxying.

## 4. Redaction

Implementations MUST NOT emit raw tool arguments or results by default.

Allowed `args` / `result` modes:

| Mode | Behavior |
| --- | --- |
| `none` | Omit content (`omitted: true`) |
| `sha256` | Include `digest` as `sha256:<hex>` over canonical JSON |
| `allowlist` | Include only configured field names under `fields` |

## 5. Correlation with tracing (SEP-414)

When the inbound `tools/call` params include `_meta.traceparent`, the audit event SHOULD copy it to `data.correlation.traceparent`. This lets SIEM records join to OpenTelemetry traces **without** treating the audit event itself as a span.

## 6. SIEM mapping notes

### 6.1 OCSF (API Activity, class_uid 6003)

| Audit field | OCSF |
| --- | --- |
| `time` | `time` |
| `actor.client_id` / `principal` | `actor.user.uid` / `actor.user.name` |
| `tool.name` | `api.operation` |
| `outcome` | `activity_name` / `status` |
| `policy.decision` | `disposition` / `status_code` |
| `correlation.traceparent` | `observables` / enrichments |

### 6.2 Elastic ECS

| Audit field | ECS |
| --- | --- |
| `time` | `@timestamp` |
| `actor.*` | `user.*` / `client.*` |
| `server.name` | `service.name` |
| `tool.name` | `event.action` |
| `outcome` | `event.outcome` (ECS allows only `success`, `failure`, `unknown`) and `event.type`: `completed` → `success`; `failed` → `failure`; `denied` → `failure` with `event.type: denied` |
| `correlation.traceparent` | `trace.id` / `span.id` (parsed) |

## 7. Security considerations

- Audit sinks may contain sensitive metadata even when args/results are redacted (tool names, client ids). Protect sink transport and storage.
- Fail-open buffering MUST bound memory and SHOULD drop oldest events under pressure; fail-closed MAY shed load by rejecting tool calls when the buffer is full.
- Do not log secrets in `policy.reason` strings.
- Cryptographic hash chains / signed attestations are intentionally out of scope (see closed MCP PRs on tamper-evident audit and tool attestation).

## 8. Backward compatibility

This extension is additive. Peers that do not advertise `io.integrationmcp/audit-event` remain interoperable; gateways MAY still emit sink records locally. Schema changes that break consumers require a new CloudEvents `type` suffix (`v2`) or a new extension revision negotiated in the settings object.

## 9. Reference implementation

This repository (`integration-mcp-control-plane`) is the reference gateway: Streamable HTTP to clients, stdio or Streamable HTTP upstream, YAML policy, and sinks (stdout JSONL, rotating file, HTTP webhook, Splunk HEC).

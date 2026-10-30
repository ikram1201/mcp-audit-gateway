#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mkdir -p tmp/demo-events tmp

echo "[demo] starting webhook collector on :8089"
node demo/collector.js &
COLLECTOR_PID=$!
export OUT_PATH="$ROOT/tmp/demo-events/events.jsonl"
# restart collector with correct out path
kill "$COLLECTOR_PID" 2>/dev/null || true
OUT_PATH="$ROOT/tmp/demo-events/events.jsonl" PORT=8089 node demo/collector.js &
COLLECTOR_PID=$!

cleanup() {
  kill "$GATEWAY_PID" "$COLLECTOR_PID" 2>/dev/null || true
}
trap cleanup EXIT

# Write a demo config that posts to local collector
CFG="$ROOT/tmp/demo-config.yaml"
cat > "$CFG" <<YAML
server:
  host: 127.0.0.1
  port: 3100
  path: /mcp
identity:
  clientIdHeader: x-mcp-client-id
  defaultClientId: anonymous
upstream:
  transport: stdio
  command: npx
  args: ["tsx", "examples/upstream/sample-server.ts"]
policy:
  defaultEffect: deny
  rules:
    - id: allow-demo-echo
      client: demo-client
      tool: echo
      effect: allow
    - id: allow-demo-fail
      client: demo-client
      tool: fail
      effect: allow
    - id: allow-demo-secret
      client: demo-client
      tool: secret_lookup
      effect: allow
    - id: deny-admin
      client: "*"
      tool: admin_wipe
      effect: deny
      reason: admin_wipe is restricted
audit:
  source: urn:integrationmcp:control-plane:demo
  failureMode: fail-open
  redaction:
    mode: sha256
  sinks:
    stdout: true
    file:
      path: ./tmp/audit.jsonl
    webhook:
      url: http://127.0.0.1:8089/
YAML

echo "[demo] starting control plane on :3100"
npx tsx src/cli.ts --config "$CFG" &
GATEWAY_PID=$!

# wait for health
for i in $(seq 1 40); do
  if curl -sf http://127.0.0.1:3100/healthz >/dev/null; then
    break
  fi
  sleep 0.25
done

echo "[demo] running client calls"
GATEWAY_URL=http://127.0.0.1:3100/mcp CLIENT_ID=demo-client npx tsx examples/demo-client.ts

sleep 0.5
echo "[demo] audit file:"
tail -n 5 tmp/audit.jsonl 2>/dev/null || true
echo "[demo] collector file:"
tail -n 5 tmp/demo-events/events.jsonl 2>/dev/null || true
echo "[demo] done"

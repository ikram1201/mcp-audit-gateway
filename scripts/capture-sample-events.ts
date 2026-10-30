/**
 * Runs the gateway briefly and writes real audit events to examples/sample-events/.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ControlPlane } from '../src/gateway/control-plane.js';
import type { AuditEvent } from '../src/audit/types.js';
import type { ControlPlaneConfig } from '../src/config/types.js';
import type { AuditSink } from '../src/sinks/types.js';
import { createServer } from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'examples/sample-events');
mkdirSync(outDir, { recursive: true });

const TRACE = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
const events: AuditEvent[] = [];

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      if (!addr || typeof addr === 'string') return reject(new Error('no port'));
      const p = addr.port;
      s.close(() => resolve(p));
    });
  });
}

const port = await freePort();
const config: ControlPlaneConfig = {
  server: { host: '127.0.0.1', port, path: '/mcp' },
  identity: { clientIdHeader: 'x-mcp-client-id', defaultClientId: 'anonymous' },
  upstream: {
    transport: 'stdio',
    command: process.execPath,
    args: [
      join(root, 'node_modules/tsx/dist/cli.mjs'),
      join(root, 'examples/upstream/sample-server.ts'),
    ],
    cwd: root,
  },
  policy: {
    defaultEffect: 'deny',
    rules: [
      { id: 'allow-alice-echo', client: 'alice', tool: 'echo', effect: 'allow', reason: 'Demo allow' },
      { id: 'allow-alice-fail', client: 'alice', tool: 'fail', effect: 'allow' },
      { id: 'deny-admin', client: '*', tool: 'admin_*', effect: 'deny', reason: 'Admin tools denied' },
    ],
  },
  audit: {
    source: 'urn:integrationmcp:control-plane:samples',
    redaction: { mode: 'sha256' },
    sinks: { stdout: false },
  },
};

const sink: AuditSink = {
  name: 'capture',
  async emit(e) {
    events.push(e);
  },
};

const plane = new ControlPlane({ config, sinks: [sink] });
const info = await plane.start();

const client = new Client({ name: 'sample-client', version: '0.1.0' }, { capabilities: {} });
await client.connect(
  new StreamableHTTPClientTransport(new URL(info.url), {
    requestInit: { headers: { 'x-mcp-client-id': 'alice' } },
  }),
);

await client.callTool({
  name: 'echo',
  arguments: { message: 'hello-audit' },
  _meta: { traceparent: TRACE, aiInvocation: { turnId: 'turn-sample-1' } },
} as never);

try {
  await client.callTool({
    name: 'admin_wipe',
    arguments: { confirm: true },
    _meta: { traceparent: TRACE },
  } as never);
} catch {
  // expected
}

const failResult = await client.callTool({
  name: 'fail',
  arguments: { reason: 'intentional failure' },
  _meta: { traceparent: TRACE, aiInvocation: { turnId: 'turn-sample-fail' } },
} as never);
void failResult;

await plane.getEmitter().flush();
await client.close();
await plane.stop();

const completed = events.find((e) => e.data.outcome === 'completed')!;
const denied = events.find((e) => e.data.outcome === 'denied')!;
const failed = events.find((e) => e.data.outcome === 'failed')!;

writeFileSync(join(outDir, 'completed.json'), JSON.stringify(completed, null, 2) + '\n');
writeFileSync(join(outDir, 'denied.json'), JSON.stringify(denied, null, 2) + '\n');
writeFileSync(join(outDir, 'failed.json'), JSON.stringify(failed, null, 2) + '\n');
console.log('Wrote', events.length, 'events to', outDir);
console.log('---COMPLETED---');
console.log(JSON.stringify(completed, null, 2));
console.log('---DENIED---');
console.log(JSON.stringify(denied, null, 2));
console.log('---FAILED---');
console.log(JSON.stringify(failed, null, 2));

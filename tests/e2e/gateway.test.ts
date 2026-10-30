import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ControlPlane } from '../../src/gateway/control-plane.js';
import type { AuditEvent } from '../../src/audit/types.js';
import { validateAuditEvent } from '../../src/audit/validate.js';
import type { ControlPlaneConfig } from '../../src/config/types.js';
import type { AuditSink } from '../../src/sinks/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TRACE =
  '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

describe('gateway e2e', () => {
  let plane: ControlPlane;
  let gatewayUrl: string;
  const events: AuditEvent[] = [];

  beforeAll(async () => {
    const capturing: AuditSink = {
      name: 'capture',
      async emit(e) {
        events.push(e);
      },
    };

    const config: ControlPlaneConfig = {
      server: { host: '127.0.0.1', port: 0, path: '/mcp' },
      identity: {
        clientIdHeader: 'x-mcp-client-id',
        defaultClientId: 'anonymous',
      },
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
          { id: 'allow-alice-echo', client: 'alice', tool: 'echo', effect: 'allow' },
          { id: 'allow-alice-fail', client: 'alice', tool: 'fail', effect: 'allow' },
          {
            id: 'allow-alice-secret',
            client: 'alice',
            tool: 'secret_lookup',
            effect: 'allow',
            reason: 'allowlist redaction',
          },
          {
            id: 'deny-admin',
            client: '*',
            tool: 'admin_*',
            effect: 'deny',
            reason: 'Admin tools denied',
          },
        ],
      },
      audit: {
        source: 'urn:integrationmcp:control-plane:e2e',
        failureMode: 'fail-open',
        redaction: { mode: 'allowlist', allowlist: ['customer_id', 'message'] },
        sinks: { stdout: false },
      },
    };

    plane = new ControlPlane({
      config,
      sinks: [capturing],
      onEvent: (e) => {
        // also captured via sink; keep for race-free assert after flush
        void e;
      },
    });

    // Bind an ephemeral port: start with port 0 by patching listen — ControlPlane uses config port.
    // We pick a free port first.
    const port = await getFreePort();
    config.server!.port = port;
    const info = await plane.start();
    gatewayUrl = info.url;
  }, 60_000);

  afterAll(async () => {
    await plane?.getEmitter().flush();
    await plane?.stop();
  });

  async function connectClient(clientId: string): Promise<Client> {
    const client = new Client(
      { name: 'e2e-client', version: '0.1.0' },
      { capabilities: {} },
    );
    const transport = new StreamableHTTPClientTransport(new URL(gatewayUrl), {
      requestInit: { headers: { 'x-mcp-client-id': clientId } },
    });
    await client.connect(transport);
    return client;
  }

  it('lists only allowed tools for the client', async () => {
    const client = await connectClient('alice');
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual(['echo', 'fail', 'secret_lookup']);
    await client.close();
  });

  it('emits completed audit event for allowed call with traceparent', async () => {
    events.length = 0;
    const client = await connectClient('alice');
    const result = await client.callTool({
      name: 'echo',
      arguments: { message: 'hello' },
      _meta: {
        traceparent: TRACE,
        aiInvocation: { turnId: 'turn-e2e-1' },
      },
    } as never);
    expect(result).toBeTruthy();
    await plane.getEmitter().flush();

    const completed = events.find((e) => e.data.outcome === 'completed');
    expect(completed).toBeTruthy();
    expect(completed!.data.tool.name).toBe('echo');
    expect(completed!.data.policy.decision).toBe('allow');
    expect(completed!.data.actor.client_id).toBe('alice');
    expect(completed!.data.correlation.traceparent).toBe(TRACE);
    expect(completed!.data.correlation.turn_id).toBe('turn-e2e-1');
    expect(completed!.data.args.mode).toBe('allowlist');
    expect(completed!.data.args.fields).toEqual({ message: 'hello' });
    const { valid, errors } = validateAuditEvent(completed);
    expect(valid, JSON.stringify(errors)).toBe(true);
    await client.close();
  });

  it('emits denied audit event and rejects the call', async () => {
    events.length = 0;
    const client = await connectClient('alice');
    await expect(
      client.callTool({
        name: 'admin_wipe',
        arguments: { confirm: true },
        _meta: { traceparent: TRACE },
      } as never),
    ).rejects.toThrow(/denied|Policy|admin/i);

    await plane.getEmitter().flush();
    const denied = events.find((e) => e.data.outcome === 'denied');
    expect(denied).toBeTruthy();
    expect(denied!.data.policy.decision).toBe('deny');
    expect(denied!.data.tool.name).toBe('admin_wipe');
    expect(denied!.data.correlation.traceparent).toBe(TRACE);
    const { valid, errors } = validateAuditEvent(denied);
    expect(valid, JSON.stringify(errors)).toBe(true);
    await client.close();
  });

  it('emits failed audit event when upstream returns isError', async () => {
    events.length = 0;
    const client = await connectClient('alice');
    const result = (await client.callTool({
      name: 'fail',
      arguments: { reason: 'boom' },
      _meta: { traceparent: TRACE },
    } as never)) as { isError?: boolean };
    expect(result.isError).toBe(true);
    await plane.getEmitter().flush();

    const failed = events.find((e) => e.data.outcome === 'failed');
    expect(failed).toBeTruthy();
    expect(failed!.data.error?.message).toMatch(/boom|intentional/i);
    const { valid, errors } = validateAuditEvent(failed);
    expect(valid, JSON.stringify(errors)).toBe(true);
    await client.close();
  });

  it('redacts sensitive args via allowlist', async () => {
    events.length = 0;
    const client = await connectClient('alice');
    await client.callTool({
      name: 'secret_lookup',
      arguments: {
        customer_id: 'cust-9',
        ssn: '000-00-0000',
        api_key: 'super-secret',
      },
      _meta: { traceparent: TRACE },
    } as never);
    await plane.getEmitter().flush();
    const ev = events.find((e) => e.data.tool.name === 'secret_lookup');
    expect(ev).toBeTruthy();
    expect(ev!.data.args.fields).toEqual({ customer_id: 'cust-9' });
    expect(JSON.stringify(ev)).not.toContain('000-00-0000');
    expect(JSON.stringify(ev)).not.toContain('super-secret');
    await client.close();
  });
});

async function getFreePort(): Promise<number> {
  const { createServer } = await import('node:http');
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('no port'));
        return;
      }
      const port = addr.port;
      s.close(() => resolve(port));
    });
  });
}

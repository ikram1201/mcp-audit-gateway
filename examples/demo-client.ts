#!/usr/bin/env node
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL(process.env.GATEWAY_URL ?? 'http://127.0.0.1:3100/mcp');
const clientId = process.env.CLIENT_ID ?? 'demo-client';

async function main(): Promise<void> {
  const client = new Client(
    { name: 'demo-client', version: '0.1.0' },
    { capabilities: {} },
  );
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: { 'x-mcp-client-id': clientId },
    },
  });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log('tools:', tools.tools.map((t) => t.name).join(', '));

  const traceparent =
    '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

  try {
    const echo = await client.callTool(
      {
        name: 'echo',
        arguments: { message: 'hello-audit' },
        _meta: {
          traceparent,
          aiInvocation: { turnId: 'turn-demo-1' },
        },
      } as never,
    );
    console.log('echo:', echo);
  } catch (err) {
    console.error('echo failed:', err);
  }

  try {
    await client.callTool({
      name: 'admin_wipe',
      arguments: { confirm: true },
      _meta: { traceparent },
    } as never);
  } catch (err) {
    console.log('admin_wipe denied (expected):', (err as Error).message);
  }

  try {
    const fail = await client.callTool({
      name: 'fail',
      arguments: { reason: 'demo-fail' },
      _meta: { traceparent },
    } as never);
    console.log('fail result:', fail);
  } catch (err) {
    console.log('fail threw:', (err as Error).message);
  }

  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

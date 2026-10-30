import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { UpstreamConfig } from '../config/types.js';
import type { UpstreamTransport } from '../audit/types.js';

export interface UpstreamHandle {
  client: Client;
  serverName: string;
  serverVersion: string | null;
  transport: UpstreamTransport;
  close(): Promise<void>;
}

export async function connectUpstream(config: UpstreamConfig): Promise<UpstreamHandle> {
  const client = new Client(
    { name: 'integration-mcp-control-plane', version: '0.1.0' },
    { capabilities: {} },
  );

  let transportKind: UpstreamTransport;
  if (config.transport === 'stdio') {
    transportKind = 'stdio';
    const t = new StdioClientTransport({
      command: config.command,
      args: config.args ?? [],
      env: config.env,
      cwd: config.cwd,
    });
    await client.connect(t);
  } else if (config.transport === 'streamable-http') {
    transportKind = 'streamable-http';
    const t = new StreamableHTTPClientTransport(new URL(config.url), {
      requestInit: config.headers
        ? { headers: config.headers }
        : undefined,
    });
    await client.connect(t);
  } else {
    const _exhaustive: never = config;
    throw new Error(`Unsupported upstream: ${JSON.stringify(_exhaustive)}`);
  }

  const info = client.getServerVersion();
  return {
    client,
    serverName: info?.name ?? 'upstream',
    serverVersion: info?.version ?? null,
    transport: transportKind,
    async close() {
      await client.close();
    },
  };
}

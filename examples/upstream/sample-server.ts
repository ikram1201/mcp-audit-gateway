#!/usr/bin/env node
/**
 * Sample upstream MCP server used by demos and e2e tests.
 * Tools: echo (ok), fail (returns isError), secret_lookup (sensitive args).
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as z from 'zod/v4';

function buildServer(): McpServer {
  const server = new McpServer(
    { name: 'sample-upstream', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    'echo',
    {
      description: 'Echo a message back',
      inputSchema: {
        message: z.string().describe('Message to echo'),
      },
    },
    async ({ message }) => ({
      content: [{ type: 'text', text: `echo:${message}` }],
    }),
  );

  server.registerTool(
    'fail',
    {
      description: 'Always fails with isError=true',
      inputSchema: {
        reason: z.string().optional(),
      },
    },
    async ({ reason }) => ({
      isError: true,
      content: [{ type: 'text', text: reason ?? 'intentional failure' }],
    }),
  );

  server.registerTool(
    'secret_lookup',
    {
      description: 'Looks up a customer (contains sensitive fields)',
      inputSchema: {
        customer_id: z.string(),
        ssn: z.string().optional(),
        api_key: z.string().optional(),
      },
    },
    async ({ customer_id }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ customer_id, status: 'active', balance: 42 }),
        },
      ],
    }),
  );

  server.registerTool(
    'admin_wipe',
    {
      description: 'Dangerous admin tool (usually denied by policy)',
      inputSchema: {
        confirm: z.boolean(),
      },
    },
    async () => ({
      content: [{ type: 'text', text: 'wiped' }],
    }),
  );

  return server;
}

async function main(): Promise<void> {
  const mode = process.argv.includes('--http') ? 'http' : 'stdio';
  if (mode === 'stdio') {
    const server = buildServer();
    await server.connect(new StdioServerTransport());
    return;
  }

  const port = Number(process.env.PORT ?? 3200);
  const host = process.env.HOST ?? '127.0.0.1';
  const app = createMcpExpressApp({ host });
  app.post('/mcp', async (req, res) => {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
  });
  app.listen(port, host, () => {
    console.error(`[sample-upstream] http://${host}:${port}/mcp`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

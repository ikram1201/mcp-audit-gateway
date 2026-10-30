import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import express from 'express';
import { buildAuditEvent } from '../audit/build.js';
import { redactPayload } from '../audit/redact.js';
import {
  EXTENSION_ID,
  EXTENSION_VERSION,
  type AuditEvent,
  type RedactionMode,
} from '../audit/types.js';
import type { ControlPlaneConfig } from '../config/types.js';
import { PolicyEngine } from '../policy/engine.js';
import { AuditEmitter } from '../sinks/emitter.js';
import { RotatingFileSink } from '../sinks/file.js';
import { SplunkHecSink } from '../sinks/splunk.js';
import { StdoutJsonlSink } from '../sinks/stdout.js';
import { WebhookSink } from '../sinks/webhook.js';
import type { AuditSink } from '../sinks/types.js';
import { extractCorrelation, resolveIdentity, type ClientIdentity } from './identity.js';
import { connectUpstream, type UpstreamHandle } from './upstream.js';

export interface ControlPlaneOptions {
  config: ControlPlaneConfig;
  sinks?: AuditSink[];
  onEvent?: (event: AuditEvent) => void;
}

export class ControlPlane {
  private upstream: UpstreamHandle | null = null;
  private policy!: PolicyEngine;
  private emitter!: AuditEmitter;
  private http: HttpServer | null = null;
  private readonly config: ControlPlaneConfig;
  private readonly onEvent?: ControlPlaneOptions['onEvent'];
  private readonly sinkOverrides?: AuditSink[];
  private cachedTools: Tool[] = [];

  constructor(opts: ControlPlaneOptions) {
    this.config = opts.config;
    this.onEvent = opts.onEvent;
    this.sinkOverrides = opts.sinks;
  }

  async start(): Promise<{ host: string; port: number; path: string; url: string }> {
    this.policy = new PolicyEngine(this.config.policy);
    this.emitter = this.buildEmitter();
    this.upstream = await connectUpstream(this.config.upstream);

    const listed = await this.upstream.client.listTools();
    this.cachedTools = listed.tools;

    const host = this.config.server?.host ?? '127.0.0.1';
    const port = this.config.server?.port ?? 3100;
    const mcpPath = this.config.server?.path ?? '/mcp';

    const app = createMcpExpressApp({ host });

    app.post(mcpPath, async (req, res) => {
      await this.handleMcpPost(req, res);
    });
    app.get(mcpPath, (_req, res) => {
      res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      });
    });
    app.delete(mcpPath, (_req, res) => {
      res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      });
    });
    app.get('/healthz', (_req, res) => {
      res.json({ ok: true, extension: EXTENSION_ID, version: EXTENSION_VERSION });
    });

    await new Promise<void>((resolve, reject) => {
      this.http = app.listen(port, host, () => resolve());
      this.http?.on('error', reject);
    });

    const url = `http://${host}:${port}${mcpPath}`;
    return { host, port, path: mcpPath, url };
  }

  private buildEmitter(): AuditEmitter {
    const audit = this.config.audit ?? {};
    const sinks: AuditSink[] = this.sinkOverrides ? [...this.sinkOverrides] : [];
    if (!this.sinkOverrides) {
      const sc = audit.sinks ?? { stdout: true };
      if (sc.stdout !== false) sinks.push(new StdoutJsonlSink());
      if (sc.file) {
        sinks.push(
          new RotatingFileSink({
            path: sc.file.path,
            maxBytes: sc.file.maxBytes,
            maxFiles: sc.file.maxFiles,
          }),
        );
      }
      if (sc.webhook) {
        sinks.push(
          new WebhookSink({ url: sc.webhook.url, headers: sc.webhook.headers }),
        );
      }
      if (sc.splunk) {
        sinks.push(
          new SplunkHecSink({
            url: sc.splunk.url,
            token: sc.splunk.token,
            index: sc.splunk.index,
            source: sc.splunk.source,
            sourcetype: sc.splunk.sourcetype,
          }),
        );
      }
    }
    return new AuditEmitter({
      sinks,
      bufferSize: audit.bufferSize ?? 1000,
      failureMode: audit.failureMode ?? 'fail-open',
    });
  }

  private createGatewayServer(identity: ClientIdentity): Server {
    const upstream = this.upstream!;
    const redactionMode: RedactionMode =
      this.config.audit?.redaction?.mode ?? 'sha256';
    const allowlist = this.config.audit?.redaction?.allowlist ?? [];
    const source =
      this.config.audit?.source ??
      `urn:integrationmcp:control-plane:${upstream.serverName}`;

    const server = new Server(
      {
        name: 'integration-mcp-control-plane',
        version: '0.1.0',
      },
      {
        capabilities: {
          tools: {},
          extensions: {
            [EXTENSION_ID]: {
              version: EXTENSION_VERSION,
              outcomes: ['completed', 'denied', 'failed'],
            },
          },
        },
        instructions:
          'Integration MCP Control Plane gateway. Tool calls are policy-checked and audited (io.integrationmcp/audit-event).',
      },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => {
      const tools = this.policy.filterTools(identity.clientId, this.cachedTools);
      return { tools };
    });

    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      const started = Date.now();
      const toolName = request.params.name;
      const args = request.params.arguments ?? {};
      const correlation = extractCorrelation(request.params._meta);
      const sessionId = extra.sessionId ?? randomUUID();
      const decision = this.policy.evaluate(identity.clientId, toolName);

      const baseActor = {
        client_id: identity.clientId,
        client_name: identity.clientName,
        client_version: identity.clientVersion,
        principal: identity.principal,
      };
      const baseServer = {
        name: upstream.serverName,
        version: upstream.serverVersion,
        transport: upstream.transport,
      };

      if (decision.decision === 'deny') {
        const event = buildAuditEvent({
          source,
          actor: baseActor,
          sessionId,
          server: baseServer,
          toolName,
          outcome: 'denied',
          policy: {
            decision: 'deny',
            rule_id: decision.ruleId,
            reason: decision.reason,
          },
          durationMs: Date.now() - started,
          args: redactPayload(args, { mode: redactionMode, allowlist }),
          result: redactPayload(undefined, { mode: 'none' }),
          correlation,
        });
        this.publish(event);
        throw new Error(`Policy denied tool "${toolName}": ${decision.reason}`);
      }

      try {
        const result = (await upstream.client.callTool({
          name: toolName,
          arguments: args,
        })) as CallToolResult;

        const isError = Boolean(result.isError);
        const event = buildAuditEvent({
          source,
          actor: baseActor,
          sessionId,
          server: baseServer,
          toolName,
          outcome: isError ? 'failed' : 'completed',
          policy: {
            decision: 'allow',
            rule_id: decision.ruleId,
            reason: decision.reason,
          },
          durationMs: Date.now() - started,
          error: isError
            ? {
                message: summarizeToolError(result),
                code: null,
                retriable: null,
              }
            : null,
          args: redactPayload(args, { mode: redactionMode, allowlist }),
          result: redactPayload(result, { mode: redactionMode, allowlist }),
          correlation,
        });
        this.publish(event);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const event = buildAuditEvent({
          source,
          actor: baseActor,
          sessionId,
          server: baseServer,
          toolName,
          outcome: 'failed',
          policy: {
            decision: 'allow',
            rule_id: decision.ruleId,
            reason: decision.reason,
          },
          durationMs: Date.now() - started,
          error: { message, code: null, retriable: null },
          args: redactPayload(args, { mode: redactionMode, allowlist }),
          result: redactPayload(undefined, { mode: 'none' }),
          correlation,
        });
        this.publish(event);
        throw err;
      }
    });

    return server;
  }

  private publish(event: AuditEvent): void {
    this.emitter.emit(event);
    this.onEvent?.(event);
  }

  private async handleMcpPost(
    req: express.Request,
    res: express.Response,
  ): Promise<void> {
    const identity = resolveIdentity(
      req as unknown as IncomingMessage,
      this.config.identity,
    );

    const server = this.createGatewayServer(identity);
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      await server.connect(transport);
      await transport.handleRequest(
        req as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        req.body,
      );
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
    } catch (error) {
      console.error('Error handling MCP request:', error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        });
      }
    }
  }

  getEmitter(): AuditEmitter {
    return this.emitter;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (!this.http) return resolve();
      this.http.close(() => resolve());
    });
    this.http = null;
    if (this.emitter) {
      await this.emitter.flush();
      await this.emitter.close();
    }
    await this.upstream?.close();
    this.upstream = null;
  }
}

function summarizeToolError(result: CallToolResult): string {
  const texts = (result.content ?? [])
    .filter((c): c is { type: 'text'; text: string } => c.type === 'text')
    .map((c) => c.text);
  return texts.join(' ') || 'Tool returned isError=true';
}

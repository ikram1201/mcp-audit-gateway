import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAuditEvent } from '../../src/audit/build.js';
import { redactPayload } from '../../src/audit/redact.js';
import { BufferedSink } from '../../src/sinks/buffer.js';
import { RotatingFileSink } from '../../src/sinks/file.js';
import { WebhookSink } from '../../src/sinks/webhook.js';
import type { AuditSink } from '../../src/sinks/types.js';

function sampleEvent() {
  return buildAuditEvent({
    source: 'urn:test',
    actor: { client_id: 'c' },
    sessionId: 's',
    server: { name: 'n', transport: 'stdio' },
    toolName: 'echo',
    outcome: 'completed',
    policy: { decision: 'allow' },
    durationMs: 1,
    args: redactPayload({}, { mode: 'none' }),
    result: redactPayload({}, { mode: 'none' }),
  });
}

describe('sinks', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it('writes JSONL to rotating file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-cp-'));
    dirs.push(dir);
    const path = join(dir, 'audit.jsonl');
    const sink = new RotatingFileSink({ path, maxBytes: 1024 * 1024 });
    await sink.emit(sampleEvent());
    await sink.flush();
    await sink.close();
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!).type).toBe(
      'io.integrationmcp.audit.tool_invocation.v1',
    );
  });

  it('buffers and drains to inner sink', async () => {
    const received: unknown[] = [];
    const inner: AuditSink = {
      name: 'mem',
      async emit(e) {
        received.push(e);
      },
    };
    const buffered = new BufferedSink(inner, 10, 'fail-open');
    await buffered.emit(sampleEvent());
    await buffered.flush();
    expect(received).toHaveLength(1);
  });

  it('posts to webhook sink', async () => {
    const bodies: unknown[] = [];
    const server = await startTinyServer((body) => bodies.push(body));
    try {
      const sink = new WebhookSink({ url: `http://127.0.0.1:${server.port}/hook` });
      await sink.emit(sampleEvent());
      expect(bodies).toHaveLength(1);
    } finally {
      await server.close();
    }
  });
});

async function startTinyServer(onBody: (b: unknown) => void): Promise<{
  port: number;
  close: () => Promise<void>;
}> {
  const { createServer } = await import('node:http');
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    onBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    res.writeHead(200).end('ok');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  return {
    port: addr.port,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

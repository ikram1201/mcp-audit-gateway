#!/usr/bin/env node
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const port = Number(process.env.PORT ?? 8089);
const out = process.env.OUT_PATH ?? new URL('../tmp/demo-events/events.jsonl', import.meta.url).pathname;
mkdirSync(dirname(out), { recursive: true });

const server = createServer(async (req, res) => {
  if (req.method === 'POST') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8');
    try {
      JSON.parse(body);
      appendFileSync(out, body.trim() + '\n');
      res.writeHead(204).end();
    } catch (err) {
      res.writeHead(400).end(String(err));
    }
    return;
  }
  if (req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    return;
  }
  res.writeHead(404).end();
});

server.listen(port, '0.0.0.0', () => {
  console.log(`collector listening on :${port}, writing ${out}`);
});

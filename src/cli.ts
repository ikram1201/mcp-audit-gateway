#!/usr/bin/env node
import { loadConfig } from './config/load.js';
import { ControlPlane } from './gateway/control-plane.js';

function usage(): never {
  console.error(`Usage: mcp-control-plane --config <path.yaml>

Integration MCP Control Plane — policy gateway + standardized audit events.
`);
  process.exit(2);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let configPath: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--config' || args[i] === '-c') {
      configPath = args[++i];
    } else if (args[i] === '--help' || args[i] === '-h') {
      usage();
    }
  }
  if (!configPath) usage();

  const config = loadConfig(configPath!);
  const plane = new ControlPlane({ config });
  const info = await plane.start();
  console.error(
    `[control-plane] listening on ${info.url} (upstream=${config.upstream.transport})`,
  );

  const shutdown = async () => {
    console.error('[control-plane] shutting down…');
    await plane.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

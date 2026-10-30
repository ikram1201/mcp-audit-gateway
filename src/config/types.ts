import type { RedactionMode } from '../audit/types.js';
import type { PolicyConfig } from '../policy/engine.js';
import type { SinkFailureMode } from '../sinks/types.js';

export interface StdioUpstreamConfig {
  transport: 'stdio';
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
}

export interface HttpUpstreamConfig {
  transport: 'streamable-http';
  url: string;
  headers?: Record<string, string>;
}

export type UpstreamConfig = StdioUpstreamConfig | HttpUpstreamConfig;

export interface IdentityConfig {
  /** HTTP header carrying client id (default x-mcp-client-id) */
  clientIdHeader?: string;
  /** Fallback client id when header absent */
  defaultClientId?: string;
}

export interface RedactionYamlConfig {
  mode: RedactionMode;
  allowlist?: string[];
}

export interface SinkYamlConfig {
  stdout?: boolean;
  file?: { path: string; maxBytes?: number; maxFiles?: number };
  webhook?: { url: string; headers?: Record<string, string> };
  splunk?: {
    url: string;
    token: string;
    index?: string;
    source?: string;
    sourcetype?: string;
  };
}

export interface AuditYamlConfig {
  source?: string;
  bufferSize?: number;
  failureMode?: SinkFailureMode;
  redaction?: RedactionYamlConfig;
  sinks?: SinkYamlConfig;
}

export interface ServerYamlConfig {
  host?: string;
  port?: number;
  path?: string;
}

export interface ControlPlaneConfig {
  server?: ServerYamlConfig;
  identity?: IdentityConfig;
  upstream: UpstreamConfig;
  policy: PolicyConfig;
  audit?: AuditYamlConfig;
}

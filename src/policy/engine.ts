export type PolicyEffect = 'allow' | 'deny';

export interface PolicyRule {
  id: string;
  /** Client id or '*' */
  client: string;
  /** Tool name, glob (* / prefix*), or '*' */
  tool: string;
  effect: PolicyEffect;
  reason?: string;
}

export interface PolicyConfig {
  /** Default when no rule matches */
  defaultEffect: PolicyEffect;
  rules: PolicyRule[];
}

export interface PolicyDecisionResult {
  decision: PolicyEffect;
  ruleId: string | null;
  reason: string;
}

function matchPattern(pattern: string, value: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) {
    return value.startsWith(pattern.slice(0, -1));
  }
  return pattern === value;
}

export class PolicyEngine {
  constructor(private readonly config: PolicyConfig) {}

  evaluate(clientId: string, toolName: string): PolicyDecisionResult {
    for (const rule of this.config.rules) {
      if (!matchPattern(rule.client, clientId)) continue;
      if (!matchPattern(rule.tool, toolName)) continue;
      return {
        decision: rule.effect,
        ruleId: rule.id,
        reason: rule.reason ?? `Matched rule ${rule.id}`,
      };
    }
    return {
      decision: this.config.defaultEffect,
      ruleId: null,
      reason:
        this.config.defaultEffect === 'deny'
          ? 'No matching allow rule (default deny)'
          : 'No matching deny rule (default allow)',
    };
  }

  /** Filter a tool list to those the client is allowed to see/call. */
  filterTools<T extends { name: string }>(clientId: string, tools: T[]): T[] {
    return tools.filter((t) => this.evaluate(clientId, t.name).decision === 'allow');
  }
}

import { defaultApiKeyPath } from "@speckit-studio/client";

export interface McpConfig {
  restUrl: string;
  erdUrl: string;
  systemDesignUrl: string;
  acpUrl: string;
  parentSessionId?: string;
  apiKey?: string;
  apiKeyFile: string;
  readonly: boolean;
}

const truthy = (v: string | undefined) => v !== undefined && /^(1|true|yes|on)$/i.test(v.trim());

export function loadMcpConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<McpConfig> = {},
): McpConfig {
  return {
    restUrl: (env.SPECKIT_REST_URL || "http://127.0.0.1:8765").replace(/\/+$/, ""),
    erdUrl: (env.SPECKIT_ERD_URL || "http://127.0.0.1:8768").replace(/\/+$/, ""),
    systemDesignUrl: (env.SPECKIT_SYSTEM_DESIGN_URL || "http://127.0.0.1:8769").replace(/\/+$/, ""),
    acpUrl: (env.SPECKIT_ACP_URL || "http://127.0.0.1:8766").replace(/\/+$/, ""),
    parentSessionId: env.SPECKIT_ACP_PARENT_SESSION_ID || undefined,
    apiKey: env.SPECKIT_REST_API_KEY || env.SPECKIT_ERD_API_KEY || env.SPECKIT_SYSTEM_DESIGN_API_KEY || undefined,
    apiKeyFile: env.SPECKIT_REST_API_KEY_FILE || defaultApiKeyPath(env),
    readonly: truthy(env.SPECKIT_MCP_READONLY),
    ...overrides,
  };
}

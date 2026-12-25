export interface SandboxServiceConfig {
  host: string;
  port: number;
  /** speckit-rest base URL used to verify bearer tokens and scopes. */
  restUrl: string;
  /** Extra browser origins allowed besides same-origin. */
  allowedOrigins: string[];
  /** Path or binary name for Docker Sandboxes CLI (`SPECKIT_SBX_BIN`). */
  sbxBin: string;
}

const DEFAULT_PORT = 8767;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function parsePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error("SPECKIT_SANDBOX_PORT must be an integer between 0 and 65535");
  }
  return value;
}

export function loadConfig(
  env: NodeJS.ProcessEnv,
  overrides: Partial<SandboxServiceConfig> = {},
): SandboxServiceConfig {
  const config: SandboxServiceConfig = {
    host: env.SPECKIT_SANDBOX_HOST || "127.0.0.1",
    port: parsePort(env.SPECKIT_SANDBOX_PORT, DEFAULT_PORT),
    restUrl: (env.SPECKIT_REST_URL || "http://127.0.0.1:8765").replace(/\/+$/, ""),
    allowedOrigins: (env.SPECKIT_SANDBOX_ALLOWED_ORIGINS || "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
    sbxBin: env.SPECKIT_SBX_BIN || "sbx",
    ...overrides,
  };
  if (!LOOPBACK_HOSTS.has(config.host)) {
    throw new Error(`Refusing to bind speckit-sandbox to non-loopback host ${config.host}`);
  }
  return config;
}

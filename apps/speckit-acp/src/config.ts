import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface GatewayConfig {
  host: string;
  port: number;
  /** speckit-rest base URL: validates bearer tokens and resolves project paths. */
  restUrl: string;
  /** speckit-erd base URL: resolves isolated ERD project workspaces and forwards to speckit-mcp. */
  erdUrl: string;
  /** speckit-system-design base URL: resolves isolated System Design workspaces and forwards to speckit-mcp. */
  systemDesignUrl: string;
  /** Extra browser origins allowed besides same-origin (e.g. a Vite dev server). */
  allowedOrigins: string[];
  /** Absolute path to speckit-mcp's CLI; null disables Spec Kit tools for agents. */
  mcpCliPath: string | null;
  /** Optional JSON file that adds or overrides agent harness definitions. */
  agentsFile: string | null;
  maxSessions: number;
  maxPromptChars: number;
  /** Where session metadata and transcripts are stored; null keeps them in memory only. */
  stateDir: string | null;
  /** Path or binary name for Docker Sandboxes CLI (`SPECKIT_SBX_BIN`). */
  sbxBin: string;
  /** Read-only bundle directory mounted into sandboxes (`SPECKIT_MCP_SANDBOX_DIR`). */
  mcpSandboxDir: string;
  /** Orphan sandbox reaper interval in ms (`SPECKIT_ACP_REAPER_INTERVAL_MS`). */
  reaperIntervalMs: number;
  /** Maximum time to start a sandboxed session in ms (`SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS`). */
  sandboxStartTimeoutMs: number;
  /** Server-wide toggle for automatic session title generation (`SPECKIT_ACP_AUTO_TITLE`). */
  autoTitleEnabled: boolean;
  /** Grace window before spawning an isolated background title helper (`SPECKIT_ACP_TITLE_GEN_DELAY_MS`). */
  titleGenDelayMs: number;
  /** Hard wall-clock timeout per background title generation attempt (`SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS`). */
  titleGenTimeoutMs: number;
  /** Hard wall-clock timeout per harness usage subprocess probe (`SPECKIT_ACP_USAGE_TIMEOUT_MS`). */
  usageTimeoutMs: number;
  /** Freshness TTL in ms for cached harness usage snapshots (`SPECKIT_ACP_USAGE_CACHE_TTL_MS`). */
  usageCacheTtlMs: number;
  /** Minimum cooldown in ms between manual usage refreshes (`SPECKIT_ACP_USAGE_COOLDOWN_MS`). */
  usageCooldownMs: number;
}

const DEFAULT_PORT = 8766;
const DEFAULT_MAX_SESSIONS = 8;
const DEFAULT_MAX_PROMPT_CHARS = 100_000;
const DEFAULT_REAPER_INTERVAL_MS = 600_000;
const DEFAULT_SANDBOX_START_TIMEOUT_MS = 60_000;
export const DEFAULT_TITLE_GEN_DELAY_MS = 1_500;
export const DEFAULT_TITLE_GEN_TIMEOUT_MS = 15_000;
export const DEFAULT_USAGE_TIMEOUT_MS = 15_000;
export const DEFAULT_USAGE_CACHE_TTL_MS = 60_000;
export const DEFAULT_USAGE_COOLDOWN_MS = 15_000;

function defaultMcpSandboxDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "..", "..", "speckit-mcp", "sandbox-bundle");
}

/** speckit-mcp built next to this package in the monorepo, when present. */
function defaultMcpCliPath(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidate = path.resolve(here, "..", "..", "speckit-mcp", "dist", "cli.js");
  return fs.existsSync(candidate) ? candidate : null;
}

/**
 * SPECKIT_ACP_STATE_DIR, else the XDG state directory (same convention as speckit-rest).
 * An empty env (as tests pass) has no HOME hint, so it keeps state in memory.
 */
function defaultStateDir(env: NodeJS.ProcessEnv): string | null {
  if (env.SPECKIT_ACP_STATE_DIR) return path.resolve(env.SPECKIT_ACP_STATE_DIR);
  const base = env.XDG_STATE_HOME || (env.HOME ? path.join(env.HOME, ".local", "state") : null);
  return base ? path.join(base, "speckit-acp") : null;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer`);
  return value;
}

function parseStrictPositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  return value;
}

function parseBooleanFlag(raw: string | undefined, fallback: boolean, name: string): boolean {
  if (raw === undefined || raw === "") return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error(`${name} must be a boolean ("true", "false", "1", or "0")`);
}

export function loadConfig(env: NodeJS.ProcessEnv, overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  const config: GatewayConfig = {
    host: env.SPECKIT_ACP_HOST || "127.0.0.1",
    port: parsePositiveInt(env.SPECKIT_ACP_PORT, DEFAULT_PORT, "SPECKIT_ACP_PORT"),
    restUrl: (env.SPECKIT_REST_URL || "http://127.0.0.1:8765").replace(/\/+$/, ""),
    erdUrl: (env.SPECKIT_ERD_URL || "http://127.0.0.1:8768").replace(/\/+$/, ""),
    systemDesignUrl: (env.SPECKIT_SYSTEM_DESIGN_URL || "http://127.0.0.1:8769").replace(/\/+$/, ""),
    allowedOrigins: (env.SPECKIT_ACP_ALLOWED_ORIGINS || "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
    mcpCliPath: env.SPECKIT_MCP_CLI === "" ? null : env.SPECKIT_MCP_CLI || defaultMcpCliPath(),
    agentsFile: env.SPECKIT_ACP_AGENTS_FILE || null,
    maxSessions: parsePositiveInt(env.SPECKIT_ACP_MAX_SESSIONS, DEFAULT_MAX_SESSIONS, "SPECKIT_ACP_MAX_SESSIONS"),
    maxPromptChars: DEFAULT_MAX_PROMPT_CHARS,
    stateDir: defaultStateDir(env),
    sbxBin: env.SPECKIT_SBX_BIN || "sbx",
    mcpSandboxDir: env.SPECKIT_MCP_SANDBOX_DIR ? path.resolve(env.SPECKIT_MCP_SANDBOX_DIR) : defaultMcpSandboxDir(),
    reaperIntervalMs: parsePositiveInt(
      env.SPECKIT_ACP_REAPER_INTERVAL_MS,
      DEFAULT_REAPER_INTERVAL_MS,
      "SPECKIT_ACP_REAPER_INTERVAL_MS",
    ),
    sandboxStartTimeoutMs: parsePositiveInt(
      env.SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS,
      DEFAULT_SANDBOX_START_TIMEOUT_MS,
      "SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS",
    ),
    autoTitleEnabled: parseBooleanFlag(env.SPECKIT_ACP_AUTO_TITLE, true, "SPECKIT_ACP_AUTO_TITLE"),
    titleGenDelayMs: parsePositiveInt(
      env.SPECKIT_ACP_TITLE_GEN_DELAY_MS,
      DEFAULT_TITLE_GEN_DELAY_MS,
      "SPECKIT_ACP_TITLE_GEN_DELAY_MS",
    ),
    titleGenTimeoutMs: parseStrictPositiveInt(
      env.SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS,
      DEFAULT_TITLE_GEN_TIMEOUT_MS,
      "SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS",
    ),
    usageTimeoutMs: parseStrictPositiveInt(
      env.SPECKIT_ACP_USAGE_TIMEOUT_MS,
      DEFAULT_USAGE_TIMEOUT_MS,
      "SPECKIT_ACP_USAGE_TIMEOUT_MS",
    ),
    usageCacheTtlMs: parsePositiveInt(
      env.SPECKIT_ACP_USAGE_CACHE_TTL_MS,
      DEFAULT_USAGE_CACHE_TTL_MS,
      "SPECKIT_ACP_USAGE_CACHE_TTL_MS",
    ),
    usageCooldownMs: parsePositiveInt(
      env.SPECKIT_ACP_USAGE_COOLDOWN_MS,
      DEFAULT_USAGE_COOLDOWN_MS,
      "SPECKIT_ACP_USAGE_COOLDOWN_MS",
    ),
    ...overrides,
  };
  if (!["127.0.0.1", "localhost", "::1"].includes(config.host)) {
    // Agents run with the user's credentials and can edit files: never expose them off-host.
    throw new Error(`Refusing to bind speckit-acp to non-loopback host ${config.host}`);
  }
  return config;
}

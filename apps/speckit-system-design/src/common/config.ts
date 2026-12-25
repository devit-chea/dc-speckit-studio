import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface SystemDesignConfig {
  host: string;
  port: number;
  /** Directory storing system-design.db & workspaces/<projectId>. Null keeps SQLite in-memory (tests). */
  stateDir: string | null;
  /** Explicit API key from SPECKIT_SYSTEM_DESIGN_API_KEY / SPECKIT_REST_API_KEY. */
  apiKey?: string;
  /** Comma-separated API keys from SPECKIT_SYSTEM_DESIGN_API_KEYS / SPECKIT_REST_API_KEYS. */
  apiKeys?: string[];
  /** File holding API key(s) (defaults to Studio's shared speckit-rest api-key file). */
  apiKeyFile: string;
  readonly: boolean;
  allowedOrigins: string[];
}

const DEFAULT_PORT = 8769;

function defaultXdgStateBase(env: NodeJS.ProcessEnv): string {
  return env.XDG_STATE_HOME || path.join(env.HOME || os.homedir(), ".local", "state");
}

export function defaultSystemDesignStateDir(env: NodeJS.ProcessEnv): string {
  if (env.SPECKIT_SYSTEM_DESIGN_STATE_DIR) return path.resolve(env.SPECKIT_SYSTEM_DESIGN_STATE_DIR);
  return path.join(defaultXdgStateBase(env), "speckit-system-design");
}

export function defaultApiKeyFile(env: NodeJS.ProcessEnv): string {
  if (env.SPECKIT_SYSTEM_DESIGN_API_KEY_FILE) return path.resolve(env.SPECKIT_SYSTEM_DESIGN_API_KEY_FILE);
  if (env.SPECKIT_REST_API_KEY_FILE) return path.resolve(env.SPECKIT_REST_API_KEY_FILE);
  return path.join(defaultXdgStateBase(env), "speckit-rest", "api-key");
}

function parseBool(raw: string | undefined): boolean {
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

function parseList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadSystemDesignConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<SystemDesignConfig> = {},
): SystemDesignConfig {
  const rawPort = env.SPECKIT_SYSTEM_DESIGN_PORT;
  const port = rawPort !== undefined && rawPort !== "" ? Number(rawPort) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid SPECKIT_SYSTEM_DESIGN_PORT: ${rawPort}`);
  }

  const envApiKeys = parseList(env.SPECKIT_SYSTEM_DESIGN_API_KEYS || env.SPECKIT_REST_API_KEYS);
  const envApiKey = (env.SPECKIT_SYSTEM_DESIGN_API_KEY || env.SPECKIT_REST_API_KEY || "").trim() || undefined;

  return {
    host: env.SPECKIT_SYSTEM_DESIGN_HOST || "127.0.0.1",
    port,
    stateDir: overrides.stateDir !== undefined ? overrides.stateDir : defaultSystemDesignStateDir(env),
    ...(envApiKey ? { apiKey: envApiKey } : {}),
    ...(envApiKeys.length > 0 ? { apiKeys: envApiKeys } : {}),
    apiKeyFile: defaultApiKeyFile(env),
    readonly: parseBool(env.SPECKIT_SYSTEM_DESIGN_READONLY),
    allowedOrigins: parseList(env.SPECKIT_SYSTEM_DESIGN_ALLOWED_ORIGINS || env.SPECKIT_REST_ALLOWED_ORIGINS),
    ...overrides,
  };
}

export interface LoadedApiKeys {
  hashes: Buffer[];
  source: "env" | "file" | "generated";
  keyCount: number;
}

export function sha256Buffer(raw: string): Buffer {
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function resolveApiKeys(config: SystemDesignConfig): LoadedApiKeys {
  const collected: string[] = [];
  if (config.apiKey) collected.push(config.apiKey);
  if (config.apiKeys) collected.push(...config.apiKeys);

  if (collected.length > 0) {
    const unique = [...new Set(collected.map((k) => k.trim()).filter(Boolean))];
    return {
      hashes: unique.map(sha256Buffer),
      source: "env",
      keyCount: unique.length,
    };
  }

  if (fs.existsSync(config.apiKeyFile)) {
    const raw = fs.readFileSync(config.apiKeyFile, "utf8").trim();
    let keys: string[] = [];
    if (raw.startsWith("[")) {
      try {
        const parsed = JSON.parse(raw) as Array<{ key?: unknown } | string>;
        for (const entry of parsed) {
          if (typeof entry === "string" && entry.trim()) keys.push(entry.trim());
          else if (entry && typeof entry === "object" && typeof entry.key === "string" && entry.key.trim()) {
            keys.push(entry.key.trim());
          }
        }
      } catch {
        keys = [];
      }
    } else {
      keys = raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
    }
    if (keys.length > 0) {
      return {
        hashes: keys.map(sha256Buffer),
        source: "file",
        keyCount: keys.length,
      };
    }
  }

  const dir = path.dirname(config.apiKeyFile);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const generated = `sk_sd_${crypto.randomBytes(24).toString("hex")}`;
  const tmp = `${config.apiKeyFile}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${generated}\n`, { mode: 0o600 });
  fs.renameSync(tmp, config.apiKeyFile);
  fs.chmodSync(config.apiKeyFile, 0o600);
  return {
    hashes: [sha256Buffer(generated)],
    source: "generated",
    keyCount: 1,
  };
}

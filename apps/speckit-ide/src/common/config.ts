import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface IdeConfig {
  host: string;
  port: number;
  restUrl: string;
  apiKey?: string;
  apiKeys?: string[];
  apiKeyFile: string;
  allowedOrigins: string[];
}

export interface LoadedApiKeys {
  hashes: Buffer[];
  source: "env" | "file" | "generated";
  keyCount: number;
}

const DEFAULT_PORT = 8770;
const DEFAULT_REST_URL = "http://127.0.0.1:8765";

function defaultXdgStateBase(env: NodeJS.ProcessEnv): string {
  return env.XDG_STATE_HOME || path.join(env.HOME || os.homedir(), ".local", "state");
}

export function defaultApiKeyFile(env: NodeJS.ProcessEnv): string {
  if (env.SPECKIT_IDE_API_KEY_FILE) return path.resolve(env.SPECKIT_IDE_API_KEY_FILE);
  if (env.SPECKIT_REST_API_KEY_FILE) return path.resolve(env.SPECKIT_REST_API_KEY_FILE);
  return path.join(defaultXdgStateBase(env), "speckit-rest", "api-key");
}

function parseList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadIdeConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<IdeConfig> = {},
): IdeConfig {
  const rawPort = env.SPECKIT_IDE_PORT;
  const port = rawPort !== undefined && rawPort !== "" ? Number(rawPort) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid SPECKIT_IDE_PORT: ${rawPort}`);
  }

  const envApiKeys = parseList(env.SPECKIT_IDE_API_KEYS || env.SPECKIT_REST_API_KEYS);
  const envApiKey = (env.SPECKIT_IDE_API_KEY || env.SPECKIT_REST_API_KEY || "").trim() || undefined;
  const restUrl = (env.SPECKIT_REST_URL || DEFAULT_REST_URL).replace(/\/+$/, "");

  return {
    host: env.SPECKIT_IDE_HOST || "127.0.0.1",
    port,
    restUrl,
    ...(envApiKey ? { apiKey: envApiKey } : {}),
    ...(envApiKeys.length > 0 ? { apiKeys: envApiKeys } : {}),
    apiKeyFile: defaultApiKeyFile(env),
    allowedOrigins: parseList(env.SPECKIT_IDE_ALLOWED_ORIGINS || env.SPECKIT_REST_ALLOWED_ORIGINS),
    ...overrides,
  };
}

export function sha256Buffer(raw: string): Buffer {
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function resolveApiKeys(config: IdeConfig): LoadedApiKeys {
  const collected: string[] = [];
  if (config.apiKey) collected.push(config.apiKey);
  if (config.apiKeys) collected.push(...config.apiKeys);

  if (collected.length > 0) {
    const unique = [...new Set(collected.map((k) => k.trim()).filter(Boolean))];
    return { hashes: unique.map(sha256Buffer), source: "env", keyCount: unique.length };
  }

  // Fallback to shared speckit-rest api-key file (or legacy token file)
  const candidateFiles = [
    config.apiKeyFile,
    path.join(path.dirname(config.apiKeyFile), "token"),
  ];
  for (const filePath of candidateFiles) {
    try {
      const content = fs.readFileSync(filePath, "utf8");
      const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"));
      if (lines.length > 0) {
        const unique = [...new Set(lines)];
        return { hashes: unique.map(sha256Buffer), source: "file", keyCount: unique.length };
      }
    } catch {
      // Try next file
    }
  }

  // Ephemeral random key if none configured (fail-closed)
  const generated = crypto.randomBytes(32).toString("hex");
  return { hashes: [sha256Buffer(generated)], source: "generated", keyCount: 1 };
}

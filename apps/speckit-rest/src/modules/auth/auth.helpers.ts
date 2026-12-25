import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Config } from "../../common/config.js";
import type { ApiKeyIdentity, ApiKeyInput } from "../../common/types.js";

export type { ApiKeyIdentity, ApiKeyInput };

export const AUTH_REALM = "speckit-rest";
export const BEARER_CHALLENGE = `Bearer realm="${AUTH_REALM}"`;
export const API_KEY_PREFIX = "sk";
export const API_KEY_MIN_LENGTH = 16;
export const API_KEY_NAME_MAX_CHARS = 100;

const API_KEY_FORMAT_RE = /^sk_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** Discriminated result of parsing an HTTP `Authorization` header for a Bearer credential. */
export type BearerHeaderParseResult =
  | { kind: "absent" }
  | { kind: "other-scheme" }
  | { kind: "malformed" }
  | { kind: "token"; token: string };

/** Parse an `Authorization` header into a strict Bearer credential outcome. */
export function parseBearerHeader(header: string | undefined): BearerHeaderParseResult {
  if (!header) return { kind: "absent" };
  const trimmed = header.trim();
  if (!trimmed) return { kind: "absent" };

  const spaceIdx = trimmed.search(/\s/);
  const scheme = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  if (scheme !== "bearer") return { kind: "other-scheme" };
  if (spaceIdx === -1) return { kind: "malformed" };

  const rest = trimmed.slice(spaceIdx).trim();
  if (!rest || /\s/.test(rest)) return { kind: "malformed" };
  return { kind: "token", token: rest };
}

export function sha256Digest(value: string): Buffer {
  return crypto.createHash("sha256").update(value).digest();
}

export function tokenMatches(expected: string, presented: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(expected), sha256Digest(presented));
}

/** Generate a 256-bit API key formatted as `sk_<16hex>_<43base64url>`. */
export function generateApiKey(): string {
  const id = crypto.randomBytes(8).toString("hex");
  const secret = crypto.randomBytes(32).toString("base64url");
  return `${API_KEY_PREFIX}_${id}_${secret}`;
}

/** Derive an opaque non-secret key ID from either a `sk_*` key or an arbitrary operator secret. */
export function deriveApiKeyId(rawKey: string): string {
  const match = API_KEY_FORMAT_RE.exec(rawKey);
  if (match) return match[1]!;
  return `ak_${crypto.createHash("sha256").update(`id:${rawKey}`).digest("hex").slice(0, 16)}`;
}

function validateApiKeyEntry(entry: ApiKeyInput): ApiKeyInput {
  const name = entry.name.trim();
  const key = entry.key.trim();
  if (!name || name.length > API_KEY_NAME_MAX_CHARS || CONTROL_CHARS_RE.test(name)) {
    throw new Error(
      `API key name must be non-empty, <= ${API_KEY_NAME_MAX_CHARS} chars, and contain no ASCII control characters`,
    );
  }
  if (key.length < API_KEY_MIN_LENGTH || /\s/.test(key) || CONTROL_CHARS_RE.test(key)) {
    throw new Error(
      `API key "${name}" must be at least ${API_KEY_MIN_LENGTH} characters with no whitespace or control characters`,
    );
  }
  return { name, key };
}

/** Validate and deduplicate a list of configured API key inputs, failing fast on duplicates or invalid entries. */
export function validateApiKeyInputs(entries: ApiKeyInput[]): ApiKeyInput[] {
  if (entries.length === 0) {
    throw new Error("At least one API key must be configured");
  }
  const seenHashes = new Set<string>();
  const validated: ApiKeyInput[] = [];
  for (const entry of entries) {
    const clean = validateApiKeyEntry(entry);
    const hashHex = sha256Digest(clean.key).toString("hex");
    if (seenHashes.has(hashHex)) {
      throw new Error(`Duplicate API key configured for "${clean.name}"`);
    }
    seenHashes.add(hashHex);
    validated.push(clean);
  }
  return validated;
}

/**
 * Parse comma-separated `SPECKIT_REST_API_KEYS` entries (`<key>` or `<name>:<key>`, split on the first colon only).
 */
export function parseApiKeysEnv(raw: string): ApiKeyInput[] {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const out: ApiKeyInput[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const item = parts[i]!;
    const colonIdx = item.indexOf(":");
    if (colonIdx !== -1) {
      const name = item.slice(0, colonIdx).trim();
      const key = item.slice(colonIdx + 1).trim();
      out.push(validateApiKeyEntry({ name, key }));
    } else {
      out.push(validateApiKeyEntry({ name: `key-${i + 1}`, key: item }));
    }
  }
  return out;
}

function writeKeyFileAtomically(filePath: string, key: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, `${key}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

/**
 * Resolve configured API keys from env (`SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEYS`)
 * or fall back to reading (or auto-creating with mode `0600`) `SPECKIT_REST_API_KEY_FILE`.
 */
export function resolveApiKeys(cfg: Pick<Config, "apiKey" | "apiKeys" | "apiKeyFile">): ApiKeyInput[] {
  const envEntries: ApiKeyInput[] = [];
  if (cfg.apiKey !== undefined) {
    envEntries.push({ name: "default", key: cfg.apiKey });
  }
  if (cfg.apiKeys !== undefined) {
    envEntries.push(...parseApiKeysEnv(cfg.apiKeys));
  }
  if (envEntries.length > 0) {
    return validateApiKeyInputs(envEntries);
  }

  let existingRaw: string | undefined;
  try {
    existingRaw = fs.readFileSync(cfg.apiKeyFile, "utf8").trim();
    const mode = fs.statSync(cfg.apiKeyFile).mode & 0o077;
    if (mode !== 0) {
      process.stderr.write(
        `warning: api key file ${cfg.apiKeyFile} is accessible by other users; run chmod 600\n`,
      );
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }

  if (existingRaw) {
    if (existingRaw.startsWith("[") || existingRaw.startsWith("{")) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(existingRaw);
      } catch (err) {
        throw new Error(
          `Invalid JSON in API key file ${cfg.apiKeyFile}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error(`API key file ${cfg.apiKeyFile} must contain a non-empty JSON array of { name, key } entries`);
      }
      const entries: ApiKeyInput[] = parsed.map((item, idx) => {
        if (!item || typeof item !== "object") {
          throw new Error(`Invalid entry at index ${idx} in API key file ${cfg.apiKeyFile}`);
        }
        const rec = item as Record<string, unknown>;
        return {
          name: typeof rec["name"] === "string" ? rec["name"] : "",
          key: typeof rec["key"] === "string" ? rec["key"] : "",
        };
      });
      return validateApiKeyInputs(entries);
    }
    return validateApiKeyInputs([{ name: "default", key: existingRaw }]);
  }

  const generated = generateApiKey();
  writeKeyFileAtomically(cfg.apiKeyFile, generated);
  return [{ name: "default", key: generated }];
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BrowserSpecKitRestClient, SpecKitRestError } from "./browser.js";

export { BrowserSpecKitRestClient, SpecKitRestError };

export interface ClientOptions {
  /** Base URL of speckit-rest (default http://127.0.0.1:8765). */
  baseUrl?: string;
  /** API key. If omitted, read from `SPECKIT_REST_API_KEY` or `apiKeyFile`. */
  apiKey?: string;
  /** Path to API key file (default ~/.local/state/speckit-rest/api-key). */
  apiKeyFile?: string;
  /** Custom fetch implementation (defaults to global fetch). */
  fetch?: typeof fetch;
}

export function defaultApiKeyPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SPECKIT_REST_API_KEY_FILE) return env.SPECKIT_REST_API_KEY_FILE;
  const base = env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state");
  return path.join(base, "speckit-rest", "api-key");
}

export function readApiKeyFile(filePath: string): string {
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (raw.startsWith("[")) {
    const parsed = JSON.parse(raw) as Array<{ key?: unknown }>;
    const first = parsed[0]?.key;
    if (typeof first === "string" && first.trim()) return first.trim();
  }
  return raw;
}

/** Node.js client extending BrowserSpecKitRestClient with env/key-file defaults. */
export class SpecKitRestClient extends BrowserSpecKitRestClient {
  constructor(opts: ClientOptions = {}) {
    const baseUrl = (opts.baseUrl ?? process.env.SPECKIT_REST_URL ?? "http://127.0.0.1:8765").replace(/\/+$/, "");
    const envKey = process.env.SPECKIT_REST_API_KEY;
    const apiKey = opts.apiKey ?? envKey ?? readApiKeyFile(opts.apiKeyFile ?? defaultApiKeyPath());
    super({ baseUrl, apiKey, fetch: opts.fetch });
  }
}

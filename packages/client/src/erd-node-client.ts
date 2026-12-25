import { defaultApiKeyPath, readApiKeyFile, type ClientOptions } from "./client.js";
import { BrowserErdClient } from "./erd-client.js";

export interface ErdClientOptions extends ClientOptions {
  /** Base URL of speckit-erd (default SPECKIT_ERD_URL or http://127.0.0.1:8768). */
  baseUrl?: string;
}

/** Node.js client targeting `speckit-erd` with env / shared Studio key-file defaults. */
export class ErdClient extends BrowserErdClient {
  constructor(opts: ErdClientOptions = {}) {
    const baseUrl = (opts.baseUrl ?? process.env.SPECKIT_ERD_URL ?? "http://127.0.0.1:8768").replace(/\/+$/, "");
    const envKey = process.env.SPECKIT_ERD_API_KEY ?? process.env.SPECKIT_REST_API_KEY;
    const apiKey =
      opts.apiKey ??
      envKey ??
      readApiKeyFile(opts.apiKeyFile ?? process.env.SPECKIT_ERD_API_KEY_FILE ?? defaultApiKeyPath());
    super({ baseUrl, apiKey, fetch: opts.fetch });
  }
}

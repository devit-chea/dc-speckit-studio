import { defaultApiKeyPath, readApiKeyFile, type ClientOptions } from "./client.js";
import { BrowserIdeClient } from "./ide-client.js";

export interface NodeIdeClientOptions extends Omit<ClientOptions, "baseUrl"> {
  /** Base URL of speckit-ide (default SPECKIT_IDE_URL or http://127.0.0.1:8770). */
  baseUrl?: string;
}

/** Node.js client targeting `speckit-ide` with env / shared Studio key-file defaults. */
export class NodeIdeClient extends BrowserIdeClient {
  constructor(opts: NodeIdeClientOptions = {}) {
    const baseUrl = (
      opts.baseUrl ??
      process.env.SPECKIT_IDE_URL ??
      "http://127.0.0.1:8770"
    ).replace(/\/+$/, "");
    const envKey = process.env.SPECKIT_IDE_API_KEY ?? process.env.SPECKIT_REST_API_KEY;
    const apiKey =
      opts.apiKey ??
      envKey ??
      readApiKeyFile(opts.apiKeyFile ?? process.env.SPECKIT_IDE_API_KEY_FILE ?? defaultApiKeyPath());
    super({
      baseUrl,
      apiKey,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  }
}

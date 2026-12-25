import { defaultApiKeyPath, readApiKeyFile, type ClientOptions } from "./client.js";
import { BrowserSystemDesignClient } from "./system-design-client.js";

export interface SystemDesignClientOptions extends Omit<ClientOptions, "baseUrl"> {
  /** Base URL of speckit-system-design (default SPECKIT_SYSTEM_DESIGN_URL or http://127.0.0.1:8769). */
  baseUrl?: string;
}

/** Node.js client targeting `speckit-system-design` with env / shared Studio key-file defaults. */
export class SpecKitSystemDesignClient extends BrowserSystemDesignClient {
  constructor(opts: SystemDesignClientOptions = {}) {
    const baseUrl = (
      opts.baseUrl ??
      process.env.SPECKIT_SYSTEM_DESIGN_URL ??
      "http://127.0.0.1:8769"
    ).replace(/\/+$/, "");
    const envKey = process.env.SPECKIT_SYSTEM_DESIGN_API_KEY ?? process.env.SPECKIT_REST_API_KEY;
    const apiKey =
      opts.apiKey ??
      envKey ??
      readApiKeyFile(opts.apiKeyFile ?? process.env.SPECKIT_SYSTEM_DESIGN_API_KEY_FILE ?? defaultApiKeyPath());
    super({
      baseUrl,
      apiKey,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });
  }
}

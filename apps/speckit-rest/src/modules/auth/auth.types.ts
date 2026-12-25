import type { ApiKeyIdentity, ApiKeyInput } from "../../common/types.js";

/** Configured API key inputs provided via the `API_KEY_OPTIONS` DI token. */
export interface ApiKeyOptions {
  keys: ApiKeyInput[];
}

/** Immutable in-memory API key record hashed once at startup (raw secret discarded). */
export interface ApiKeyRecord {
  id: string;
  name: string;
  hash: Buffer;
}

/** Per-request session metadata attached alongside `user: ApiKeyIdentity` by `ApiKeyAuthProvider`. */
export interface ApiKeySession {
  method: "api-key";
  keyId: string;
}

declare module "@nestjs/authentication" {
  interface AuthenticationTypes {
    user: ApiKeyIdentity;
  }
}

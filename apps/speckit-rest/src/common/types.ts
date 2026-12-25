/** Verified caller identity attached to every authenticated HTTP request (unscoped). */
export interface ApiKeyIdentity {
  keyId: string;
  name: string;
}

/** Declarative API key input supplied via environment variables, key file, or programmatic options. */
export interface ApiKeyInput {
  name: string;
  key: string;
}

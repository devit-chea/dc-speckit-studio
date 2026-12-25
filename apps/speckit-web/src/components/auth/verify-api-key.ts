import { SpecKitRestError, type ServerInfo } from "@speckit-studio/client/browser";
import { createClient } from "../../api";

export interface VerifyApiKeyClientLike {
  serverInfo: () => Promise<ServerInfo>;
}

export interface VerifyApiKeyInput {
  baseUrl: string;
  apiKey: string;
  createClientFn?: (baseUrl: string, apiKey: string) => VerifyApiKeyClientLike;
}

export type VerifyApiKeyResult =
  | { ok: true; apiKey: string; serverInfo: ServerInfo }
  | { ok: false; kind: "empty" | "unauthorized" | "unreachable"; message: string };

export const INVALID_API_KEY_MESSAGE = "Invalid API key. Check the key and try again.";
export const UNREACHABLE_SERVER_MESSAGE =
  "Cannot reach speckit-rest. Confirm the server is running and check Server endpoints.";
export const REVOKED_SAVED_KEY_MESSAGE = "Your saved API key is no longer valid. Sign in with a new key.";

/** True when an API error indicates missing, invalid, or revoked API-key credentials. */
export function isUnauthorizedError(err: unknown): boolean {
  return err instanceof SpecKitRestError && (err.status === 401 || err.code === "unauthorized");
}

/**
 * Verifies a candidate API key against `GET /v1/server/info` before saving it to browser storage.
 * Trims surrounding whitespace and never echoes the raw key in returned error messages.
 */
export async function verifyApiKeyConnection({
  baseUrl,
  apiKey,
  createClientFn = createClient,
}: VerifyApiKeyInput): Promise<VerifyApiKeyResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      ok: false,
      kind: "empty",
      message: "Enter an API key to sign in.",
    };
  }

  const trimmedBaseUrl = baseUrl.trim();
  try {
    const client = createClientFn(trimmedBaseUrl, trimmedKey);
    const serverInfo = await client.serverInfo();
    return {
      ok: true,
      apiKey: trimmedKey,
      serverInfo,
    };
  } catch (err) {
    if (isUnauthorizedError(err)) {
      return {
        ok: false,
        kind: "unauthorized",
        message: INVALID_API_KEY_MESSAGE,
      };
    }
    return {
      ok: false,
      kind: "unreachable",
      message: UNREACHABLE_SERVER_MESSAGE,
    };
  }
}

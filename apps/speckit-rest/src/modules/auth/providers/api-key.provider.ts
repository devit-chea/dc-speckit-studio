import crypto from "node:crypto";
import { Inject, Injectable, type ExecutionContext } from "@nestjs/common";
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
  type AuthenticationResult,
} from "@nestjs/authentication";
import { API_KEY_OPTIONS } from "../../../common/tokens.js";
import type { ApiKeyIdentity } from "../../../common/types.js";
import { TelemetryContext } from "../../telemetry/telemetry-context.service.js";
import {
  BEARER_CHALLENGE,
  deriveApiKeyId,
  parseBearerHeader,
  sha256Digest,
  validateApiKeyInputs,
} from "../auth.helpers.js";
import type { ApiKeyOptions, ApiKeyRecord, ApiKeySession } from "../auth.types.js";

/**
 * Single unscoped API-key authentication provider (`order: 0`).
 * Hashes configured keys once at startup (discarding raw secrets) and verifies
 * `Authorization: Bearer <api-key>` via constant-time SHA-256 comparison across all records.
 */
@Injectable()
export class ApiKeyAuthProvider extends AuthenticationProvider<ApiKeyIdentity, ApiKeySession> {
  private readonly records: readonly ApiKeyRecord[];

  constructor(
    @Inject(API_KEY_OPTIONS) options: ApiKeyOptions,
    @Inject(TelemetryContext) private readonly telemetryContext: TelemetryContext,
    @Inject(AuthenticationRegistry) registry: AuthenticationRegistry,
  ) {
    super();
    const validated = validateApiKeyInputs(options.keys);
    this.records = validated.map((entry) => ({
      id: deriveApiKeyId(entry.key),
      name: entry.name,
      hash: sha256Digest(entry.key),
    }));
    registry.registerProvider(this, { order: 0 });
  }

  override authenticate(context: ExecutionContext): AuthenticationResult<ApiKeyIdentity, ApiKeySession> | null {
    const parsed = parseBearerHeader(this.header(context, "authorization"));
    if (parsed.kind === "absent" || parsed.kind === "other-scheme") {
      return null;
    }
    if (parsed.kind === "malformed") {
      throw new AuthenticationError("Missing or invalid API key", {
        code: "unauthorized",
        challenge: BEARER_CHALLENGE,
      });
    }

    const presentedHash = sha256Digest(parsed.token);
    let matched: ApiKeyRecord | undefined;
    for (const record of this.records) {
      if (crypto.timingSafeEqual(record.hash, presentedHash) && !matched) {
        matched = record;
      }
    }
    if (!matched) {
      throw new AuthenticationError("Missing or invalid API key", {
        code: "unauthorized",
        challenge: BEARER_CHALLENGE,
      });
    }

    const user: ApiKeyIdentity = { keyId: matched.id, name: matched.name };
    const req = context.switchToHttp().getRequest<object | undefined>();
    if (req) {
      this.telemetryContext.setAuth(user, req);
    }

    return {
      user,
      session: {
        method: "api-key",
        keyId: matched.id,
      },
    };
  }

  override challenge(): string {
    return BEARER_CHALLENGE;
  }
}

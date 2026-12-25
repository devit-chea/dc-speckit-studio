import { HttpException, Inject, Injectable, type ExecutionContext, type Type } from "@nestjs/common";
import { AuthenticationError, AuthenticationRegistry } from "@nestjs/authentication";
import { HttpAdapterHost } from "@nestjs/core";
import { getStorageToken, type ThrottlerStorage } from "@nestjs/throttler";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import type { ApiKeyIdentity } from "../../common/types.js";
import { BEARER_CHALLENGE } from "./auth.helpers.js";

const RATE_LIMIT_WINDOW_MS = 60_000;

interface HttpRequestLike {
  user?: ApiKeyIdentity | null;
  method?: string;
  originalUrl?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
}

/** Minimal public-API `ExecutionContext` wrapper for non-controller HTTP entry points. */
function createHttpExecutionContext(req: unknown, res: unknown): ExecutionContext {
  const args = [req, res] as unknown[];
  const httpArgs = {
    getRequest: <T = unknown>() => req as T,
    getResponse: <T = unknown>() => res as T,
    getNext: <T = unknown>() => undefined as T,
  };
  return {
    getClass: <T = unknown>() => Object as unknown as Type<T>,
    getHandler: () => (() => undefined),
    getArgs: <T extends unknown[] = unknown[]>() => args as T,
    getArgByIndex: <T = unknown>(index: number) => args[index] as T,
    switchToHttp: () => httpArgs,
    switchToRpc: () => {
      throw new Error("RPC context unavailable");
    },
    switchToWs: () => {
      throw new Error("WS context unavailable");
    },
    getType: <TContext extends string = "http">() => "http" as TContext,
  };
}

/**
 * Shared adapter-agnostic request security gate invoking the official `AuthenticationRegistry`
 * providers and per-key `ThrottlerStorage` rate limiting.
 * Used by the 93 dynamically mounted CLI routes (`CommandsModule`), pre-guard error gating
 * (`ApiExceptionFilter`), and `ApiKeyRateLimitGuard`.
 */
@Injectable()
export class RequestSecurityService {
  constructor(
    @Inject(AuthenticationRegistry) private readonly registry: AuthenticationRegistry,
    @Inject(getStorageToken()) private readonly throttlerStorage: ThrottlerStorage,
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
  ) {}

  private setChallenge(res: unknown, challenge?: string): void {
    const header = challenge ?? BEARER_CHALLENGE;
    this.adapterHost.httpAdapter?.setHeader(res, "WWW-Authenticate", header);
  }

  /** Enforce per-key sliding-window rate limiting and attach `Retry-After` on 429. */
  async enforceRateLimit(actor: ApiKeyIdentity, res: unknown): Promise<void> {
    if (this.config.rateLimit <= 0) return;

    const record = await this.throttlerStorage.increment(
      `key:${actor.keyId}`,
      RATE_LIMIT_WINDOW_MS,
      this.config.rateLimit,
      0,
      "default",
    );
    if (record.isBlocked) {
      const retryAfterSec = Math.max(1, record.timeToBlockExpire || record.timeToExpire);
      this.adapterHost.httpAdapter?.setHeader(res, "Retry-After", String(retryAfterSec));
      throw new HttpException("Rate limit exceeded; retry later", 429);
    }
  }

  /** Authenticate via `AuthenticationRegistry` and apply per-key rate limiting. */
  async enforce(req: unknown, res: unknown): Promise<ApiKeyIdentity> {
    const request = req as HttpRequestLike;
    const context = createHttpExecutionContext(req, res);

    let actor: ApiKeyIdentity | undefined;
    try {
      for (const provider of this.registry.providers) {
        const result = await provider.authenticate(context);
        if (result?.user) {
          actor = result.user as ApiKeyIdentity;
          break;
        }
      }
    } catch (err) {
      if (err instanceof AuthenticationError) {
        this.setChallenge(res, err.challenge);
      }
      throw err;
    }

    if (!actor) {
      this.setChallenge(res, BEARER_CHALLENGE);
      throw new AuthenticationError("Missing or invalid API key", {
        code: "unauthorized",
        challenge: BEARER_CHALLENGE,
      });
    }

    request.user = actor;
    await this.enforceRateLimit(actor, res);
    return actor;
  }
}

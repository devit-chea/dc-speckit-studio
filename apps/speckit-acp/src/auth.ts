import crypto from "node:crypto";

export type Scope = "read" | "write" | "admin";

export interface Principal {
  token: string;
  scope: Scope;
  /** speckit-rest is running read-only: nothing may be changed, whatever the scope. */
  isServerReadonly: boolean;
}

/** Checks a bearer token; returns null when it is not accepted. */
export interface TokenVerifier {
  verify(token: string): Promise<Principal | null>;
}

const VERIFY_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 60_000;
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
 * Delegates API key checks to speckit-rest (`GET /v1/server`), so the gateway has
 * no secret of its own and server read-only mode stays defined in one place.
 */
export class RestTokenVerifier implements TokenVerifier {
  private readonly cache = new Map<string, { principal: Principal | null; expiresAt: number }>();

  constructor(
    private readonly restUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async verify(token: string): Promise<Principal | null> {
    const key = crypto.createHash("sha256").update(token).digest("hex");
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.principal;

    const res = await this.fetchImpl(`${this.restUrl}/v1/server`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    let principal: Principal | null = null;
    if (res.ok) {
      const body = (await res.json()) as {
        readonly?: boolean;
        auth?: { keyId?: string; name?: string; scope?: Scope };
      };
      const isServerReadonly = Boolean(body.readonly);
      const scope: Scope | undefined =
        body.auth?.scope === "read" || body.auth?.scope === "write" || body.auth?.scope === "admin"
          ? body.auth.scope
          : body.auth?.keyId
            ? isServerReadonly
              ? "read"
              : "admin"
            : undefined;
      if (scope) {
        principal = { token, scope, isServerReadonly };
      }
    } else if (res.status !== 401 && res.status !== 403) {
      // Upstream trouble is not a verdict on the key: don't cache it.
      throw new Error(`speckit-rest API key check failed (HTTP ${res.status})`);
    }
    this.cache.set(key, { principal, expiresAt: Date.now() + CACHE_TTL_MS });
    return principal;
  }
}

export function canWrite(principal: Principal): boolean {
  return principal.scope !== "read" && !principal.isServerReadonly;
}

export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  return match?.[1] ?? null;
}

/** DNS-rebinding guard: only loopback Host headers are served. */
export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const hostname = hostHeader.startsWith("[") ? hostHeader.slice(0, hostHeader.indexOf("]") + 1) : hostHeader.split(":")[0];
  return LOOPBACK_HOSTNAMES.has((hostname ?? "").toLowerCase());
}

/** Browsers may only call from the same origin or an explicitly allowed one. */
export function isAllowedOrigin(origin: string | undefined, hostHeader: string | undefined, allowed: string[]): boolean {
  if (origin === undefined) return true;
  const normalized = origin.toLowerCase();
  const host = (hostHeader ?? "").toLowerCase();
  if (normalized === `http://${host}` || normalized === `https://${host}`) return true;
  return allowed.includes(origin);
}

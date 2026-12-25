# Contract: Spec Kit REST Authentication & Security Pipeline

**Feature**: `014-nestjs-authentication` | **Date**: 2026-12-05

## 1. HTTP Wire Contract (100% Backward-Compatible)

No external HTTP routes, headers, status codes, or JSON error envelopes change. All clients (`apps/speckit-web`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-sandbox`, `@speckit-studio/client`) continue authenticating identically.

### Request Header

- `Authorization: Bearer <token>` (case-insensitive `Bearer` scheme; leading/trailing whitespace trimmed).

### Deterministic Security Precedence & Error Envelopes

Every incoming HTTP request is evaluated in this exact order:

| Stage | Condition | Status | Response Headers | JSON Body |
| --- | --- | --- | --- | --- |
| 1. Loopback `Host` (`LocalhostPerimeterMiddleware`) | `Host` not in `{127.0.0.1, localhost, [::1]}` (with/without bound port) + `extraHosts` | `403` | `content-type: application/json; charset=utf-8` | `{ "ok": false, "error": { "code": "bad_host", "message": "Host header not allowed" } }` |
| 2. Loopback `Origin` (`LocalhostPerimeterMiddleware`) | `Origin` present, not same-origin, not in `config.allowedOrigins` | `403` | `content-type: application/json; charset=utf-8` | `{ "ok": false, "error": { "code": "bad_origin", "message": "Cross-origin requests are not allowed" } }` |
| 3. Public Bypass | Controller decorated with `@Public()` (`GET /healthz`) or offline Scalar plugin (`GET /docs*`) | Pass | — | Route handler response |
| 4. Authentication (`AuthenticationGuard` / `RequestSecurityService` via `AuthenticationRegistry`) | Missing, malformed, non-Bearer, unknown, expired, or revoked token (including on unmatched routes and pre-guard malformed/oversized body-parse errors via `ApiExceptionFilter`) | `401` | `WWW-Authenticate: Bearer realm="speckit-rest"` | `{ "ok": false, "error": { "code": "unauthorized", "message": "Missing or invalid bearer token" } }` |
| 5. Session Route Confinement (`SessionRouteGuard` / `RequestSecurityService` via `SessionIsolationPolicy.accessRoute`) | `scope === "session"` calling disallowed route or another project | `403` | — | `{ "ok": false, "error": { "code": "forbidden", "message": "...", "details": { "reason": "session_token_route" } } }` |
| 6. Per-Token Rate Limiting (`TokenRateLimitGuard` / `RequestSecurityService` via `ThrottlerStorage`) | `config.rateLimit > 0` and requests in 60s window for `token:${actor.name}` exceed limit | `429` | `Retry-After: <seconds>` | `{ "ok": false, "error": { "code": "rate_limited", "message": "Rate limit exceeded; retry later" } }` |
| 7. Policy Authorization (`AuthorizationGuard` / `CommandExecutorService`) | Missing `@Can()` (deny-by-default), insufficient scope, or `readonly` mode mutation | `403` | — | `{ "ok": false, "error": { "code": "insufficient_scope" \| "read_only_mode" \| "forbidden", "message": "..." } }` |
| 8. Unmatched Route (`ApiExceptionFilter`) | Authenticated, session-allowed, non-throttled request to unknown route | `404` | — | `{ "ok": false, "error": { "code": "not_found", "message": "Route not found" } }` |

## 2. Internal NestJS Module & Provider Contracts

### Module Registration (`AuthModule`)

```ts
imports: [
  AuthenticationModule.forRoot({ isGlobal: true, globalGuard: false }),
  AuthorizationModule.forRoot({
    isGlobal: true,
    globalGuard: false,
    policies: [ServerAccessPolicy, SessionIsolationPolicy, JobPolicy],
  }),
  ThrottlerModule.forRootAsync({ ... }),
]
providers: [
  SessionTokenStore,
  StaticBearerTokenProvider,      // registers at order 0 in AuthenticationRegistry
  SessionBearerTokenProvider,     // registers at order 1 in AuthenticationRegistry
  RequestSecurityService,         // shared gate for 93 dynamic CLI routes & 404 anti-enumeration
  LocalhostPerimeterMiddleware,   // Host + Origin only
  { provide: APP_GUARD, useExisting: AuthenticationGuard },
  { provide: APP_GUARD, useClass: SessionRouteGuard },
  { provide: APP_GUARD, useClass: TokenRateLimitGuard },
  { provide: APP_GUARD, useExisting: AuthorizationGuard },
]
```

### Registered Providers (`AuthenticationRegistry`)

| Order | Provider Class | Accepts | Returns | Rejects |
| --- | --- | --- | --- | --- |
| `0` | `StaticBearerTokenProvider` | Primary token (`scope: "admin"`) + configured `scopedTokens` (`read` \| `write` \| `admin`) | `{ user: AuthContext, session: { method: "static-token", tokenName } }` or `null` on miss/absent | `AuthenticationError` on malformed `Bearer` header |
| `1` | `SessionBearerTokenProvider` | Active non-expired token in `SessionTokenStore` (`scope: "session"`, `projectId`) | `{ user: AuthContext, session: { method: "session-token", sessionTokenId, projectId, expiresAt } }` or `null` if header absent/non-Bearer | `AuthenticationError` when Bearer token matched neither static nor session stores |

Both providers return `challenge(): string` = `'Bearer realm="speckit-rest"'`.

### Controller Decorator Contract

- Public controller routes: `@Public()` from `@nestjs/authentication` (recognized natively by both `AuthenticationGuard` and `AuthorizationGuard`).
- Authenticated caller injection: `@CurrentUser() actor: AuthContext` from `@nestjs/authentication` (typed via `AuthenticationTypes` module augmentation).
- Authorization decorators (`@AllowRead()`, `@AllowWrite()`, `@AllowProjectRead()`, `@AllowProjectWrite()`, `@AllowNonSessionRead()`, `@AllowNonSessionWrite()`, `@AllowWriteWhenReadonly()`) remain exported from `apps/speckit-rest/src/modules/auth/auth.decorators.ts`.

### Telemetry Contract

- Every HTTP request produces **exactly one** JSONL line in `SPECKIT_REST_TELEMETRY_LOG` (when configured) on response `finish`.
- Authenticated requests record `{ tokenName: actor.name, scope: actor.scope }`; unauthenticated / `@Public()` / perimeter-rejected requests record `{ tokenName: "anonymous", scope: "read" }`.
- Raw bearer tokens MUST NEVER appear in telemetry logs, structured errors, or server logs.

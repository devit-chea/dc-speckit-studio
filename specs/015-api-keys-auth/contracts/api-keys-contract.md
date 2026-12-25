# Contract: Spec Kit REST Simple API-Keys Authentication

**Feature**: `015-api-keys-auth` | **Date**: 2026-12-05

## 1. HTTP Wire Contract

### Authentication Header

- `Authorization: Bearer <api-key>` (case-insensitive `Bearer` scheme; trimmed single-segment value).
- Auto-generated local key format: `sk_<16 lowercase hex>_<43 base64url chars>` (256-bit secret).
- Operator-configured cloud/env keys: any secret string `>= 16` characters without whitespace.

### Deterministic Security Precedence & Error Envelopes

Every incoming HTTP request is evaluated in this exact order:

| Stage | Condition | Status | Response Headers | JSON Body |
| --- | --- | --- | --- | --- |
| 1. Browser `Origin` (`OriginPerimeterMiddleware`) | `Origin` present, not same-origin (`http(s)://<host>`), not in `SPECKIT_REST_ALLOWED_ORIGINS` | `403` | `content-type: application/json; charset=utf-8` | `{ "ok": false, "error": { "code": "bad_origin", "message": "Cross-origin requests are not allowed" } }` |
| 2. Public Bypass | `@Public()` controller route (`GET /healthz`) or offline Scalar plugin (`GET /docs*`) | Pass | — | Route handler response |
| 3. API-Key Authentication (`AuthenticationGuard` / `RequestSecurityService` via `ApiKeyAuthProvider`) | Missing, malformed, non-Bearer, or unrecognized API key (including on unmatched routes & pre-guard body-parse errors via `ApiExceptionFilter`) | `401` | `WWW-Authenticate: Bearer realm="speckit-rest"` | `{ "ok": false, "error": { "code": "unauthorized", "message": "Missing or invalid API key" } }` |
| 4. Per-Key Rate Limiting (`ApiKeyRateLimitGuard` / `RequestSecurityService` via `ThrottlerStorage`) | `config.rateLimit > 0` and requests in 60s window for `key:${actor.keyId}` exceed limit | `429` | `Retry-After: <seconds>` | `{ "ok": false, "error": { "code": "rate_limited", "message": "Rate limit exceeded; retry later" } }` |
| 5. Read-Only Mode (`ReadOnlyGuard` / `CommandExecutorService`) | `config.readonly === true` on a `@Mutating()` route or non-read CLI command | `403` | — | `{ "ok": false, "error": { "code": "read_only_mode", "message": "Server is running in read-only mode" } }` |
| 6. Unmatched Route (`ApiExceptionFilter`) | Authenticated, non-throttled request to unknown route | `404` | — | `{ "ok": false, "error": { "code": "not_found", "message": "Route not found" } }` |

### Removed Endpoints & Error Codes

- **Removed endpoints**: `POST /v1/session-tokens` and `DELETE /v1/session-tokens/:id` (now return `404 not_found` for authenticated callers, `401 unauthorized` for unauthenticated callers).
- **Removed error codes / details**: `insufficient_scope`, `details.reason = "session_token_route"`.
- **Updated `GET /v1/server` response**: `auth` field returns `{ keyId: string, name: string }` (replaces `{ name, scope, projectId? }`).

## 2. Environment & File Provisioning Contract

| Variable | Default | Format / Behavior |
| --- | --- | --- |
| `SPECKIT_REST_API_KEY` | *(none)* | Single API key (`>= 16` chars, assigned `name: "default"`). |
| `SPECKIT_REST_API_KEYS` | *(none)* | Comma-separated API keys (`<key>` or `<name>:<key>`, each key `>= 16` chars). Combined with `SPECKIT_REST_API_KEY` if both are set. |
| `SPECKIT_REST_API_KEY_FILE` | `$XDG_STATE_HOME/speckit-rest/api-key` (or `~/.local/state/speckit-rest/api-key`) | Used when neither `SPECKIT_REST_API_KEY` nor `SPECKIT_REST_API_KEYS` is set. Reads either a plain single-line key or JSON `[{ "name": "...", "key": "..." }]`. Auto-creates a `sk_<16hex>_<43base64url>` key with mode `0600` (`0700` dir) when missing; warns on permissive permissions. |

**Removed environment variables**: `SPECKIT_REST_TOKEN`, `SPECKIT_REST_TOKEN_FILE`, `SPECKIT_REST_TOKENS_FILE`.

## 3. Internal NestJS Module & Decorator Contract (`AuthModule`)

```ts
imports: [
  AuthenticationModule.forRoot({ isGlobal: true, globalGuard: false }),
  ThrottlerModule.forRootAsync({ ... }),
]
providers: [
  ApiKeyAuthProvider,           // registers at order 0 in AuthenticationRegistry
  RequestSecurityService,       // shared gate for 93 dynamic CLI routes & pre-guard error/404 filter
  OriginPerimeterMiddleware,    // browser Origin/CORS guard only
  { provide: APP_GUARD, useExisting: AuthenticationGuard },
  { provide: APP_GUARD, useClass: ApiKeyRateLimitGuard },
  { provide: APP_GUARD, useClass: ReadOnlyGuard },
]
```

- Public routes: `@Public()` from `@nestjs/authentication`.
- Caller injection: `@CurrentUser() actor: ApiKeyIdentity` from `@nestjs/authentication`.
- Mutating routes: `@Mutating()` from `apps/speckit-rest/src/modules/auth/auth.decorators.ts` (blocked only when `config.readonly === true`).
- Read routes & undecorated routes: require no decorator; automatically protected fail-closed by global `AuthenticationGuard`.

## 4. Workspace Client SDK Contract (`@speckit-studio/client`)

- `BrowserSpecKitRestClient({ baseUrl, apiKey, fetch? })` sends `Authorization: Bearer ${apiKey}`.
- `SpecKitRestClient({ baseUrl?, apiKey?, apiKeyFile?, fetch? })` resolves `apiKey` from `opts.apiKey ?? process.env.SPECKIT_REST_API_KEY ?? readApiKeyFile(opts.apiKeyFile ?? defaultApiKeyPath())`.
- `ServerInfo.auth`: `{ keyId: string; name: string }`.
- Removed from client: `createSessionToken`, `revokeSessionToken`, `IssuedSessionToken`, `TokenScope`, `defaultTokenPath`, `readTokenFile`.

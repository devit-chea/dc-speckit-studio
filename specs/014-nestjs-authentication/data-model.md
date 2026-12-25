# Data Model: Official NestJS Authentication Rework for Spec Kit REST

**Feature**: `014-nestjs-authentication` | **Date**: 2026-12-05

This feature performs an architectural rework of the authentication layer in `apps/speckit-rest` with zero database schema changes and zero wire-protocol breaking changes. All persisted and in-memory entities preserve existing structures while adopting `@nestjs/authentication` types and contracts.

## 1. `AuthContext` (Authenticated Caller / `AuthenticationTypes["user"]`)

Augmented onto `@nestjs/authentication`'s `AuthenticationTypes` interface so `@CurrentUser()` and `AuthenticationContext` resolve this exact type natively across controllers and services.

| Field | Type | Required | Constraints / Rules |
| --- | --- | --- | --- |
| `name` | `string` | Yes | `"primary"` for primary token, configured `name` for scoped tokens, or validated `label` for session tokens |
| `scope` | `"read" \| "write" \| "admin" \| "session"` | Yes | Privilege tier evaluated by `@nestjs/authorization` policies (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`) |
| `projectId` | `string` | Conditional | Present iff `scope === "session"`; confines the caller to that single project ID |

## 2. `BearerAuthSession` (`AuthenticationResult["session"]`)

Per-request credential metadata attached by the winning `AuthenticationProvider` alongside `user: AuthContext`.

| Variant | Fields | Description |
| --- | --- | --- |
| Static token session | `method: "static-token"`, `tokenName: string` | Resolved by `StaticBearerTokenProvider` (order `0`) from primary or scoped tokens |
| Session token session | `method: "session-token"`, `sessionTokenId: string`, `projectId: string`, `expiresAt: string` | Resolved by `SessionBearerTokenProvider` (order `1`) from `SessionTokenStore` |

## 3. `AuthOptions` (Configured Static Token Sources)

Provided via `AUTH_OPTIONS` DI token in `AppModule.forRoot(...)`.

| Field | Type | Required | Source / Validation |
| --- | --- | --- | --- |
| `token` | `string` | Yes | `SPECKIT_REST_TOKEN` env var or `SPECKIT_REST_TOKEN_FILE` (auto-created with mode `0600` inside `0700` dir, `>= 32` chars; warns on permissive mode) |
| `scopedTokens` | `ScopedToken[]` | Yes | Optional `SPECKIT_REST_TOKENS_FILE` JSON array (`{ name, token (>= 16 chars), scope: "read" \| "write" \| "admin" }`), defaults to `[]` |
| `extraHosts` | `string[]` | No | Optional additional loopback `Host` header entries for tests/embedded callers |

## 4. `SessionTokenRecord` (In-Memory Ephemeral Store)

Managed by `SessionTokenStore` (unchanged storage semantics; never persisted to disk, raw secret never stored or logged).

| Field | Type | Constraints |
| --- | --- | --- |
| `id` | `string` | `st_<16 hex chars>` |
| `tokenHash` | `Buffer` | 32-byte SHA-256 digest of the raw 32-byte base64url secret; verified via `crypto.timingSafeEqual` |
| `projectId` | `string` | Validated registered project ID at issuance time |
| `label` | `string` | Non-empty, max `100` chars, no ASCII control chars (`\u0000-\u001f`, `\u007f`) |
| `scope` | `"session"` | Fixed least-privilege session scope |
| `createdAt` | `string` | ISO-8601 UTC timestamp |
| `expiresAt` | `string` | ISO-8601 UTC timestamp (`createdAt + 24h`) |
| `expiresAtMs` | `number` | Epoch ms used for lazy expiry pruning (`max 100` live records; excess rejects with `429 rate_limited`) |

### Session Token State Transitions

```text
  POST /v1/session-tokens (write/admin non-session caller)
         │
         ▼
     [ACTIVE] ──── valid Bearer presentation ───► SessionBearerTokenProvider returns AuthContext (scope: "session")
      │    │
      │    ├─── DELETE /v1/session-tokens/:id ──► [REVOKED] (deleted from Map) ──► 401 unauthorized
      │
      └──────── clock >= expiresAtMs ───────────► [EXPIRED] (pruned on access) ──► 401 unauthorized
```

## 5. `BearerHeaderParseResult` (Credential Extraction Value)

Returned by pure helper `parseBearerHeader(header: string | undefined)`:

| Input | Result | Provider Action |
| --- | --- | --- |
| Missing / empty header | `{ kind: "absent" }` | Provider returns `null` (guard fails `401` + `WWW-Authenticate` unless `@Public()`) |
| Non-Bearer scheme (e.g., `Basic ...`) | `{ kind: "other-scheme" }` | Provider returns `null` (guard fails `401` + `WWW-Authenticate`) |
| `Bearer` with empty/whitespace/multi-segment token | `{ kind: "malformed" }` | Provider throws `AuthenticationError` (`401` + `WWW-Authenticate`) |
| `Bearer <token>` (case-insensitive scheme, trimmed) | `{ kind: "token", token: string }` | Provider verifies token in constant time |

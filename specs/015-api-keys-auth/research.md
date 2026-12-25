# Phase 0 Research: Simple API-Keys Authentication for Spec Kit REST

**Feature**: `015-api-keys-auth` | **Date**: 2026-12-05

## 1. Official `@nestjs/authentication` Provider Strategy for Config/File API Keys

- **Decision**: Implement a single `ApiKeyAuthProvider` extending `@nestjs/authentication`'s `AuthenticationProvider<ApiKeyIdentity, ApiKeySession>` (registered in `AuthenticationRegistry` at `order: 0`) that:
  - Extracts `Authorization: Bearer <api-key>` (case-insensitive `Bearer` scheme) via `parseBearerHeader`.
  - Auto-generates local default keys using the same high-entropy structured format as `@nestjs/authentication`'s `ApiKeyProvider` (`sk_<16hex>_<43base64url>` — 64 bits opaque key ID + 256 bits base64url secret).
  - Accepts **both** `sk_<16hex>_<43base64url>` keys and operator-supplied arbitrary secrets (`>= 16` chars) from `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, or `SPECKIT_REST_API_KEY_FILE`.
  - Hashes every configured key once at startup into an in-memory `ApiKeyRecord` (`{ id, name, hash: Buffer }`) so raw secrets are never retained in provider memory or logged.
  - Verifies presented keys via constant-time `crypto.timingSafeEqual(sha256(presented), record.hash)` across all configured key records without short-circuiting, returning `{ user: { keyId: record.id, name: record.name }, session: { method: "api-key", keyId: record.id } }` and recording identity into `TelemetryContext`.
  - Rejects malformed, empty, or unrecognized Bearer values with `AuthenticationError("Missing or invalid API key", { code: "unauthorized", challenge: 'Bearer realm="speckit-rest"' })`.
- **Rationale**:
  - Directly uses `@nestjs/authentication` (`AuthenticationModule`, `AuthenticationRegistry`, `AuthenticationGuard`, `@Public()`, `@CurrentUser()`) with zero custom auth middleware or multi-provider complexity.
  - Unlike extending `@nestjs/authentication`'s `ApiKeyProvider` directly (whose `API_KEY_PATTERN` strictly rejects any secret not matching `/^([a-z][a-z0-9]{0,15})_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/`), this provider supports both auto-generated `sk_<id>_<secret>` keys and simple operator-chosen cloud secrets (`SPECKIT_REST_API_KEY=...`) without friction.
  - Because `keyId` for arbitrary secrets is derived deterministically as `ak_<first 16 hex of sha256("id:" + rawKey)>`, rate limiting and telemetry get a stable opaque key identifier that never leaks the raw secret.
- **Alternatives considered**:
  - Extending `@nestjs/authentication`'s `ApiKeyProvider` directly: Forces every cloud operator to generate regex-compliant `sk_<16hex>_<43base64url>` keys manually and rejects simple 32-char secrets from secret managers (`openssl rand -hex 24`). Rejected for usability while preserving its exact `sk_<16hex>_<43base64url>` format for auto-generated keys.
  - Supporting `X-API-Key` header in addition to `Authorization: Bearer`: User explicitly selected `Authorization: Bearer <api-key>` only (`Q2: A`), matching RFC 6750, Scalar OpenAPI `bearerAuth`, and existing client headers.

## 2. Config & File Provisioning (No HTTP CRUD Endpoints)

- **Decision**: Support three clean, declarative configuration inputs with zero HTTP key-management endpoints (`Q1: B`):
  1. `SPECKIT_REST_API_KEY`: Single API key string (`>= 16` chars, assigned `name: "default"`). Ideal for single-key cloud/container deployments.
  2. `SPECKIT_REST_API_KEYS`: Comma-separated list of API keys (`>= 16` chars each), supporting either `<key>` (named `"key-1"`, `"key-2"`, ...) or `<name>:<key>` (e.g., `ci:sk_...,web:sk_...`). Ideal for multi-client cloud/container deployments with per-key rate-limit and telemetry attribution.
  3. `SPECKIT_REST_API_KEY_FILE`: Path to a local owner-only (`0600` file / `0700` dir) key file (default `$XDG_STATE_HOME/speckit-rest/api-key` or `~/.local/state/speckit-rest/api-key`). Supports either a single plain key line or a JSON array `[{ "name": "...", "key": "..." }]` (each key `>= 16` chars).
  - **Resolution precedence**: If programmatic `apiKeys` or `SPECKIT_REST_API_KEY` or `SPECKIT_REST_API_KEYS` is provided, load exclusively from those (zero disk writes, stateless cloud-ready). Otherwise read `SPECKIT_REST_API_KEY_FILE` (warning on permissive mode `& 0o077 !== 0`); if absent/empty, auto-generate a `sk_<16hex>_<43base64url>` key and write it with `0700` dir / `0600` file permissions.
- **Rationale**:
  - Satisfies zero-config local DX (auto-generated `0600` file) and stateless cloud/container deployment (1 env var) with zero mutable runtime auth state and zero scope schemas.
- **Alternatives considered**:
  - Keeping legacy `SPECKIT_REST_TOKEN` / `SPECKIT_REST_TOKENS_FILE` aliases: User explicitly asked to remove static bearer token and scoped token concepts cleanly rather than carrying legacy aliases. Rejected.

## 3. Removing Scopes, Session Tokens & `@nestjs/authorization`

- **Decision**: Remove `@nestjs/authorization` from `apps/speckit-rest/package.json` and delete all scope/session authorization boilerplate (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`, `SessionRouteGuard`, `SessionTokenStore`, `SessionTokensController`, `StaticBearerTokenProvider`, `SessionBearerTokenProvider`, and the 7 `@Allow*` decorators). Replace `--readonly` enforcement with a minimal `@Mutating()` decorator and global `ReadOnlyGuard` (~30 lines).
- **Rationale**:
  - Without token scopes (`read`/`write`/`admin`/`session`) or session-token project confinement, every authenticated API key has identical access across all endpoints; the sole remaining request-level gate is the server-wide `--readonly` (`SPECKIT_REST_READONLY=1` → `403 read_only_mode`) operational switch.
  - Keeping `@nestjs/authorization` would force every read controller route to carry redundant `@Can(...)` boilerplate solely to satisfy its deny-by-default guard, defeating the simplification goal.
  - Global `AuthenticationGuard` (`@nestjs/authentication`) already guarantees fail-closed protection on every undecorated route (`401 unauthorized`), while `@Public()` explicitly exempts `GET /healthz`.
  - Final global `APP_GUARD` chain shrinks to 3 focused guards: `AuthenticationGuard` → `ApiKeyRateLimitGuard` → `ReadOnlyGuard`.
- **Alternatives considered**:
  - Retaining `@nestjs/authorization` with a single `ServerAccessPolicy.mutate()` rule: Adds dependency weight and requires `@Can.Anyone()` / `@AllowAuthenticated()` decorators on every read handler with zero authorization value. Rejected.

## 4. Dynamic CLI Routes, Pre-Guard Error Gating & Telemetry

- **Decision**:
  - Simplify `RequestSecurityService.enforce(req, res)` to run `AuthenticationRegistry` providers (`ApiKeyAuthProvider`) and per-key `ThrottlerStorage` rate limiting (`key:${actor.keyId}`), removing `AuthorizationService` and `SessionIsolationPolicy` calls.
  - Keep `CommandsModule` delegating all 93 dynamic CLI routes to `RequestSecurityService.enforce(req, res)` and checking `if (spec.risk !== "read" && this.config.readonly)` directly inside `CommandExecutorService` (returning `403 read_only_mode`).
  - Keep `ApiExceptionFilter`'s `try/catch` pre-guard gate (and `bootstrap.ts`'s Fastify 5 `setErrorHandler` forwarding delegate) so unauthenticated unmatched routes (`404`) and pre-guard malformed/oversized body-parse errors (`400`/`413`/`415`) still return `401 unauthorized` + `WWW-Authenticate: Bearer realm="speckit-rest"`.
  - Simplify `TelemetryEntry` by replacing `{ tokenName, scope }` with `{ keyId, keyName }` (using `{ keyId: "anonymous", keyName: "anonymous" }` when unauthenticated), ensuring zero raw API keys ever enter JSONL logs.
- **Rationale**:
  - Preserves 100% of anti-enumeration (`401` before `404`/`400`/`413`), single-engine auth across all 93 CLI routes, rate limiting, and single-entry secret-free telemetry while removing all `scope` artifacts.

## 5. Monorepo Client & App Alignment

- **Decision**: Update all first-party workspace consumers in lockstep so `pnpm typecheck && pnpm build && pnpm test` stays 100% green:
  - `@speckit-studio/client`: Switch `BrowserSpecKitRestClient` / `SpecKitRestClient` options to `apiKey` / `apiKeyFile` (reading `SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEY_FILE` defaulting to `~/.local/state/speckit-rest/api-key`), remove `createSessionToken`, `revokeSessionToken`, `IssuedSessionToken`, `TokenScope`, and update `ServerInfo.auth` to `{ keyId: string; name: string }`.
  - `apps/speckit-mcp`: Switch env config from `SPECKIT_REST_TOKEN` / `SPECKIT_REST_TOKEN_FILE` to `SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEY_FILE`.
  - `apps/speckit-acp`: Remove `RestSessionTokenClient` (`src/rest-tokens.ts` and session-token issuance/revocation in `sessions.ts`), pass the caller's API key via `SPECKIT_REST_API_KEY` to MCP stdio/sandbox servers, and scrub `SPECKIT_REST_API_KEY*` (in addition to `SPECKIT_REST_TOKEN*`) from child processes.
  - `apps/speckit-web`: Update `createClient` to pass `apiKey`, derive `isReadonly = Boolean(serverInfo?.readonly)` and `isAdmin = !isReadonly`, and display key name/read-only state in `app-side-nav.tsx` without `auth.scope`.
  - `packages/specify-cli` & `packages/sandbox-sdk`: Existing `SPECKIT_REST_*` prefix scrubbing already strips `SPECKIT_REST_API_KEY*`; update fixture/tests to assert `SPECKIT_REST_API_KEY` is scrubbed as well.

# Implementation Plan: Simple API-Keys Authentication for Spec Kit REST

**Branch**: `015-api-keys-auth` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/015-api-keys-auth/spec.md`

## Summary

Simplify `apps/speckit-rest` authentication by removing static/scoped bearer tokens, 24-hour project-scoped session tokens (`/v1/session-tokens`), token scopes (`read`/`write`/`admin`/`session`), and `@nestjs/authorization` policy boilerplate—replacing them with a single, unscoped **API-Keys** authentication layer powered by `@nestjs/authentication`. A single `ApiKeyAuthProvider` (registered in `AuthenticationRegistry` at order `0`) hashes configured API keys from `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, or an auto-generated `0600` `SPECKIT_REST_API_KEY_FILE` (`sk_<16hex>_<43base64url>`) once at startup and verifies `Authorization: Bearer <api-key>` in constant time via SHA-256. Every valid API key resolves `{ keyId, name }` with uniform access; the global `APP_GUARD` chain simplifies to `AuthenticationGuard` → `ApiKeyRateLimitGuard` → `ReadOnlyGuard` (preserving `--readonly` via a `@Mutating()` decorator). `RequestSecurityService`, `ApiExceptionFilter`, `OriginPerimeterMiddleware`, and single-entry secret-free JSONL telemetry (`keyId`, `keyName`) integrate cleanly with zero duplicated auth logic, and all first-party Studio clients (`@speckit-studio/client`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-web`) align to the new API-keys contract.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20.19.0` (`>= 22` for `apps/speckit-acp`)  
**Primary Dependencies**: `@nestjs/authentication@^1.0.0`, `@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/config@^12.1.1`, `@nestjs/throttler@^6.8.0`, `@nestjs/platform-fastify@^12.6.3`, `fastify@^5.12.8`, `zod@^4.6.7` (removes `@nestjs/authorization` from `apps/speckit-rest`)  
**Storage**: No database changes; optional local `0600` API key file (`$XDG_STATE_HOME/speckit-rest/api-key`, auto-created on fresh local startup if no env keys set); in-memory hashed `ApiKeyRecord[]` only  
**Testing**: Vitest 5 across all workspace packages (`pnpm test`, `pnpm typecheck`, `pnpm build`)  
**Target Platform**: Localhost & cloud/container Node.js HTTP server (`apps/speckit-rest`) + monorepo TypeScript clients  
**Performance Goals**: Constant-time SHA-256 verification per request (<1ms) with zero disk I/O after startup  
**Constraints**: Cloud-ready networking (`SPECKIT_REST_HOST` defaults to `127.0.0.1`, accepts `0.0.0.0`/`::`), `Origin` CSRF validation (`403 bad_origin`), `401` before `404`/`400`/`413`, strict HTTP-adapter-agnosticism outside `bootstrap.ts` and `docs.service.ts`, zero raw API key leakage in logs/errors/responses  
**Scale/Scope**: ~15 static controllers + 93 dynamically mounted `specify` CLI routes + 4 first-party workspace clients (`client`, `speckit-mcp`, `speckit-acp`, `speckit-web`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate Requirement | Pre-Design Status | Post-Design Status |
| --- | --- | --- | --- |
| **I. Spec-First & Contract-Driven Development** | Explicit spec, contracts, OpenAPI & typed SDK updates, structured error envelopes | PASS — `spec.md` ratified (`16/16` checklist passed) | PASS — [contracts/api-keys-contract.md](contracts/api-keys-contract.md), OpenAPI (`openapi.ts`), and `@speckit-studio/client` updated together; breaking auth change explicitly requested and versioned in feature spec |
| **II. Defense-in-Depth & Secure API-Key Boundaries (NON-NEGOTIABLE)** | Loopback default with cloud bind support, `Origin` CSRF guard, constant-time SHA-256 API-key verification, `0600` key files, path confinement, env scrubbing, zero secret leakage | PASS — aligned with Constitution `v2.0.0` Principle II | PASS — `OriginPerimeterMiddleware`, `ApiKeyAuthProvider` (constant-time SHA-256), `0600`/`0700` auto-created key file, `401` before `404`/`400`/`413`, `SPECKIT_REST_*` scrubbing, zero secret logging |
| **III. Test-First Verification (NON-NEGOTIABLE)** | Deterministic unit + integration tests written before implementation; no weakened tests (removed behaviors have their obsolete tests replaced with API-key tests) | PASS — FR-010 mandates isolated provider unit tests + full workspace test parity | PASS — new `test/api-key.provider.test.ts` + updated `request-security.test.ts`, `authentication-pipeline.test.ts`, `auth-error-formatting.test.ts`, and full monorepo test suites |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | `0600`/`0700` key files, atomic writes, human confirmation gates preserved | PASS — `resolveApiKeys` uses `0700` dir / `0600` file permissions; confirmation gates untouched | PASS — verified in [data-model.md](data-model.md) §4 |
| **V. Cohesive, Minimal Architecture & Accessible UI** | Small cohesive files (~300 lines), eliminate dead boilerplate, preserve HTTP-adapter-agnosticism | PASS — removes `@nestjs/authorization`, 3 policy classes, session store/controller/guard, and 2 legacy providers | PASS — net deletion of ~600+ lines; every auth file ~30–120 lines; zero Fastify imports outside `bootstrap.ts` and `docs.service.ts` |
| **VI. Observability, Auditability & Bounded Execution** | Single-entry structured JSONL telemetry with caller identity and zero raw secrets | PASS — FR-008 enforces single-entry secret-free JSONL telemetry with `keyId` & `keyName` | PASS — `TelemetryEntry` records `{ keyId, keyName }` (or `"anonymous"`), zero raw secrets |

**Gate Evaluation**: **PASS** (zero constitution violations against Constitution `v2.0.0`).

## Project Structure

### Documentation (this feature)

```text
specs/015-api-keys-auth/
├── plan.md                             # This file (/speckit-plan output)
├── research.md                         # Phase 0 research & design decisions
├── data-model.md                       # Phase 1 entities & validation rules
├── quickstart.md                       # Phase 1 validation & smoke-test guide
├── contracts/
│   └── api-keys-contract.md            # Phase 1 HTTP, env/file, module & SDK contracts
├── checklists/
│   └── requirements.md                 # Spec quality checklist (16/16 passed)
└── tasks.md                            # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── package.json                                        # Remove @nestjs/authorization; keep @nestjs/authentication
├── README.md                                           # Update auth architecture & env docs
├── src/
│   ├── index.ts                                        # Export resolveApiKeys, generateApiKey, ApiKeyInput
│   ├── main.ts                                         # Log API key source count (env vs key file) using API_KEY_OPTIONS
│   ├── app.module.ts                                   # Provide API_KEY_OPTIONS via resolveApiKeys(config)
│   ├── bootstrap.ts                                    # Update AppDeps: `apiKeys?: string | ApiKeyInput[]` (replaces `token`/`scopedTokens`)
│   ├── common/
│   │   ├── config.ts                                   # Replace token/tokenFile/tokensFile with apiKey, apiKeys, apiKeyFile
│   │   ├── errors.ts                                   # Remove AuthorizationError formatting; update 401 message to "Missing or invalid API key"
│   │   ├── tokens.ts                                   # Replace AUTH_OPTIONS with API_KEY_OPTIONS
│   │   └── types.ts                                    # Replace TokenScope/ScopedToken/AuthContext with ApiKeyIdentity, ApiKeyInput
│   └── modules/
│       ├── auth/
│       │   ├── auth.decorators.ts                      # Replace 7 @Allow* decorators with single @Mutating() decorator
│       │   ├── auth.helpers.ts                         # Keep parseBearerHeader, AUTH_REALM, BEARER_CHALLENGE, tokenMatches; add generateApiKey, resolveApiKeys, deriveApiKeyId; remove SCOPE_RANK, RISK_MIN_SCOPE, isSessionTokenRouteAllowed, resolveToken, loadScopedTokens
│       │   ├── auth.module.ts                          # AuthenticationModule.forRoot + ApiKeyAuthProvider + RequestSecurityService + OriginPerimeterMiddleware + APP_GUARDs (AuthenticationGuard -> ApiKeyRateLimitGuard -> ReadOnlyGuard)
│       │   ├── auth.types.ts                           # ApiKeyOptions, ApiKeyRecord, ApiKeySession, AuthenticationTypes { user: ApiKeyIdentity }
│       │   ├── origin-perimeter.middleware.ts          # Unchanged (Origin/CORS only)
│       │   ├── request-security.service.ts             # Remove AuthorizationService/SessionIsolationPolicy; enforce ApiKeyAuthProvider + per-key rate limit
│       │   ├── guards/
│       │   │   ├── api-key-rate-limit.guard.ts         # Replaces token-rate-limit.guard.ts (keys on `key:${user.keyId}`)
│       │   │   └── read-only.guard.ts                  # Enforces @Mutating() against config.readonly -> 403 read_only_mode
│       │   └── providers/
│       │       └── api-key.provider.ts                 # Single AuthenticationProvider<ApiKeyIdentity, ApiKeySession> (order 0)
│       ├── commands/
│       │   └── command-executor.service.ts             # Remove AuthorizationService/ServerAccessPolicy; check config.readonly directly for non-read risk
│       ├── folders/folders.controller.ts               # Replace @AllowNonSessionWrite() -> @Mutating()
│       ├── groups/groups.controller.ts                 # Remove @AllowNonSessionRead(); replace @AllowNonSessionWrite() -> @Mutating()
│       ├── jobs/jobs.controller.ts                     # Remove @AllowRead()/@AllowWriteWhenReadonly()/JobPolicy/AuthorizationService; return all jobs to authenticated callers
│       ├── mcp/mcp.controller.ts                       # Remove @AllowNonSessionRead()
│       ├── meta/
│       │   ├── meta.controller.ts                      # Remove @AllowRead()/@AllowNonSessionRead(); inject @CurrentUser() auth: ApiKeyIdentity
│       │   └── openapi.ts                              # Update security docs, ServerInfo.auth schema, remove /v1/session-tokens paths
│       ├── projects/
│       │   ├── projects.controller.ts                  # Remove AuthorizationService/SessionIsolationPolicy/@AllowRead(); replace @AllowNonSessionWrite() -> @Mutating()
│       │   ├── project-settings.controller.ts          # Remove @AllowProjectRead(); replace @AllowProjectWrite() -> @Mutating()
│       │   ├── projects.module.ts                      # Remove SessionTokensController
│       │   └── projects.schemas.ts                     # Remove issueSessionTokenSchema, sessionTokenIdParamSchema
│       ├── sdd/
│       │   ├── sdd.controller.ts                       # Remove @AllowProjectRead(); replace @AllowProjectWrite() -> @Mutating()
│       │   └── sdd-commands.service.ts                 # Remove AuthorizationService/ServerAccessPolicy; ensureWritable() checks config.readonly directly
│       ├── telemetry/
│       │   ├── telemetry.types.ts                      # TelemetryEntry uses `keyId` & `keyName` (removes `tokenName` & `scope`)
│       │   ├── telemetry-context.service.ts            # Store `ApiKeyIdentity`
│       │   └── telemetry.middleware.ts                 # Write `keyId` & `keyName` (defaulting to `"anonymous"`)
│       ├── verify/verify.controller.ts                 # Remove @AllowProjectRead(); replace @AllowProjectWrite() -> @Mutating()
│       └── workspaces/{assessments,bugs,config}.controller.ts # Remove @AllowProjectRead(); replace @AllowProjectWrite() -> @Mutating()
└── test/
    ├── api-key.provider.test.ts                        # New unit tests for generateApiKey, resolveApiKeys, and ApiKeyAuthProvider
    ├── auth-error-formatting.test.ts                   # Update expected 401 message; remove AuthorizationError dependency
    ├── authentication-pipeline.test.ts                 # Update to API-keys model (multi-key concurrency, @Mutating() readonly, 404 on /v1/session-tokens, 93 CLI routes, pre-guard 401)
    ├── request-security.test.ts                        # Update to ApiKeyAuthProvider + per-key rate limiting (no session routes)
    └── {advanced,daily-ops,folders,groups,nest-bootstrap,project-settings,sandbox-jobs,server,telemetry}.test.ts # Migrate `token` -> `apiKeys` / `keyId`/`keyName`

packages/client/
└── src/
    ├── browser.ts                                      # `apiKey` option, `ServerInfo.auth: { keyId, name }`, remove session-token methods & TokenScope
    ├── client.ts                                       # `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEY_FILE`, `defaultApiKeyPath`, `readApiKeyFile`
    └── index.ts                                        # Re-export `defaultApiKeyPath`, `readApiKeyFile` (replace `defaultTokenPath`, `readTokenFile`)

packages/specify-cli/ & packages/sandbox-sdk/
└── test/                                               # Assert `SPECKIT_REST_API_KEY` env scrubbing alongside `SPECKIT_REST_*`

apps/speckit-mcp/
├── src/{cli,config}.ts                                 # Switch to `SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEY_FILE`
└── test/{mcp,groups-mcp}.test.ts                       # Migrate to `apiKeys` / `apiKey`

apps/speckit-acp/
├── src/{process,server,sessions,usage/exec}.ts         # Remove RestSessionTokenClient & session-token lifecycle; pass caller API key via `SPECKIT_REST_API_KEY`; scrub `SPECKIT_REST_API_KEY*`
└── test/{gateway-sandbox,idle-eviction,sandbox-connector}.test.ts # Remove SessionTokenClient stubs; assert `SPECKIT_REST_API_KEY` forwarding

apps/speckit-web/
└── src/{api.ts,app.tsx,components/shell/app-side-nav.tsx} # Switch `createClient` to `apiKey`, derive `isReadonly`/`isAdmin` from `serverInfo.readonly`, remove `auth.scope`

docs/
└── {security,configuration,api-reference}.md           # Document simple unscoped API-keys model & env/file vars
```

**Deleted Files (Superseded Legacy Auth & Scope Boilerplate)**:
- `apps/speckit-rest/src/modules/auth/providers/static-bearer.provider.ts`
- `apps/speckit-rest/src/modules/auth/providers/session-bearer.provider.ts`
- `apps/speckit-rest/src/modules/auth/guards/session-route.guard.ts`
- `apps/speckit-rest/src/modules/auth/guards/token-rate-limit.guard.ts` (replaced by `api-key-rate-limit.guard.ts`)
- `apps/speckit-rest/src/modules/auth/session-tokens.store.ts`
- `apps/speckit-rest/src/modules/auth/policies/server-access.policy.ts`
- `apps/speckit-rest/src/modules/auth/policies/session-isolation.policy.ts`
- `apps/speckit-rest/src/modules/auth/policies/job.policy.ts`
- `apps/speckit-rest/src/modules/projects/session-tokens.controller.ts`
- `apps/speckit-rest/test/static-bearer.provider.test.ts`
- `apps/speckit-rest/test/session-bearer.provider.test.ts`
- `apps/speckit-rest/test/authorization-policies.test.ts`
- `apps/speckit-rest/test/session-tokens.test.ts`
- `apps/speckit-rest/test/session-token-routes.test.ts`
- `apps/speckit-acp/src/rest-tokens.ts`
- `apps/speckit-acp/test/rest-tokens.test.ts`

## Complexity Tracking

No constitution violations; table intentionally omitted.

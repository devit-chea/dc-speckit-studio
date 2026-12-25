# Implementation Plan: Official NestJS Authentication Rework for Spec Kit REST

**Branch**: `014-nestjs-authentication` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/014-nestjs-authentication/spec.md`

## Summary

Replace custom bearer-token authentication inside `SecurityMiddleware` and `AuthService` with the official NestJS v12 first-party authentication package (`@nestjs/authentication@^1.0.0`, companion to `@nestjs/authorization@^1.0.0`). Authentication runs fail-closed via `AuthenticationModule` and two ordered `AuthenticationProvider<AuthContext>` implementations registered in `AuthenticationRegistry` (`StaticBearerTokenProvider` at order `0` and `SessionBearerTokenProvider` at order `1`), preserving constant-time SHA-256 verification across primary, scoped (`read`/`write`/`admin`), and 24-hour revocable project-scoped session tokens. `LocalhostPerimeterMiddleware` narrows cleanly to pre-routing `Host` and `Origin` validation; global `APP_GUARD` execution follows strict deterministic precedence (`AuthenticationGuard` -> `SessionRouteGuard` -> `TokenRateLimitGuard` -> `AuthorizationGuard`); `@nestjs/authorization` consumes `request.user` natively without custom telemetry-context bridging; controllers switch to official `@Public()` and `@CurrentUser()` decorators; and a single adapter-agnostic `RequestSecurityService` delegates the 93 dynamically mounted `specify` CLI routes and unregistered-route anti-enumeration (`ApiExceptionFilter`) to the exact same `AuthenticationRegistry` providers with zero duplicated token logic and 100% HTTP wire parity.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20.19.0`  
**Primary Dependencies**: `@nestjs/authentication@^1.0.0` (new, verified on npm registry), `@nestjs/authorization@^1.0.0`, `@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/config@^12.1.1`, `@nestjs/throttler@^6.8.0`, `@nestjs/platform-fastify@^12.6.3`, `fastify@^5.12.8`, `zod@^4.6.7`  
**Storage**: No database changes; primary token file (`0600`), optional scoped tokens JSON file, and in-memory `SessionTokenStore` (SHA-256 digests only, 24h TTL, max 100 live tokens) remain unchanged  
**Testing**: Vitest 5 (`pnpm --filter speckit-rest test`, `pnpm --filter speckit-mcp test`, `pnpm test`), deterministic with zero network or live external daemon dependencies  
**Target Platform**: Localhost Node.js HTTP server (`apps/speckit-rest`) on macOS/Linux  
**Project Type**: Localhost REST API service within pnpm TypeScript monorepo (`speckit-studio`)  
**Performance Goals**: Constant-time SHA-256 bearer verification per request with negligible overhead (<1ms) and zero extra async I/O on hot paths  
**Constraints**: Loopback-only binding, `Host`/`Origin` enforcement ahead of routing, `401`/`403` before `404` route enumeration protection, strict HTTP-adapter-agnosticism outside `bootstrap.ts` and `docs.service.ts`, 100% wire compatibility for `speckit-web`, `speckit-mcp`, `speckit-acp`, `speckit-sandbox`, and `@speckit-studio/client`  
**Scale/Scope**: Single-user local daemon; ~15 static controller modules + 93 dynamic `specify` CLI routes; `<= 100` concurrent live session tokens

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate Requirement | Pre-Design Status | Post-Design Status |
| --- | --- | --- | --- |
| **I. Spec-First & Contract-Driven Development** | Explicit spec, contracts, structured `{ ok: false, error: { code, message, details? } }` envelopes, additive/backward-compatible HTTP contracts | PASS — `spec.md` ratified (`16/16` checklist passed); zero breaking wire changes | PASS — [contracts/authentication-contract.md](contracts/authentication-contract.md) preserves every status code, header (`WWW-Authenticate`, `Retry-After`), and error envelope |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | Loopback `Host`/`Origin`, constant-time SHA-256 token verification, least-privilege scopes, revocable session tokens, `0600` token files, zero secret leakage | PASS — all invariants explicitly required in FR-003, FR-005, FR-006, FR-007 | PASS — `LocalhostPerimeterMiddleware` enforces `Host`/`Origin` pre-routing; both providers verify via SHA-256 `timingSafeEqual`; `401`/`403`/`429` precede `404`; raw tokens never logged |
| **III. Test-First Verification (NON-NEGOTIABLE)** | Red-green-refactor deterministic unit + integration tests, zero weakened/deleted assertions | PASS — FR-010 mandates isolated provider unit tests + full suite parity | PASS — new isolated unit test files (`bearer-header`, `auth-error-formatting`, `static-bearer.provider`, `session-bearer.provider`, `request-security`) + `authentication-pipeline.test.ts` fail-closed `@nestjs/authentication` integration suite; zero existing assertions weakened |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | `0600`/`0700` token file permissions, no unreviewed destructive persistence changes | PASS — `resolveToken` permissions preserved; no DB changes | PASS — `SessionTokenStore` and `resolveToken` file modes untouched |
| **V. Cohesive, Minimal Architecture & Accessible UI** | Small cohesive files (~300 lines max), remove dead boilerplate, verify new npm dependency before install, preserve HTTP-adapter-agnosticism | PASS — `@nestjs/authentication@1.0.0` verified via npm registry & tarball inspection | PASS — all new files ~30-90 lines; `auth.service.ts`, `security.middleware.ts`, and telemetry auth getters deleted; zero Fastify imports outside `bootstrap.ts` and `docs.service.ts` |
| **VI. Observability, Auditability & Bounded Execution** | Single-entry JSONL telemetry with `tokenName`, `scope`, method, URL, status, duration, zero secrets | PASS — FR-008 enforces single-entry telemetry across all paths | PASS — providers call `telemetryContext.setAuth(user, req)` on match; `TelemetryMiddleware` writes exactly one entry on `res.once("finish")` |

**Gate Evaluation**: **PASS** (zero constitution violations; no complexity justifications required).

## Project Structure

### Documentation (this feature)

```text
specs/014-nestjs-authentication/
├── plan.md                                  # This file (/speckit-plan output)
├── research.md                              # Phase 0 research & package verification
├── data-model.md                            # Phase 1 entity & state model
├── quickstart.md                            # Phase 1 validation & smoke-test guide
├── contracts/
│   └── authentication-contract.md           # Phase 1 HTTP & NestJS module/provider contracts
├── checklists/
│   └── requirements.md                      # Spec quality checklist (16/16 passed)
└── tasks.md                                 # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── package.json                             # Add @nestjs/authentication@^1.0.0
├── README.md                                # Update auth architecture table entry
├── src/
│   ├── app.module.ts                        # Apply TelemetryMiddleware, LocalhostPerimeterMiddleware; import AuthOptions from auth.types.ts
│   ├── main.ts                              # Import AuthOptions from auth.types.ts
│   ├── common/
│   │   ├── api-exception.filter.ts          # Async catch() with try/catch: run RequestSecurityService on pre-guard 404 (unmatched route) or pre-guard 400/413/415 body-parse errors when request.user is unset
│   │   └── errors.ts                        # Map AuthenticationError and HttpException(401) -> { code: "unauthorized", message: "Missing or invalid bearer token" }
│   └── modules/
│       ├── auth/
│       │   ├── auth.decorators.ts           # Remove custom @CurrentAuth() & @AllowPublic(); keep @AllowRead/@AllowWrite/... authorization helpers
│       │   ├── auth.helpers.ts              # Add AUTH_REALM, BEARER_CHALLENGE, and pure parseBearerHeader() helper
│       │   ├── auth.module.ts               # AuthenticationModule.forRoot + AuthorizationModule.forRoot (no custom getUser) + ordered APP_GUARDs + providers
│       │   ├── auth.types.ts                # AuthOptions, BearerAuthSession, and AuthenticationTypes module augmentation (user: AuthContext)
│       │   ├── localhost-perimeter.middleware.ts  # Replaces security.middleware.ts: loopback Host + Origin checks only
│       │   ├── request-security.service.ts  # Shared adapter-agnostic gate invoking AuthenticationRegistry + SessionIsolationPolicy + ThrottlerStorage
│       │   ├── session-tokens.store.ts      # Unchanged (in-memory 24h SHA-256 session token store)
│       │   ├── guards/
│       │   │   ├── session-route.guard.ts   # APP_GUARD enforcing SessionIsolationPolicy.accessRoute on authenticated requests
│       │   │   └── token-rate-limit.guard.ts # APP_GUARD enforcing per-token ThrottlerStorage rate limit + Retry-After
│       │   ├── policies/                    # Unchanged (server-access.policy.ts, session-isolation.policy.ts, job.policy.ts)
│       │   └── providers/
│       │       ├── static-bearer.provider.ts  # AuthenticationProvider<AuthContext> (order 0): primary + scoped tokens
│       │       └── session-bearer.provider.ts # AuthenticationProvider<AuthContext> (order 1): SessionTokenStore + invalid-bearer rejection
│       ├── commands/
│       │   └── commands.module.ts           # Replace AuthService.getAuth with RequestSecurityService.enforce(req, res)
│       ├── jobs/
│       │   └── jobs.controller.ts           # Switch @CurrentAuth() -> @CurrentUser() from @nestjs/authentication
│       ├── meta/
│       │   ├── health.controller.ts         # Switch @AllowPublic() -> @Public() from @nestjs/authentication
│       │   └── meta.controller.ts           # Switch @CurrentAuth() -> @CurrentUser() from @nestjs/authentication
│       ├── projects/
│       │   └── projects.controller.ts       # Switch @CurrentAuth() -> @CurrentUser() from @nestjs/authentication
│       ├── sdd/
│       │   └── sdd.controller.ts            # Switch @CurrentAuth() -> @CurrentUser() from @nestjs/authentication
│       └── telemetry/
│           └── telemetry-context.service.ts # Remove getRequestAuth, getRequestAuthOrNull, getAuth, getAuthOrNull; keep setAuth for JSONL finish logging
└── test/
    ├── auth-error-formatting.test.ts        # New unit tests for formatErrorResponse(AuthenticationError / UnauthorizedException)
    ├── authentication-pipeline.test.ts      # New focused HTTP integration tests: fail-closed undecorated route, @Public(), all 93 dynamic CLI routes, malformed/oversized POST 401-before-parse, non-GET /docs, concurrent mixed-token isolation, and cross-surface 401 telemetry
    ├── bearer-header.test.ts                # New unit tests for parseBearerHeader
    ├── request-security.test.ts             # New unit tests for RequestSecurityService.enforce
    ├── session-bearer.provider.test.ts      # New unit tests for SessionBearerTokenProvider
    └── static-bearer.provider.test.ts       # New unit tests for StaticBearerTokenProvider
```

**Deleted Files (Superseded Custom Auth Boilerplate)**:
- `apps/speckit-rest/src/modules/auth/auth.service.ts`
- `apps/speckit-rest/src/modules/auth/security.middleware.ts`

**Documentation Updates**:
- `apps/speckit-rest/README.md` (auth module overview)
- `docs/security.md` (if it references `SecurityMiddleware` / `AuthService`, update to `@nestjs/authentication` + `LocalhostPerimeterMiddleware`)

**Structure Decision**: Retain the existing feature-modular NestJS layout under `apps/speckit-rest/src/modules/auth/`, adding focused `providers/` and `guards/` subdirectories parallel to the existing `policies/` subdirectory so every file remains small (<100 lines), cohesive, HTTP-adapter-agnostic, and independently unit-testable.

## Complexity Tracking

No constitution violations. Notes:
- New integration tests live in dedicated `apps/speckit-rest/test/authentication-pipeline.test.ts` rather than extending the pre-existing 436-line `test/nest-bootstrap.test.ts` (preserving Principle V's ~300-line file guideline).
- Spec Kit CLI drift verification lives at `packages/specify-cli/test/drift.test.ts` (run automatically by root `pnpm test`).

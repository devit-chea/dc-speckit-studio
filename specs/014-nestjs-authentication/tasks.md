---

description: "Task list for Official NestJS Authentication Rework for Spec Kit REST"
---

# Tasks: Official NestJS Authentication Rework for Spec Kit REST

**Input**: Design documents from `/specs/014-nestjs-authentication/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/authentication-contract.md, quickstart.md

**Tests**: INCLUDED. Constitution Principle III (Test-First Verification, NON-NEGOTIABLE) and spec FR-010 require tests written to fail before implementation. Existing tests MUST NOT be weakened, deleted, or skipped.

**Organization**: Tasks are grouped by user story. All paths are relative to the repository root; `REST` = `apps/speckit-rest`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (US1, US2, US3) — user-story phases only
- Constrained fields are cited as `data-model.md` + `Entity.field` (note: `SessionTokenStore` in `session-tokens.store.ts` is unchanged; its pre-existing `SessionTokenRecord.tokenHash`, `SessionTokenRecord.scope`, `SessionTokenRecord.createdAt`, and `SessionTokenRecord.expiresAtMs` invariants are preserved untouched and enforced via `SessionTokenStore.verify` in `T017`)

## Transition Strategy (read before implementing)

The legacy `SecurityMiddleware` + `AuthService` keep protecting **every** route (controllers, the 93 dynamic CLI routes, unknown-route 404s) until Phase 5 performs the cutover. Phases 3–4 add the official engine **alongside** it so the app is never unauthenticated and `pnpm --filter speckit-rest test` stays green after each phase **except** that session tokens only resolve through the new chain once Phase 4 lands (US1 and US2 are both P1 and are verified together at the Phase 4 checkpoint).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependency, shared types, and pure helpers

- [X] T001 Add `"@nestjs/authentication": "^1.0.0"` to `dependencies` in `apps/speckit-rest/package.json` (registry-verified in research.md §1) and run `pnpm install` to update `pnpm-lock.yaml`
- [X] T002 Create `apps/speckit-rest/src/modules/auth/auth.types.ts` exporting `AuthOptions` (per `data-model.md`: `AuthOptions.token`, `AuthOptions.scopedTokens`, `AuthOptions.extraHosts`), `BearerAuthSession` (per `data-model.md`: `BearerAuthSession.method`, `BearerAuthSession.tokenName`, `BearerAuthSession.sessionTokenId`, `BearerAuthSession.projectId`, `BearerAuthSession.expiresAt`), and the `declare module "@nestjs/authentication" { interface AuthenticationTypes { user: AuthContext } }` augmentation (per `data-model.md`: `AuthContext.name`, `AuthContext.scope`, `AuthContext.projectId`); change `apps/speckit-rest/src/modules/auth/auth.service.ts` to import `AuthOptions` from it, and repoint the `AuthOptions` imports in `apps/speckit-rest/src/main.ts` and `apps/speckit-rest/src/app.module.ts`
- [X] T003 [P] Add `AUTH_REALM = "speckit-rest"` and `BEARER_CHALLENGE = 'Bearer realm="speckit-rest"'` constants to `apps/speckit-rest/src/modules/auth/auth.helpers.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Pure credential-extraction helper and error mapping that every story depends on

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 [P] Write failing unit test `apps/speckit-rest/test/bearer-header.test.ts` for `parseBearerHeader` covering every `data-model.md` `BearerHeaderParseResult` row: absent/empty → `absent`; `Basic x` → `other-scheme`; `Bearer`, `Bearer ` and `Bearer a b` → `malformed`; `Bearer tok`, `bearer tok`, `BEARER  tok ` → `token` (trimmed, case-insensitive scheme)
- [X] T005 [P] Write failing unit test `apps/speckit-rest/test/auth-error-formatting.test.ts` asserting `formatErrorResponse(new AuthenticationError(...))` and `formatErrorResponse(new UnauthorizedException())` both yield status `401` with body `{ ok: false, error: { code: "unauthorized", message: "Missing or invalid bearer token" } }` (FR-007)
- [X] T006 Implement `parseBearerHeader` in `apps/speckit-rest/src/modules/auth/auth.helpers.ts` returning the `data-model.md` discriminated union (`BearerHeaderParseResult.kind` in `"absent" | "other-scheme" | "malformed" | "token"` and `BearerHeaderParseResult.token` trimmed non-empty single-segment string when `kind === "token"`) (makes T004 pass)
- [X] T007 Map `AuthenticationError` (from `@nestjs/authentication`) and `HttpException` with status `401` to the canonical `unauthorized` envelope in `formatErrorResponse` in `apps/speckit-rest/src/common/errors.ts`, keeping `formatAuthorizationError` and all other branches unchanged (makes T005 pass)

**Checkpoint**: Helper and error mapping ready; `pnpm --filter speckit-rest test` green

---

## Phase 3: User Story 1 - Unified Official Authentication Engine & Fail-Closed Route Protection (Priority: P1) 🎯 MVP

**Goal**: `@nestjs/authentication` authenticates every controller route fail-closed with a registered static-token provider (primary + scoped tokens) and official `@Public()` opt-out, feeding `request.user` to `@nestjs/authorization`.

**Independent Test**: Unauthenticated requests to protected/undecorated controller routes get `401` + `WWW-Authenticate: Bearer realm="speckit-rest"`; primary and `read`/`write`/`admin` scoped tokens resolve the right `AuthContext`; `GET /healthz` (`@Public()`) works without a token; the provider is unit-testable without an HTTP server.

### Tests for User Story 1 ⚠️ (write FIRST, ensure they FAIL)

- [X] T008 [P] [US1] Write failing unit tests `apps/speckit-rest/test/static-bearer.provider.test.ts` for `StaticBearerTokenProvider`: primary token → `{ name: "primary", scope: "admin" }`; each scoped token resolves its `AuthOptions.scopedTokens` name/scope (`data-model.md` `AuthContext.scope`); absent header or `Basic` scheme → `null`; malformed `Bearer` → throws `AuthenticationError`; unknown Bearer token → `null`; `challenge()` equals `BEARER_CHALLENGE`; matching tokens still evaluates all candidates (no short-circuit)
- [X] T009 [P] [US1] Create `apps/speckit-rest/test/authentication-pipeline.test.ts` with Phase 3 integration tests: (red-first) a test controller decorated with `@Public()` from `@nestjs/authentication` is reachable without a token and an undecorated controller route returns `403 forbidden` with a valid static token; (parity locks verified end-to-end after cutover) undecorated route without a token → `401` + `WWW-Authenticate`, `GET /healthz` without token → `200`, `POST /healthz` without token → `401`, and mixed-case `bearer <token>` authenticates

### Implementation for User Story 1

- [X] T010 [US1] Implement `StaticBearerTokenProvider` in `apps/speckit-rest/src/modules/auth/providers/static-bearer.provider.ts`: extends `AuthenticationProvider<AuthContext>`, injects `AUTH_OPTIONS` + `TelemetryContext` + `AuthenticationRegistry`, calls `registry.registerProvider(this, { order: 0 })` in its constructor, uses `parseBearerHeader` and the existing `tokenMatches` SHA-256 `timingSafeEqual` helper over `[{ name: "primary", scope: "admin" }, ...scopedTokens]` (per `data-model.md`: `AuthContext.name`, `AuthContext.scope`, `BearerAuthSession.method` = `"static-token"`, `BearerAuthSession.tokenName`), records the match via `TelemetryContext.setAuth`, and implements `challenge()` (makes T008 pass)
- [X] T011 [US1] Rewire `apps/speckit-rest/src/modules/auth/auth.module.ts`: import `AuthenticationModule.forRoot({ isGlobal: true, globalGuard: false })` **before** `AuthorizationModule`, set `globalGuard: false` on `AuthorizationModule.forRoot`, remove its custom `getUser` option (default reads `request.user`), register `StaticBearerTokenProvider`, and add `APP_GUARD` providers in order `{ useExisting: AuthenticationGuard }` then `{ useExisting: AuthorizationGuard }`; keep legacy `AuthService` + `SecurityMiddleware` registered (transition)
- [X] T012 [P] [US1] Replace `@AllowPublic()` with `@Public()` from `@nestjs/authentication` on `apps/speckit-rest/src/modules/meta/health.controller.ts` and remove the `AllowPublic` export from `apps/speckit-rest/src/modules/auth/auth.decorators.ts`
- [X] T013 [US1] Run `pnpm --filter speckit-rest test -- test/bearer-header.test.ts test/auth-error-formatting.test.ts test/static-bearer.provider.test.ts test/authentication-pipeline.test.ts test/nest-bootstrap.test.ts test/server.test.ts` and confirm all non-session tests pass (session-token suites `test/session-tokens.test.ts` and `test/session-token-routes.test.ts` are verified at Phase 4 checkpoint `T021` once `SessionBearerTokenProvider` is registered)

**Checkpoint**: Static-token authentication runs through `@nestjs/authentication`; legacy middleware still guards dynamic/404 paths

---

## Phase 4: User Story 2 - Unified Session-Token Provider & Native Handoff to Policy Authorization (Priority: P1)

**Goal**: Revocable 24h project-scoped session tokens authenticate through the same provider chain, session route confinement runs as a guard, and policies/controllers consume the caller natively from `@nestjs/authentication` (no telemetry-context bridge).

**Independent Test**: Issue a session token → same-project routes `200`; cross-project/restricted routes `403 session_token_route`; revoked/expired → `401` before any policy; provider is unit-testable without an HTTP server.

### Tests for User Story 2 ⚠️ (write FIRST, ensure they FAIL)

- [X] T014 [P] [US2] Write failing unit tests `apps/speckit-rest/test/session-bearer.provider.test.ts` for `SessionBearerTokenProvider` using `SessionTokenStore.setClock`: active token → `{ name: <SessionTokenRecord.label>, scope: "session", projectId: <SessionTokenRecord.projectId> }` (cite `data-model.md` `SessionTokenRecord.label`, `SessionTokenRecord.projectId`, `SessionTokenRecord.expiresAtMs`); expired and revoked tokens → throws `AuthenticationError`; absent/`Basic` header → `null`; unknown Bearer → throws; `challenge()` equals `BEARER_CHALLENGE`
- [X] T015 [P] [US2] Add failing integration tests to `apps/speckit-rest/test/session-token-routes.test.ts` (new `it` blocks only) asserting a session token on `GET /v1/projects/proj-b/settings` is denied with `403` `{ reason: "session_token_route" }` and that `request.user` (via `GET /v1/server` → `auth`) equals `{ name, scope: "session", projectId }` as supplied by the session provider (no telemetry-context bridge)
- [X] T016 [P] [US2] Add regression lock test to `apps/speckit-rest/test/session-tokens.test.ts` (new `it` block only) asserting a revoked session token yields `401 unauthorized` with `WWW-Authenticate` on a controller route (verified through the official provider after `T019` and post-cutover in `T032`)

### Implementation for User Story 2

- [X] T017 [US2] Implement `SessionBearerTokenProvider` in `apps/speckit-rest/src/modules/auth/providers/session-bearer.provider.ts` (`registerProvider(this, { order: 1 })`; verifies via unchanged `SessionTokenStore.verify` preserving `data-model.md` `SessionTokenRecord.tokenHash`, `SessionTokenRecord.scope`, `SessionTokenRecord.createdAt`, `SessionTokenRecord.expiresAtMs`; maps matched record to `data-model.md` `AuthContext.name` (`SessionTokenRecord.label`), `AuthContext.scope` (`"session"`), `AuthContext.projectId` (`SessionTokenRecord.projectId`) and `BearerAuthSession.method` (`"session-token"`), `BearerAuthSession.sessionTokenId` (`SessionTokenRecord.id`), `BearerAuthSession.projectId` (`SessionTokenRecord.projectId`), `BearerAuthSession.expiresAt` (`SessionTokenRecord.expiresAt`); throws `AuthenticationError("Missing or invalid bearer token", { challenge: BEARER_CHALLENGE })` for a Bearer token no store recognizes; records identity via `TelemetryContext.setAuth`) (makes T014 pass)
- [X] T018 [P] [US2] Implement `SessionRouteGuard` in `apps/speckit-rest/src/modules/auth/guards/session-route.guard.ts`: reads `request.user`, calls `AuthorizationService.can(SessionIsolationPolicy, "accessRoute", user, method, pathname)`, throws `ApiError(403, "forbidden", "Session token \"<name>\" is not allowed to call <METHOD> <path>", { reason: "session_token_route" })` (message and `details` identical to today's `SecurityMiddleware` response); skips `@Public()` routes
- [X] T019 [US2] Register `SessionBearerTokenProvider` and `SessionRouteGuard` in `apps/speckit-rest/src/modules/auth/auth.module.ts`, with `APP_GUARD` order now `AuthenticationGuard` → `SessionRouteGuard` → `AuthorizationGuard`
- [X] T020 [P] [US2] Swap `@CurrentAuth()` for `@CurrentUser()` (from `@nestjs/authentication`) in `apps/speckit-rest/src/modules/projects/projects.controller.ts`, `apps/speckit-rest/src/modules/meta/meta.controller.ts`, `apps/speckit-rest/src/modules/sdd/sdd.controller.ts`, and `apps/speckit-rest/src/modules/jobs/jobs.controller.ts`, then remove `CurrentAuth` and its `getRequestAuth` import from `apps/speckit-rest/src/modules/auth/auth.decorators.ts`
- [X] T021 [US2] Run `pnpm --filter speckit-rest test` and `pnpm --filter speckit-mcp test`; confirm T014–T016 pass and **all** suites (including session-token and job-visibility cases) are green

**Checkpoint**: US1 + US2 complete — all controller routes authenticate and authorize through the official packages

---

## Phase 5: User Story 3 - Clean Separation of Localhost Perimeter, Dynamic CLI Routes, Rate Limiting & Telemetry (Priority: P2)

**Goal**: Cut over from legacy auth plumbing: perimeter middleware only checks `Host`/`Origin`; the 93 dynamic CLI routes, unknown-route 404 gate, and per-token rate limit all reuse the same `AuthenticationRegistry` providers with zero duplicated token logic; telemetry stays single-entry and secret-free.

**Independent Test**: Bad host/origin → `403` before auth (incl. `/healthz`, `/docs`); unauthenticated/session-disallowed requests to unknown `/v1/*` → `401`/`403` before `404`; all 93 CLI routes authenticate via the shared chain; over-limit → `429` + `Retry-After` keyed on caller name; exactly one telemetry line per request; no legacy auth files remain.

### Tests for User Story 3 ⚠️ (write FIRST, ensure they FAIL)

- [X] T022 [P] [US3] Write failing unit tests `apps/speckit-rest/test/request-security.test.ts` for `RequestSecurityService.enforce(req, res)`: valid static token → `AuthContext`; session token on a disallowed route → throws `403` `session_token_route`; no/invalid token → throws `401` and sets `WWW-Authenticate`; rate limit exceeded → throws `429` with `Retry-After`; `rateLimit: 0` disables throttling
- [X] T023 [P] [US3] Extend `apps/speckit-rest/test/authentication-pipeline.test.ts` with Phase 5 integration tests (verified red-first or post-cutover against `LocalhostPerimeterMiddleware` + `RequestSecurityService` + `ApiExceptionFilter`): (a) iterate every entry in `COMMANDS` (all 93 dynamic CLI routes) asserting unauthenticated requests return `401` + `WWW-Authenticate`, plus `GET /v1/check` returns `200` with a valid token; (b) `POST /docs/` without a token → `401` while `GET /docs/` → `200`; (c) `Origin` and `Host` rejections still precede auth on `/healthz` and `/docs/`; (d) unauthenticated malformed-JSON `POST /v1/projects` (`{bad`) and oversized (>2 MiB) `POST /v1/projects` return `401 unauthorized` + `WWW-Authenticate` (not `400`/`413`), while an authenticated malformed-JSON `POST /v1/projects` still returns `400 invalid_request`; (e) identical `401` envelope, `WWW-Authenticate`, and single anonymous secret-free telemetry entry across controller route, dynamic CLI route, and unregistered `/v1/*` route; (f) `rateLimit: 2` yields `429` + `Retry-After` on the third authenticated call with single-entry secret-free telemetry; (g) concurrent `Promise.all` requests carrying an `admin` token and a `session` token maintain strictly isolated caller identities and telemetry entries (note: `0700`/`0600` token-file creation & permissive mode warnings remain covered by existing `test/server.test.ts`)

### Implementation for User Story 3

- [X] T024 [P] [US3] Implement `TokenRateLimitGuard` in `apps/speckit-rest/src/modules/auth/guards/token-rate-limit.guard.ts` using `getStorageToken()` `ThrottlerStorage.increment("token:" + user.name, 60_000, config.rateLimit, 0, "default")`, throwing `HttpException(429)` (formatted by `formatErrorResponse` as `rate_limited`) and setting `Retry-After` through `HttpAdapterHost`; no-op when `config.rateLimit <= 0` or route is `@Public()`
- [X] T025 [US3] Implement `RequestSecurityService` in `apps/speckit-rest/src/modules/auth/request-security.service.ts`: `enforce(req, res): Promise<AuthContext>` builds a minimal public-API `ExecutionContext` wrapper (`createHttpExecutionContext(req, res)` using only `@nestjs/common` types—no private `@nestjs/core/helpers/*` deep imports), iterates `AuthenticationRegistry.providers` exactly like `AuthenticationGuard`, then applies `SessionIsolationPolicy.accessRoute` and the rate limit shared with `TokenRateLimitGuard` (extract the throttle call into one method both use); throws the same `401`/`403`/`429` errors with `WWW-Authenticate`/`Retry-After` (makes T022 pass)
- [X] T026 [P] [US3] Create `apps/speckit-rest/src/modules/auth/localhost-perimeter.middleware.ts` (`LocalhostPerimeterMiddleware`): only loopback `Host` (`403 bad_host`, ephemeral-port resolution via `HttpAdapterHost` as in the current `SecurityMiddleware.resolveBoundPort`, honoring `data-model.md` `AuthOptions.extraHosts`) and `Origin` (`403 bad_origin`, honoring `config.allowedOrigins`) checks with the existing JSON envelope; no token parsing and no hardcoded `/healthz` or `/docs` paths
- [X] T027 [US3] Update `apps/speckit-rest/src/modules/auth/auth.module.ts`: register `RequestSecurityService`, `LocalhostPerimeterMiddleware`, `TokenRateLimitGuard`; set final `APP_GUARD` order `AuthenticationGuard` → `SessionRouteGuard` → `TokenRateLimitGuard` → `AuthorizationGuard`; remove `AuthService` and `SecurityMiddleware` providers/exports
- [X] T028 [US3] Update `apps/speckit-rest/src/app.module.ts` `configure()` to apply `TelemetryMiddleware, LocalhostPerimeterMiddleware` on `{*path}` (Telemetry first so rejections are still logged once)
- [X] T029 [US3] Update `apps/speckit-rest/src/modules/commands/commands.module.ts` to inject `RequestSecurityService` instead of `AuthService` and call `await this.requestSecurity.enforce(req, res)` at the start of each of the 93 dynamic route handlers, passing the returned actor to `CommandExecutorService.execute`; auth errors flow through the existing `formatErrorResponse` catch
- [X] T030 [US3] Make `catch()` in `apps/speckit-rest/src/common/api-exception.filter.ts` async with an explicit `try/catch` around `await this.requestSecurity.enforce(request, response)` (required because NestJS `ExceptionsHandler` does not attach `.catch()` to async filters): trigger ONLY when `request.user === undefined` AND the exception is either an unmatched-route `NotFoundException` (`exception.message.startsWith("Cannot ")`) or a pre-guard adapter body-parse/payload-limit `HttpException` (`status` in `400 | 413 | 415` with non-auth/authz `cause`); on security failure reply with `formatErrorResponse(secErr)` (`401`/`403`/`429`), otherwise proceed to reply with the original `404`/`400`/`413`/`415`
- [X] T031 [P] [US3] Delete `apps/speckit-rest/src/modules/auth/auth.service.ts` and `apps/speckit-rest/src/modules/auth/security.middleware.ts`; remove `getRequestAuth`, `getRequestAuthOrNull`, `TelemetryContext.getAuth`, `TelemetryContext.getAuthOrNull` from `apps/speckit-rest/src/modules/telemetry/telemetry-context.service.ts` (keep `setAuth`); fix any remaining imports
- [X] T032 [US3] Run `pnpm --filter speckit-rest test`, `pnpm --filter speckit-mcp test`, and `pnpm --filter speckit-rest typecheck`; confirm T022/T023 pass and every pre-existing assertion (401-before-404, session isolation, telemetry, throttler 429, docs) is unchanged and green

**Checkpoint**: All three stories functional; legacy auth plumbing fully removed

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, invariants, and final verification

- [X] T033 [P] Update the `src/modules/auth/` row in `apps/speckit-rest/README.md` (line ~109) to describe `@nestjs/authentication` providers, guards, `LocalhostPerimeterMiddleware`, and `@CurrentUser()`
- [X] T034 [P] Update `docs/security.md` (Public exemptions and auth sections) to describe `@Public()` / offline Scalar plugin routes, the guard order `Host/Origin → Authentication → Session route → Rate limit → Authorization → 404`, and the `@nestjs/authentication` provider chain; keep the "Fastify logs redact `req.headers.authorization`" statement
- [X] T035 Verify static invariants from quickstart.md §4: legacy files absent (`test ! -f` for `auth.service.ts` and `security.middleware.ts`) and `grep -rn 'from "fastify"\|@nestjs/platform-fastify\|@scalar/fastify-api-reference' apps/speckit-rest/src/` lists only `bootstrap.ts` and `docs.service.ts`
- [X] T036 Run `pnpm typecheck && pnpm build && pnpm test` at the repository root (includes `packages/specify-cli/test/drift.test.ts`)
- [X] T037 Execute the live smoke test in `specs/014-nestjs-authentication/quickstart.md` §5 and confirm all six expectations match `contracts/authentication-contract.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **US1 (Phase 3)**: Depends on Foundational
- **US2 (Phase 4)**: Depends on US1 (adds `SessionBearerTokenProvider` and `SessionRouteGuard` onto the same `AuthModule` guard chain and switches controllers from `@CurrentAuth()` to `@CurrentUser()`; legacy telemetry getter removal finishes in Phase 5 `T031`)
- **US3 (Phase 5)**: Depends on US2 (needs both providers registered to replace the legacy middleware safely)
- **Polish (Phase 6)**: Depends on all stories

### Within Each Story

- Tests first and failing → providers/guards/services → module wiring → full-suite run
- `auth.module.ts` edits (T011, T019, T027) are sequential, never parallel

### Parallel Opportunities

- Phase 1: T003 alongside T001/T002
- Phase 2: T004 and T005 in parallel; T006 and T007 in parallel after them
- US1: T008 ∥ T009 (tests); T012 parallel with T010
- US2: T014 ∥ T015 ∥ T016 (tests); T018 ∥ T020 (different files)
- US3: T022 ∥ T023 (tests); T024 ∥ T026; T031 after T027–T030
- Polish: T033 ∥ T034

---

## Parallel Example: User Story 1

```text
# Tests together:
Task: "Unit tests for StaticBearerTokenProvider in apps/speckit-rest/test/static-bearer.provider.test.ts"
Task: "Fail-closed / @Public integration tests in apps/speckit-rest/test/authentication-pipeline.test.ts"

# Then provider and controller change together:
Task: "Implement StaticBearerTokenProvider in apps/speckit-rest/src/modules/auth/providers/static-bearer.provider.ts"
Task: "Switch health.controller.ts to @Public()"
```

---

## Implementation Strategy

### MVP First (US1 + US2, both P1)

1. Complete Phase 1 (Setup) and Phase 2 (Foundational)
2. Complete Phase 3 (US1), then Phase 4 (US2)
3. **STOP and VALIDATE**: all controller routes authenticate/authorize through `@nestjs/authentication` + `@nestjs/authorization`; full REST + MCP suites green (legacy middleware still guards CLI/404 paths)

### Incremental Delivery

1. Setup + Foundational → helper and error mapping ready
2. US1 → static tokens through the official engine (suite green; session tokens pending)
3. US2 → session tokens + native handoff (full suite green — safe stopping point)
4. US3 → perimeter split, dynamic CLI + 404 gate + rate limit via shared chain, legacy deletion
5. Polish → docs, invariants, live smoke test

---

## Notes

- Each task is one atomic, reviewable change; commit per task or logical group (`feat(rest): …`, `test(rest): …`)
- Verify new tests fail before implementing (red → green)
- Never weaken or delete existing assertions; only add new `it` blocks to existing test files
- Do not log or assert on raw bearer secrets; telemetry must stay free of token content

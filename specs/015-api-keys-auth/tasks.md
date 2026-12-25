---

description: "Task list for Simple API-Keys Authentication for Spec Kit REST"
---

# Tasks: Simple API-Keys Authentication for Spec Kit REST

**Input**: Design documents from `/specs/015-api-keys-auth/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api-keys-contract.md, quickstart.md

**Tests**: INCLUDED. Constitution Principle III and spec FR-010 require deterministic unit and HTTP integration tests written before implementation.

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`). All paths are relative to the repository root.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`US1`, `US2`, `US3`) — user-story phases only
- Constrained fields are cited explicitly as `data-model.md` + `Entity.field`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Core API-key types, DI tokens, and error envelope updates (note: `@nestjs/authorization` is uninstalled in `T022` immediately after deleting the files that import it so `tsc --noEmit` stays clean across phases)

- [X] T001 Replace legacy scope/token types with API-key types across `apps/speckit-rest/src/common/types.ts` (export `ApiKeyIdentity` per `data-model.md`: `ApiKeyIdentity.keyId`, `ApiKeyIdentity.name`, and `ApiKeyInput` per `data-model.md`: `ApiKeyInput.name`, `ApiKeyInput.key`), `apps/speckit-rest/src/common/tokens.ts` (replace `AUTH_OPTIONS` with `API_KEY_OPTIONS`), and `apps/speckit-rest/src/modules/auth/auth.types.ts` (export `ApiKeyOptions` per `data-model.md`: `ApiKeyOptions.keys`, `ApiKeyRecord` per `data-model.md`: `ApiKeyRecord.id`, `ApiKeyRecord.name`, `ApiKeyRecord.hash`, `ApiKeySession` per `data-model.md`: `ApiKeySession.method`, `ApiKeySession.keyId`, and `declare module "@nestjs/authentication" { interface AuthenticationTypes { user: ApiKeyIdentity } }`)
- [X] T002 [P] Update `apps/speckit-rest/test/auth-error-formatting.test.ts` (red-first) to expect `401` message `"Missing or invalid API key"`, then update `apps/speckit-rest/src/common/errors.ts` to remove `AuthorizationError` / `formatAuthorizationError` and format `AuthenticationError` and `401` `HttpException` as `{ ok: false, error: { code: "unauthorized", message: "Missing or invalid API key" } }`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Pure API-key generation/resolution helpers, environment config schema, and `@Mutating()` decorator

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T003 [P] Update `apps/speckit-rest/src/modules/auth/auth.helpers.ts`: keep `AUTH_REALM`, `BEARER_CHALLENGE`, `tokenMatches`, and `parseBearerHeader` (preserving `data-model.md` `BearerHeaderParseResult.kind` and `BearerHeaderParseResult.token`), remove `SCOPE_RANK`, `RISK_MIN_SCOPE`, `isSessionTokenRouteAllowed`, `resolveToken`, and `loadScopedTokens`, and implement `generateApiKey()` (`sk_<16hex>_<43base64url>`), `deriveApiKeyId(rawKey)`, `parseApiKeysEnv(raw)` (splitting `<name>:<key>` on the **first** colon only), and `resolveApiKeys(cfg)` returning `ApiKeyInput[]` (per `data-model.md`: `ApiKeyInput.name`, `ApiKeyInput.key`, `ApiKeyOptions.keys`; auto-creating `0600` file in `0700` dir and warning on permissive mode; failing fast at startup on keys `< 16` chars, embedded whitespace, empty/control-char/`> 100`-char names, malformed JSON key files, or duplicate keys)
- [X] T004 [P] Update `apps/speckit-rest/src/common/config.ts`: replace `SPECKIT_REST_TOKEN`, `SPECKIT_REST_TOKEN_FILE`, and `SPECKIT_REST_TOKENS_FILE` with `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, and `SPECKIT_REST_API_KEY_FILE` (default `$XDG_STATE_HOME/speckit-rest/api-key`) and update `Config` (`apiKey?`, `apiKeys?`, `apiKeyFile`)
- [X] T005 [P] Replace the 7 `@Allow*` scope/session decorators in `apps/speckit-rest/src/modules/auth/auth.decorators.ts` with a single `@Mutating()` metadata decorator (`MUTATING_ROUTE_KEY`)
- [X] T006 Run `pnpm --filter speckit-rest test test/bearer-header.test.ts test/auth-error-formatting.test.ts` and confirm both foundational unit suites pass

**Checkpoint**: Types, error formatting, config schema, pure API-key helpers, and `@Mutating()` decorator are ready

---

## Phase 3: User Story 1 - Simple, Unscoped API-Key Authentication (Priority: P1) 🎯 MVP

**Goal**: Single `@nestjs/authentication` `ApiKeyAuthProvider` authenticates all static routes, 93 dynamic CLI routes, and pre-guard `404`/body-parse errors fail-closed with zero scopes, while `ReadOnlyGuard` enforces `--readonly` and `ApiKeyRateLimitGuard` enforces per-key throttling.

**Independent Test**: Unauthenticated requests to protected, undecorated, dynamic CLI, or unknown `/v1/*` routes return `401 unauthorized` (`Missing or invalid API key`) + `WWW-Authenticate: Bearer realm="speckit-rest"`; valid API keys succeed uniformly across read, write, and management endpoints without scope checks; `GET /healthz` and `GET /docs*` stay public; `--readonly` blocks `@Mutating()` routes and non-read CLI commands with `403 read_only_mode`.

### Tests for User Story 1 ⚠️ (write FIRST, ensure they FAIL)

- [X] T007 [P] [US1] Write failing unit tests `apps/speckit-rest/test/api-key.provider.test.ts` covering `generateApiKey`, `deriveApiKeyId`, `parseApiKeysEnv` (including first-colon splitting when the key value contains colons), `resolveApiKeys` (env single, env multi `<key>` and `<name>:<key>`, plain file, JSON file, `0600` auto-creation, permissive-mode warning, and fail-fast errors on `< 16`-char keys, whitespace, control-char/empty/`> 100`-char names, malformed JSON, and duplicate keys), and `ApiKeyAuthProvider` (auto-generated `sk_*` key, custom cloud secret, constant-time SHA-256 without retaining raw keys, case-insensitive `Bearer`, absent/`Basic` → `null`, malformed/unknown → `AuthenticationError` with `BEARER_CHALLENGE`, `TelemetryContext.setAuth`)
- [X] T008 [P] [US1] Update `apps/speckit-rest/test/request-security.test.ts` (red-first) to test `RequestSecurityService.enforce(req, res)` with `ApiKeyAuthProvider`: valid key → `ApiKeyIdentity` (`{ keyId, name }`) attached to `request.user`, missing/invalid key → `AuthenticationError` + `WWW-Authenticate`, per-key `429` + `Retry-After` keyed on `key:${keyId}`, and `rateLimit: 0` disabled

### Implementation for User Story 1

- [X] T009 [US1] Implement `ApiKeyAuthProvider` in `apps/speckit-rest/src/modules/auth/providers/api-key.provider.ts`: extends `AuthenticationProvider<ApiKeyIdentity, ApiKeySession>`, registers in `AuthenticationRegistry` at `order: 0`, hashes `ApiKeyOptions.keys` once in constructor into `ApiKeyRecord[]` (per `data-model.md`: `ApiKeyRecord.id`, `ApiKeyRecord.name`, `ApiKeyRecord.hash`), verifies `parseBearerHeader` tokens via constant-time `crypto.timingSafeEqual` across all records without short-circuiting, records `ApiKeyIdentity` (`data-model.md` `ApiKeyIdentity.keyId`, `ApiKeyIdentity.name`) into `TelemetryContext.setAuth`, returns `{ user, session }` (`data-model.md` `ApiKeySession.method` = `"api-key"`, `ApiKeySession.keyId`), throws `AuthenticationError("Missing or invalid API key", { code: "unauthorized", challenge: BEARER_CHALLENGE })` on malformed/unknown Bearer, and implements `challenge()` (makes T007 pass)
- [X] T010 [P] [US1] Implement `ApiKeyRateLimitGuard` in `apps/speckit-rest/src/modules/auth/guards/api-key-rate-limit.guard.ts` (skips `@Public()` / unset `request.user`, delegates to `RequestSecurityService.enforceRateLimit`) and `ReadOnlyGuard` in `apps/speckit-rest/src/modules/auth/guards/read-only.guard.ts` (checks `@Mutating()` via `Reflector`; throws `ApiError(403, "read_only_mode", "Server is running in read-only mode")` when `config.readonly` is true)
- [X] T011 [US1] Update `apps/speckit-rest/src/modules/auth/request-security.service.ts` (remove `AuthorizationService` and `SessionIsolationPolicy`, key `ThrottlerStorage` on `key:${actor.keyId}`, throw `"Missing or invalid API key"` on unauthenticated requests) and `apps/speckit-rest/src/common/api-exception.filter.ts` (remove `AuthorizationError` import/check while keeping pre-guard `try/catch` 404 and 400/413/415 gating) (makes T008 pass)
- [X] T012 [US1] Rewire `apps/speckit-rest/src/modules/auth/auth.module.ts`: remove `AuthorizationModule`, policies, `SessionTokenStore`, `StaticBearerTokenProvider`, `SessionBearerTokenProvider`, `SessionRouteGuard`, and `TokenRateLimitGuard`; register `ApiKeyAuthProvider`, `RequestSecurityService`, `OriginPerimeterMiddleware`, and global `APP_GUARD` order `AuthenticationGuard` → `ApiKeyRateLimitGuard` → `ReadOnlyGuard`
- [X] T013 [P] [US1] Update telemetry modules to record API-key identity with zero scope field: `apps/speckit-rest/src/modules/telemetry/telemetry.types.ts` (per `data-model.md`: `TelemetryEntry.ts`, `TelemetryEntry.keyId`, `TelemetryEntry.keyName`, `TelemetryEntry.method`, `TelemetryEntry.url`, `TelemetryEntry.status`, `TelemetryEntry.durationMs`), `apps/speckit-rest/src/modules/telemetry/telemetry-context.service.ts` (`ApiKeyIdentity`), and `apps/speckit-rest/src/modules/telemetry/telemetry.middleware.ts` (default `{ keyId: "anonymous", keyName: "anonymous" }`)
- [X] T014 [P] [US1] Remove `AuthorizationService` / `ServerAccessPolicy` from core execution services: update `apps/speckit-rest/src/modules/commands/command-executor.service.ts` (check `spec.risk !== "read" && this.config.readonly` directly → `403 read_only_mode`) and `apps/speckit-rest/src/modules/sdd/sdd-commands.service.ts` (`ensureWritable()` checks `this.config.readonly` directly)
- [X] T015 [P] [US1] Update all REST controllers & project schemas to remove `@Allow*` / `AuthorizationService` / policies and use `@Mutating()` + `@CurrentUser() actor: ApiKeyIdentity`: `apps/speckit-rest/src/modules/sdd/sdd.controller.ts`, `apps/speckit-rest/src/modules/projects/{projects.controller,project-settings.controller,projects.module,projects.schemas}.ts`, `apps/speckit-rest/src/modules/jobs/jobs.controller.ts`, `apps/speckit-rest/src/modules/groups/groups.controller.ts`, `apps/speckit-rest/src/modules/folders/folders.controller.ts`, `apps/speckit-rest/src/modules/mcp/mcp.controller.ts`, `apps/speckit-rest/src/modules/meta/meta.controller.ts`, `apps/speckit-rest/src/modules/verify/verify.controller.ts`, and `apps/speckit-rest/src/modules/workspaces/{assessments,bugs,config}.controller.ts`
- [X] T016 [P] [US1] Update `apps/speckit-rest/src/modules/meta/openapi.ts` to document `Authorization: Bearer <api-key>`, update `ServerInfo.auth` schema to `{ keyId, name }`, and remove `/v1/session-tokens` paths
- [X] T017 [US1] Update `apps/speckit-rest/src/app.module.ts`, `apps/speckit-rest/src/bootstrap.ts`, `apps/speckit-rest/src/main.ts`, and `apps/speckit-rest/src/index.ts` to wire `API_KEY_OPTIONS` (`apiKeys?: string | ApiKeyInput[]`, `resolveApiKeys(config)`), log API key source count without secrets, and export `resolveApiKeys`, `generateApiKey`, `ApiKeyInput`, and `ApiKeyIdentity`

**Checkpoint**: Core API-keys engine, guards, telemetry, and REST endpoints compile and run with `pnpm --filter speckit-rest test test/api-key.provider.test.ts test/request-security.test.ts`

---

## Phase 4: User Story 2 - Config & File-Based API Key Provisioning (Priority: P1)

**Goal**: Declarative single/multi env-var and `0600` file-based API key provisioning works seamlessly in both local zero-config mode and stateless cloud deployments, with `GET /v1/server` returning `{ keyId, name }` and zero raw secret exposure.

**Independent Test**: Booting with `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, or auto-generated `SPECKIT_REST_API_KEY_FILE` authenticates all configured keys, rejects removed keys on restart, enforces `0600`/`0700` file modes, and leaks zero secrets in server responses, errors, or telemetry.

### Tests & Verification for User Story 2

- [X] T018 [P] [US2] Update `apps/speckit-rest/test/authentication-pipeline.test.ts` for API-keys end-to-end flows: undecorated routes fail-closed (`401` + `WWW-Authenticate`) and succeed when authenticated (no scopes), `@Mutating()` returns `403 read_only_mode` under `readonly: true`, `@Public()` (`GET /healthz`) and `GET /docs*` work without a key while `POST /healthz` and `POST /docs/` return `401`, all 93 dynamic CLI routes require an API key, pre-guard malformed/oversized `POST` returns `401` before `400`/`413`, `POST /v1/session-tokens` returns `404` when authenticated, multi-key concurrent `Promise.all` requests isolate `{ keyId, name }` in responses and telemetry, and `rateLimit: 2` throttles per `keyId`
- [X] T019 [US2] Add integration test in `apps/speckit-rest/test/authentication-pipeline.test.ts` verifying startup provisioning from `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS` (`name:key` + unnamed entries), and auto-created `0600` `SPECKIT_REST_API_KEY_FILE` (including key rotation across app restart rejecting the removed key with `401` and `GET /v1/server` exposing only `{ keyId, name }`)
- [X] T020 [US2] Run `pnpm --filter speckit-rest test test/bearer-header.test.ts test/auth-error-formatting.test.ts test/api-key.provider.test.ts test/request-security.test.ts test/authentication-pipeline.test.ts` and confirm all 5 suites pass

**Checkpoint**: US1 + US2 fully verified end-to-end for local & cloud API-key provisioning

---

## Phase 5: User Story 3 - Removal of Legacy Token/Session/Scope Concepts & Client Alignment (Priority: P2)

**Goal**: Delete all obsolete REST session/static/policy source & test files, uninstall `@nestjs/authorization`, migrate remaining REST test suites, and align `@speckit-studio/client`, `apps/speckit-mcp`, `apps/speckit-acp`, `apps/speckit-web`, `packages/specify-cli`, and `packages/sandbox-sdk` to the simplified API-keys contract.

**Independent Test**: Zero legacy auth/session/policy files exist; every workspace package typechecks, builds, and passes all deterministic tests using `apiKey` / `SPECKIT_REST_API_KEY`.

### REST Cleanup & Test Suite Migration

- [X] T021 [US3] Delete superseded REST files: `apps/speckit-rest/src/modules/auth/providers/static-bearer.provider.ts`, `apps/speckit-rest/src/modules/auth/providers/session-bearer.provider.ts`, `apps/speckit-rest/src/modules/auth/guards/session-route.guard.ts`, `apps/speckit-rest/src/modules/auth/guards/token-rate-limit.guard.ts`, `apps/speckit-rest/src/modules/auth/session-tokens.store.ts`, `apps/speckit-rest/src/modules/auth/policies/` (`server-access.policy.ts`, `session-isolation.policy.ts`, `job.policy.ts`), `apps/speckit-rest/src/modules/projects/session-tokens.controller.ts`, and obsolete test files (`static-bearer.provider.test.ts`, `session-bearer.provider.test.ts`, `authorization-policies.test.ts`, `session-tokens.test.ts`, `session-token-routes.test.ts`)
- [X] T022 [US3] Remove `"@nestjs/authorization"` from `dependencies` in `apps/speckit-rest/package.json` and run `pnpm install` to update `pnpm-lock.yaml`
- [X] T023 [US3] Migrate remaining REST test files (`apps/speckit-rest/test/server.test.ts`, `nest-bootstrap.test.ts`, `advanced.test.ts`, `daily-ops.test.ts`, `folders.test.ts`, `groups.test.ts`, `project-settings.test.ts`, `sandbox-jobs.test.ts`, `telemetry.test.ts`) from `token`/`scopedTokens`/`tokenName`/`scope` to `apiKeys`/`keyId`/`keyName` (removing deleted scope-denial / session-token assertions while keeping all security, `--readonly`, rate-limit, concurrency, and telemetry assertions intact)
- [X] T024 [US3] Run `pnpm --filter speckit-rest typecheck && pnpm --filter speckit-rest test` and confirm all REST tests pass

### Monorepo Client & App Alignment

- [X] T025 [US3] Update `packages/client/src/browser.ts`, `packages/client/src/client.ts`, and `packages/client/src/index.ts`: switch `BrowserSpecKitRestClient` and `SpecKitRestClient` options to `apiKey` / `apiKeyFile` (env `SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEY_FILE`, default `~/.local/state/speckit-rest/api-key`, exporting `defaultApiKeyPath` and `readApiKeyFile` from `client.ts` and `index.ts`), update `ServerInfo.auth` to `{ keyId: string; name: string }`, and remove `createSessionToken`, `revokeSessionToken`, `IssuedSessionToken`, `TokenScope`, `defaultTokenPath`, and `readTokenFile`
- [X] T026 [P] [US3] Update `apps/speckit-mcp/src/config.ts`, `apps/speckit-mcp/src/cli.ts`, and `apps/speckit-mcp/test/{mcp,groups-mcp}.test.ts` to use `SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEY_FILE` and `apiKeys` / `apiKey`
- [X] T027 [P] [US3] Update `apps/speckit-acp`: delete `apps/speckit-acp/src/rest-tokens.ts` and `apps/speckit-acp/test/rest-tokens.test.ts`; remove `RestSessionTokenClient`, `activeTokens`, and `revokeActiveToken` from `apps/speckit-acp/src/{server,sessions}.ts`; forward the caller's API key via `SPECKIT_REST_API_KEY` to MCP stdio/sandbox servers; scrub `SPECKIT_REST_API_KEY*` alongside `SPECKIT_REST_TOKEN*` in `apps/speckit-acp/src/{process,usage/exec}.ts`; and update `apps/speckit-acp/test/{gateway-sandbox,idle-eviction,sandbox-connector}.test.ts` to replace obsolete `SessionTokenClient` / `token_issue_failed` / revocation assertions with `SPECKIT_REST_API_KEY` forwarding checks
- [X] T028 [P] [US3] Update `apps/speckit-web/src/api.ts` (`createClient` passes `apiKey`), `apps/speckit-web/src/app.tsx` (`isReadonly = Boolean(serverInfo?.readonly)`, `isAdmin = !isReadonly`), and `apps/speckit-web/src/components/shell/app-side-nav.tsx` (remove `serverInfo.auth.scope` reference)
- [X] T029 [P] [US3] Update `packages/specify-cli/test/runner.test.ts`, `packages/specify-cli/test/fixtures/fake-specify.mjs`, and `packages/sandbox-sdk/test/harnesses.test.ts` to verify `SPECKIT_REST_API_KEY` is scrubbed from spawned child processes

**Checkpoint**: All workspace packages aligned to API keys with zero legacy session/scoped token plumbing remaining

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates, static invariant checks, full monorepo verification, and live smoke test

- [X] T030 [P] Update `apps/speckit-rest/README.md` to document API-keys auth (`SPECKIT_REST_API_KEY`, `SPECKIT_REST_API_KEYS`, `SPECKIT_REST_API_KEY_FILE`, `ApiKeyAuthProvider`, `@Mutating()`, `ReadOnlyGuard`)
- [X] T031 [P] Update `docs/security.md`, `docs/configuration.md`, and `docs/api-reference.md` to document the simple unscoped API-keys model, new env vars, updated `GET /v1/server` `auth` shape, and removal of session tokens and token scopes
- [X] T032 Verify static architectural invariants from `specs/015-api-keys-auth/quickstart.md` §4 (all superseded files deleted, `@nestjs/authorization` absent from `apps/speckit-rest/package.json`, and Fastify/Scalar imports confined to `bootstrap.ts` and `docs.service.ts`)
- [X] T033 Run `pnpm typecheck && pnpm build && pnpm test` at the repository root (includes `packages/specify-cli/test/drift.test.ts` and all 8 workspace packages)
- [X] T034 Execute the cloud/local live smoke test in `specs/015-api-keys-auth/quickstart.md` §5 (`SPECKIT_REST_HOST=0.0.0.0`, `SPECKIT_REST_PORT=0`, `SPECKIT_REST_API_KEY`) and confirm all 6 expectations pass against `contracts/api-keys-contract.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **US1 (Phase 3)**: Depends on Foundational
- **US2 (Phase 4)**: Depends on US1 (exercises end-to-end startup provisioning through `ApiKeyAuthProvider` and `AppModule`)
- **US3 (Phase 5)**: Depends on US1/US2 (`T021`–`T024` clean up REST and uninstall `@nestjs/authorization` before `T025` updates `@speckit-studio/client`, which unblocks `T026`–`T029` in parallel)
- **Polish (Phase 6)**: Depends on all stories

### Parallel Opportunities

- Phase 1: `T001 ∥ T002`
- Phase 2: `T003 ∥ T004 ∥ T005`, then `T006`
- US1: `T007 ∥ T008` (tests); `T010 ∥ T013 ∥ T014 ∥ T015 ∥ T016` alongside `T009`
- US3: `T026 ∥ T027 ∥ T028 ∥ T029` in parallel once `T025` (`@speckit-studio/client`) finishes
- Polish: `T030 ∥ T031`

---

## Parallel Example: User Story 3 (Workspace Alignment)

```text
# After T025 updates @speckit-studio/client, align all consumers in parallel:
Task: "Update apps/speckit-mcp config, cli, and tests for SPECKIT_REST_API_KEY"
Task: "Remove RestSessionTokenClient and update apps/speckit-acp for SPECKIT_REST_API_KEY"
Task: "Update apps/speckit-web createClient and remove serverInfo.auth.scope"
Task: "Assert SPECKIT_REST_API_KEY env scrubbing in packages/specify-cli and packages/sandbox-sdk tests"
```

---

## Implementation Strategy

### MVP First (US1 + US2)

1. Complete Phase 1 (Setup) and Phase 2 (Foundational)
2. Complete Phase 3 (US1) and Phase 4 (US2)
3. **STOP and VALIDATE**: `speckit-rest` authenticates via simple unscoped API keys locally and in the cloud with all unit + pipeline integration tests passing

### Full Delivery

4. Complete Phase 5 (US3): delete legacy REST auth files, uninstall `@nestjs/authorization`, migrate remaining REST test suites, and align all workspace clients (`client`, `speckit-mcp`, `speckit-acp`, `speckit-web`, `specify-cli`, `sandbox-sdk`)
5. Complete Phase 6 (Polish): update docs, check static invariants, run full root `pnpm typecheck && pnpm build && pnpm test`, and execute the live smoke test

---

## Notes

- Every task is scoped to exact file paths and avoids raw secret logging in tests, errors, and telemetry
- All constrained fields from `data-model.md` (`ApiKeyIdentity.*`, `ApiKeySession.*`, `ApiKeyRecord.*`, `ApiKeyInput.*`, `ApiKeyOptions.keys`, `BearerHeaderParseResult.*`, `TelemetryEntry.*`) are explicitly cited in implementing tasks
- Verify red-first test failures before implementing `T002`, `T009`, and `T011`

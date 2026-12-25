# Tasks: Simplify Spec Kit REST Bootstrap & Entry Point to Idiomatic NestJS

**Input**: Design documents from `/specs/012-simplify-nestjs-bootstrap/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/bootstrap-api.md](./contracts/bootstrap-api.md), [quickstart.md](./quickstart.md)

**Tests**: Required by `spec.md` (FR-005, SC-003, Edge Cases) and Constitution Principle III (Test-First Verification). Every existing test suite must migrate cleanly with zero weakened or removed assertions, plus new deterministic tests for native `NestFastifyApplication`, double `close()` idempotency, ephemeral port `0` `getUrl()`, and `StartupLifecycleService`.

**Organization**: Tasks are grouped by phase and user story to enable incremental implementation and independent verification.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)
- Exact file paths are included in every task description.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm the workspace builds and passes before refactoring bootstrap and entry point files.

- [X] T001 Verify clean baseline build and tests for `apps/speckit-rest` and `apps/speckit-mcp` via `pnpm --filter speckit-rest test && pnpm --filter speckit-mcp test`

---

## Phase 2: Foundational (Lifecycle Infrastructure & DI Wiring)

**Purpose**: Introduce the NestJS `OnApplicationBootstrap` lifecycle hook and DI token required before simplifying `bootstrap.ts` and `main.ts`.

**⚠️ CRITICAL**: Must complete before User Story 1 and User Story 2 implementation begins.

- [X] T002 Add `STANDALONE_BOOT` symbol token in `apps/speckit-rest/src/common/tokens.ts` per `data-model.md` (`STANDALONE_BOOT`)
- [X] T003 Create `StartupLifecycleService` implementing `OnApplicationBootstrap` (with explicit `@Inject(APP_CONFIG_KEY)`, `@Inject(STANDALONE_BOOT)`, and `@Optional() @Inject(SBX_CLI)` constructor decorators, missing-root warnings via NestJS `Logger`, and non-blocking `sweepOrphanJobSandboxes`) in `apps/speckit-rest/src/common/startup-lifecycle.service.ts` per `data-model.md` (`StartupLifecycleService`)
- [X] T004 Extend `AppModuleOptions` with `AppModuleOptions.standaloneBoot` (`data-model.md`), provide `STANDALONE_BOOT` (default `false`), and register `StartupLifecycleService` in `apps/speckit-rest/src/app.module.ts`

**Checkpoint**: `StartupLifecycleService` is wired into NestJS DI and safely disabled by default for non-standalone callers.

---

## Phase 3: User Story 1 - Minimal, Idiomatic NestJS Server Entry Point (Priority: P1) 🎯 MVP

**Goal**: Provide a single shared `FastifyAdapter` + `NestFastifyApplication` factory and simplify `src/main.ts` into a concise (~38-line) idiomatic NestJS entry point with zero raw `FastifyInstance` casts or inline housekeeping.

**Independent Test**: Build and boot `apps/speckit-rest/dist/main.js` on ephemeral port `0`; verify clean NestJS startup logs with resolved loopback URL, missing-root warning behavior, non-blocking orphan sweep via `StartupLifecycleService`, and clean `SIGTERM` shutdown via NestJS shutdown hooks.

### Implementation for User Story 1

- [X] T005 [US1] Refactor `apps/speckit-rest/src/bootstrap.ts` to remove the custom `App` proxy facade, raw `FastifyInstance` casts, and internal `VERSION` re-export, implementing `createFastifyAdapter()`, `createApp()`, and `buildApp()` returning `App` (`NestFastifyApplication`) per `contracts/bootstrap-api.md` and `data-model.md` (`App`, `CreateAppOptions.fastifyLogger`, `CreateAppOptions.nestLogger`, `AppDeps.config`, `AppDeps.token`, `AppDeps.logger`)
- [X] T006 [US1] Update package exports in `apps/speckit-rest/src/index.ts` to export `createApp`, `createFastifyAdapter`, `buildApp`, `type App`, `type AppDeps`, and `type CreateAppOptions` from `./bootstrap.js` and `VERSION` directly from `./common/version.js`
- [X] T007 [US1] Simplify `apps/speckit-rest/src/main.ts` to call `createApp({ defaultStateDir: true, checkVersionOnBoot: true, standaloneBoot: true, fastifyLogger: ... })`, `app.enableShutdownHooks()`, `app.listen(config.port, config.host)`, and `app.getUrl()`, removing all `fastify` imports, `FastifyInstance` casts, `fs.existsSync` checks, and inline `sweepOrphanJobSandboxes` calls per `contracts/bootstrap-api.md`

### Tests for User Story 1

- [X] T008 [US1] Add deterministic tests in `apps/speckit-rest/test/nest-bootstrap.test.ts` verifying `StartupLifecycleService` (`standaloneBoot: true` warns on missing root and invokes injected fake `sbxCli` reap vs `standaloneBoot: false` no-op) and ephemeral port `0` `app.listen(0, "127.0.0.1")` + `app.getUrl()` resolution with `Host` header acceptance

**Checkpoint**: User Story 1 is complete — `main.ts` and `bootstrap.ts` are idiomatic NestJS with zero custom Fastify wrapper plumbing.

---

## Phase 4: User Story 2 - Native NestJS Application Instance Returned by Programmatic Bootstrap (Priority: P1)

**Goal**: Migrate all programmatic test callers across `apps/speckit-rest` and `apps/speckit-mcp` from removed facade properties (`app.nestApp`, `app.jobs`, `app.sessionTokens`, `app.server`, `app.listen({ host, port })`) to native `NestFastifyApplication` methods (`app.get(...)`, `app.listen(0, "127.0.0.1")`, `app.getUrl()`), and verify idempotent teardown.

**Independent Test**: Run `pnpm --filter speckit-rest test` and `pnpm --filter speckit-mcp test` confirming every migrated suite passes with zero weakened assertions.

### Implementation & Test Migration for User Story 2

- [X] T009 [P] [US2] Update `apps/speckit-rest/test/nest-bootstrap.test.ts` to use native `NestFastifyApplication` (`app.get(JobStore)`, `app.get(SessionTokenStore)`, `app.get(...)` directly instead of `app.nestApp` / `app.jobs` / `app.sessionTokens`, and `createFastifyAdapter()` in `Test.createTestingModule`), and add an explicit double `app.close()` idempotency assertion
- [X] T010 [P] [US2] Update live SSE stream test in `apps/speckit-rest/test/server.test.ts` to replace `app.listen({ host: "127.0.0.1", port: 0 })` and `app.server.address()` with `await app.listen(0, "127.0.0.1")` and `await app.getUrl()`
- [X] T011 [P] [US2] Update `apps/speckit-rest/test/session-tokens.test.ts` to replace `app.sessionTokens.setClock(...)` with `app.get(SessionTokenStore).setClock(...)`
- [X] T012 [P] [US2] Update `apps/speckit-mcp/test/mcp.test.ts` to replace `restApp.listen({ host: "127.0.0.1", port: 0 })` and `restApp.server.address()` with `await restApp.listen(0, "127.0.0.1")` and `await restApp.getUrl()`
- [X] T013 [P] [US2] Update `apps/speckit-mcp/test/groups-mcp.test.ts` to replace `restApp.listen({ host: "127.0.0.1", port: 0 })` and `restApp.server.address()` with `await restApp.listen(0, "127.0.0.1")` and `await restApp.getUrl()`

**Checkpoint**: All programmatic callers across `speckit-rest` and `speckit-mcp` use standard `NestFastifyApplication` natively.

---

## Phase 5: User Story 3 - Preserved Security, Runtime Behavior & Test Fidelity (Priority: P2)

**Goal**: Preserve 100% of security perimeter guarantees (including unlisted-route session-token deny-by-default), monorepo test coverage, and live compiled/dev server runtime parity.

**Independent Test**: Run full monorepo `pnpm build`, `pnpm typecheck`, `pnpm test`, and live server smoke testing per `quickstart.md`.

### Implementation & Verification for User Story 3

- [X] T014 [US3] Update `apps/speckit-rest/test/session-token-routes.test.ts` to mount `/v1/future-unlisted-route` as an idiomatic NestJS `@Controller` (`@AllowRead()`) via `Test.createTestingModule` + `createFastifyAdapter()` and replace `app.jobs` with `app.get(JobStore)`, verifying admin `200` and session-token `403 session_token_route`
- [X] T015 [US3] Run full monorepo build, typecheck, and test suites (`pnpm build && pnpm typecheck && pnpm test`) and verify zero failures, zero warnings, and zero weakened assertions
- [X] T016 [US3] Execute live server smoke test per `specs/012-simplify-nestjs-bootstrap/quickstart.md` against both compiled `node apps/speckit-rest/dist/main.js` and dev `pnpm --filter speckit-rest dev` on `SPECKIT_REST_PORT=0` (verifying `/healthz`, `/docs/`, `401`, `403`, `/v1/server`, `/v1/commands`, invalid env exit `1`, and clean `SIGTERM` shutdown)

**Checkpoint**: Full end-to-end runtime parity and security fidelity proven across builds, tests, and live boot.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Update documentation and run final static cleanliness checks.

- [X] T017 [P] Update programmatic usage snippet in `docs/development.md` to use idiomatic `await app.listen(config.port, config.host)` and `await app.getUrl()`
- [X] T018 [P] Update NestJS layout table in `apps/speckit-rest/README.md` for `src/main.ts`, `src/bootstrap.ts`, and `src/common/`
- [X] T019 Run static checks from `specs/012-simplify-nestjs-bootstrap/quickstart.md` confirming zero `FastifyInstance`/`getHttpAdapter`/`.bind(fastify)` matches in `apps/speckit-rest/src/main.ts` and `apps/speckit-rest/src/bootstrap.ts`, concise line counts, and clean diff

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately (`T001`).
- **Phase 2 (Foundational)**: Depends on `T001`. `T002` → `T003` → `T004` (sequential within NestJS DI wiring).
- **Phase 3 (US1 - Entry Point & Shared Factory)**: Depends on Phase 2 (`T004`). `T005` → `T006` & `T007` → `T008`.
- **Phase 4 (US2 - Native `NestFastifyApplication` Callers)**: Depends on `T005` and `T006` (US1 shared factory exports). `T009`, `T010`, `T011`, `T012`, `T013` are independent files and can run in parallel (`T009` after `T008` since both edit `nest-bootstrap.test.ts`).
- **Phase 5 (US3 - Security & Runtime Parity)**: `T014` depends on `T005`; `T015` depends on `T007`–`T014`; `T016` depends on `T015`.
- **Phase 6 (Polish)**: `T017` and `T018` can run in parallel after `T007`; `T019` runs last as final verification gate.

### Parallel Opportunities

```bash
# Phase 4 — Migrate 5 independent test files in parallel (after T005, T006, T008):
T009: apps/speckit-rest/test/nest-bootstrap.test.ts
T010: apps/speckit-rest/test/server.test.ts
T011: apps/speckit-rest/test/session-tokens.test.ts
T012: apps/speckit-mcp/test/mcp.test.ts
T013: apps/speckit-mcp/test/groups-mcp.test.ts

# Phase 6 — Update docs in parallel:
T017: docs/development.md
T018: apps/speckit-rest/README.md
```

---

## Implementation Strategy

### MVP First (Phases 1–3)

1. Complete Phase 1 baseline check and Phase 2 `StartupLifecycleService` + `AppModule` wiring (`T001`–`T004`).
2. Complete Phase 3 shared `bootstrap.ts` factory + simplified `main.ts` + lifecycle tests (`T005`–`T008`).
3. Validate standalone server boot and lifecycle behavior independently.

### Full Incremental Delivery (Phases 4–6)

4. Migrate all 5 test files in Phase 4 (`T009`–`T013`) and unlisted-route controller test in Phase 5 (`T014`) to native `NestFastifyApplication`.
5. Run full monorepo `pnpm build && pnpm typecheck && pnpm test` (`T015`) and live smoke test (`T016`).
6. Finish documentation updates (`T017`–`T018`) and static verification gate (`T019`).

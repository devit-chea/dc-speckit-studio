# Tasks: HTTP-Adapter-Agnostic Telemetry & Controller Architecture

**Input**: Design documents from `/specs/013-agnostic-audit-controllers/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/telemetry-and-http-api.md](./contracts/telemetry-and-http-api.md), [quickstart.md](./quickstart.md)

**Tests**: Required by `spec.md` (FR-009, SC-001–SC-004, Edge Cases) and Constitution Principle III. Existing REST, MCP, and client tests preserve 100% of behavioral assertions (updating `auditLog` → `telemetryLog` per approved rename), supplemented by dedicated concurrency-isolation, error-path, `204`, and out-of-request no-op tests in `apps/speckit-rest/test/telemetry.test.ts`.

**Organization**: Tasks are grouped by phase and user story for incremental delivery and parallel execution on disjoint files.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)
- Exact file paths are included in every task description.

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm clean baseline before refactoring telemetry, security middleware, and controllers.

- [X] T001 Verify clean baseline tests for `apps/speckit-rest`, `apps/speckit-mcp`, and `packages/client` via `pnpm --filter speckit-rest test && pnpm --filter speckit-mcp test && pnpm --filter @speckit-studio/client typecheck`

---

## Phase 2: Foundational (Telemetry Module, HTTP Response Wrapper, Adapter-Agnostic Auth & AppModule Wiring)

**Purpose**: Build the adapter-agnostic telemetry subsystem, `HttpResponse` interceptor, `ApiExceptionFilter`, `@CurrentAuth()` decorator, `SecurityMiddleware`, and `AppModule.configure()` wiring that all user stories build on.

**⚠️ CRITICAL**: Complete all foundational tasks before User Story implementation begins.

- [X] T002 [P] Rename `SPECKIT_REST_AUDIT_LOG` → `SPECKIT_REST_TELEMETRY_LOG` and `Config.auditLog` → `Config.telemetryLog` in `apps/speckit-rest/src/common/config.ts` per `data-model.md` (`Config.telemetryLog`), and remove obsolete `RUNTIME_PORT` in `apps/speckit-rest/src/common/tokens.ts`
- [X] T003 [P] Create `HttpResponse<T>`, `httpResponse()`, and `HttpResponseInterceptor` (`APP_INTERCEPTOR` using `HttpAdapterHost.httpAdapter.status()` and `setHeader()`) in `apps/speckit-rest/src/common/http-response.ts` per `data-model.md` (`HttpResponse.body`, `HttpResponse.status`, `HttpResponse.headers`)
- [X] T004 [P] Refactor `ApiExceptionFilter` in `apps/speckit-rest/src/common/api-exception.filter.ts` to inject `HttpAdapterHost`, reply via `httpAdapter.reply()`, and log via NestJS `Logger` with zero `fastify` imports
- [X] T005 [P] Create telemetry types (`TelemetryMetadata`, `TelemetryEntry`, `TelemetryRequestState`) in `apps/speckit-rest/src/modules/telemetry/telemetry.types.ts` per `data-model.md`
- [X] T006 [P] Create `TELEMETRY_META_KEY` and `@TelemetryMeta()` metadata decorator in `apps/speckit-rest/src/modules/telemetry/telemetry.decorator.ts`
- [X] T007 Create `TelemetryContext` service (`AsyncLocalStorage` + `WeakMap<IncomingMessage, TelemetryRequestState>` + `getRequestAuth` / `getRequestAuthOrNull` helpers) in `apps/speckit-rest/src/modules/telemetry/telemetry-context.service.ts` per `data-model.md` (`TelemetryRequestState`)
- [X] T008 Create `TelemetryService` (append-only `0600` JSONL writer configured from `Config.telemetryLog` + request-scoped `setMeta()` no-op-safe outside HTTP requests) in `apps/speckit-rest/src/modules/telemetry/telemetry.service.ts` per `data-model.md` (`TelemetryEntry`, `TelemetryMetadata`)
- [X] T009 [P] Create `TelemetryMiddleware` (`NestMiddleware` initializing `TelemetryRequestState`, attaching single-writer `res.once("finish")` JSONL flush, and entering `TelemetryContext.run()`) in `apps/speckit-rest/src/modules/telemetry/telemetry.middleware.ts`
- [X] T010 [P] Create `TelemetryInterceptor` (`APP_INTERCEPTOR` merging `@TelemetryMeta()` and route params `projectId`/`groupId` into `TelemetryRequestState.meta`) in `apps/speckit-rest/src/modules/telemetry/telemetry.interceptor.ts`
- [X] T011 Create `@Global()` `TelemetryModule` wiring `TelemetryContext`, `TelemetryService`, `TelemetryMiddleware`, and global `TelemetryInterceptor` in `apps/speckit-rest/src/modules/telemetry/telemetry.module.ts`
- [X] T012 [P] Remove `FastifyRequest` import from `apps/speckit-rest/src/modules/auth/auth.decorators.ts` and add `@CurrentAuth()` parameter decorator returning `AuthContext` via `TelemetryContext`
- [X] T013 [P] Update `apps/speckit-rest/src/modules/auth/auth.service.ts` to delegate request auth storage/lookup to `TelemetryContext` instead of `common/audit.ts`
- [X] T014 [P] Create adapter-agnostic `SecurityMiddleware` (`NestMiddleware` checking live port via `HttpAdapterHost.httpAdapter.getHttpServer().address()`, `Host`, `Origin`, public routes, Bearer token, `SessionIsolationPolicy.accessRoute`, and `@nestjs/throttler` storage, writing denials to standard Node `ServerResponse`) in `apps/speckit-rest/src/modules/auth/security.middleware.ts`, update `apps/speckit-rest/src/modules/auth/auth.module.ts`, and delete `apps/speckit-rest/src/modules/auth/security-lifecycle.service.ts`
- [X] T015 Update `apps/speckit-rest/src/common/core.module.ts` to register `HttpResponseInterceptor` (`APP_INTERCEPTOR`) and remove `AuditService`/`AuditLifecycleService`, then delete `apps/speckit-rest/src/common/audit.ts`
- [X] T016 Update `apps/speckit-rest/src/app.module.ts` to import `TelemetryModule`, implement `NestModule.configure(consumer)` mounting `TelemetryMiddleware` and `SecurityMiddleware` on `"{*path}"`, and remove the obsolete `RUNTIME_PORT` provider/export

**Checkpoint**: Adapter-agnostic telemetry pipeline, `SecurityMiddleware`, `@CurrentAuth()`, `HttpResponseInterceptor`, and `ApiExceptionFilter` are wired into `AppModule`.

---

## Phase 3: User Story 1 - HTTP-Adapter-Agnostic Telemetry Recording & Metadata Attachment (Priority: P1) 🎯 MVP

**Goal**: Replace every legacy `setAuditMeta(req, ...)` call site in controllers with `@TelemetryMeta()` / `TelemetryService.setMeta()`, complete the `auditLog` → `telemetryLog` API/SDK rename, and prove concurrency isolation, error-path telemetry, `204` telemetry, and out-of-request no-op safety.

**Independent Test**: Run `pnpm --filter speckit-rest test test/telemetry.test.ts test/groups.test.ts test/session-tokens.test.ts` verifying every telemetry entry field, concurrency isolation, and `GET /v1/server` `telemetryLog`.

### Implementation for User Story 1

- [X] T017 [P] [US1] Refactor `apps/speckit-rest/src/modules/projects/session-tokens.controller.ts` to remove `@Req()` / `FastifyRequest` and declare `@TelemetryMeta({ sandboxed: true })`
- [X] T018 [P] [US1] Refactor `apps/speckit-rest/src/modules/groups/groups.controller.ts` to remove all `@Req()` / `FastifyRequest` parameters, declare `@TelemetryMeta({ action })` on all 8 mutating routes, and call `this.telemetry.setMeta({ group: group.id })` in `create()`
- [X] T019 [P] [US1] Refactor `apps/speckit-rest/src/modules/meta/meta.controller.ts` to use `@CurrentAuth()` and return `telemetryLog: Boolean(this.config.telemetryLog)`, and rename `ServerInfo.auditLog` → `ServerInfo.telemetryLog` in `packages/client/src/types.ts` per `data-model.md` (`ServerInfo.telemetryLog`)

### Tests for User Story 1

- [X] T020 [US1] Rename `apps/speckit-rest/test/audit.test.ts` to `apps/speckit-rest/test/telemetry.test.ts`, update to `telemetryLog`, and add deterministic tests verifying concurrent overlapping request isolation, error-path telemetry after `setMeta()`, `204 No Content` telemetry, and out-of-request `TelemetryService.setMeta()` no-op safety

**Checkpoint**: User Story 1 is complete — telemetry is renamed everywhere and completely decoupled from raw HTTP request objects.

---

## Phase 4: User Story 2 - Decoupled, Platform-Agnostic Controllers, Services, Security Perimeter & Dynamic Routes (Priority: P1)

**Goal**: Strip every remaining `FastifyRequest`, `FastifyReply`, `FastifyInstance`, `@Req()`, and `@Res()` from all remaining controllers, domain services, SSE streaming, and the 93 dynamic CLI command routes.

**Independent Test**: Static grep confirms ONLY `bootstrap.ts` and `docs.service.ts` import `fastify` in `apps/speckit-rest/src/` and zero `@Req()`/`@Res()` remain; all REST controller and dynamic CLI route tests pass.

### Implementation for User Story 2

- [X] T021 [P] [US2] Refactor `apps/speckit-rest/src/modules/projects/projects.controller.ts` to remove `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()`, using `@CurrentAuth()` and `httpResponse()`
- [X] T022 [P] [US2] Refactor `apps/speckit-rest/src/modules/jobs/jobs.controller.ts` to remove `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()`/`reply.hijack()`, using `@CurrentAuth()`, `httpResponse()`, and native NestJS `@Sse(":id/events")` returning `Observable<MessageEvent>`
- [X] T023 [P] [US2] Refactor `apps/speckit-rest/src/modules/verify/verify.service.ts` and `apps/speckit-rest/src/modules/verify/verify.controller.ts` to remove `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()`, using `TelemetryService.setMeta()` and `httpResponse()`
- [X] T024 [P] [US2] Refactor `apps/speckit-rest/src/modules/sdd/sdd-commands.service.ts`, `apps/speckit-rest/src/modules/sdd/sdd-sessions.service.ts`, and `apps/speckit-rest/src/modules/sdd/sdd.controller.ts` to remove all `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()`, passing `projectId`, `body`, and `@CurrentAuth()` cleanly and returning `HttpResponse`
- [X] T025 [P] [US2] Refactor `apps/speckit-rest/src/modules/workspaces/bugs.controller.ts` and `apps/speckit-rest/src/modules/workspaces/assessments.controller.ts` to remove all `FastifyRequest`/`FastifyReply`/`@Req()`/`@Res()` and pass `projectId` and `body` directly to `SddCommandsService`
- [X] T026 [P] [US2] Refactor `apps/speckit-rest/src/modules/commands/command-executor.service.ts` into a pure `execute(spec, input) -> Promise<HttpResponse>` using `TelemetryService.setMeta()` and refactor `apps/speckit-rest/src/modules/commands/commands.module.ts` to register all 93 CLI routes via `HttpAdapterHost` verb/reply/header methods with zero `fastify` imports

**Checkpoint**: User Story 2 is complete — zero files outside `bootstrap.ts` and `docs.service.ts` import `fastify`, and zero controllers/services accept raw HTTP request/response objects.

---

## Phase 5: User Story 3 - Full Security, Telemetry & Behavioral Parity Across All Workspaces (Priority: P2)

**Goal**: Migrate remaining test config keys (`auditLog` → `telemetryLog`) and prove 100% build, typecheck, automated test, and live server smoke parity across the entire monorepo.

**Independent Test**: `pnpm build && pnpm typecheck && pnpm test` passes across all workspace packages and live smoke test passes with `SPECKIT_REST_TELEMETRY_LOG` and `SPECKIT_REST_PORT=0`.

### Implementation & Verification for User Story 3

- [X] T027 [P] [US3] Update test config keys (`auditLog` → `telemetryLog`) and filenames (`audit.jsonl` → `telemetry.jsonl`) in `apps/speckit-rest/test/advanced.test.ts`, `apps/speckit-rest/test/groups.test.ts`, `apps/speckit-rest/test/nest-bootstrap.test.ts`, `apps/speckit-rest/test/sandbox-jobs.test.ts`, and `apps/speckit-rest/test/session-tokens.test.ts`, verifying `GET /v1/server` returns `telemetryLog`
- [X] T028 [US3] Run full monorepo build, typecheck, and deterministic test suites (`pnpm build && pnpm typecheck && pnpm test`) and confirm zero failures, zero startup warnings, and zero weakened assertions
- [X] T029 [US3] Execute live server smoke test per `specs/013-agnostic-audit-controllers/quickstart.md` with `SPECKIT_REST_PORT=0` and `SPECKIT_REST_TELEMETRY_LOG` (verifying `/healthz`, `/docs/`, `401`, `403`, `/v1/server` `telemetryLog: true`, `/v1/commands`, mode `0600` telemetry JSONL with zero token leakage, and clean `SIGTERM` shutdown)

**Checkpoint**: Full workspace behavioral parity, security perimeter order, SSE streaming, and telemetry recording verified end-to-end.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Update configuration/security/API documentation and run final static isolation & rename gates.

- [X] T030 [P] Update `apps/speckit-rest/.env.example` and `apps/speckit-rest/README.md` for `SPECKIT_REST_TELEMETRY_LOG`, `src/modules/telemetry/`, and adapter-agnostic architecture
- [X] T031 [P] Update `docs/configuration.md`, `docs/security.md`, `docs/api-reference.md`, and `docs/README.md` to replace `SPECKIT_REST_AUDIT_LOG` / `audit.jsonl` / `audit` terminology with `SPECKIT_REST_TELEMETRY_LOG` / `telemetry.jsonl` / `telemetry`
- [X] T032 Run all static verification checks from `specs/013-agnostic-audit-controllers/quickstart.md` confirming ONLY `bootstrap.ts` and `docs.service.ts` import `fastify` in `apps/speckit-rest/src/`, zero `@Req()`/`@Res()` remain in `apps/speckit-rest/src/`, and zero legacy `auditLog`/`SPECKIT_REST_AUDIT_LOG`/`setAuditMeta`/`AuditService` identifiers remain across `apps/speckit-rest/`, `packages/client/`, and `docs/`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately (`T001`).
- **Phase 2 (Foundational)**: Depends on `T001`.
  - Parallel batch A: `T002`, `T003`, `T004`, `T005`, `T006`
  - Sequential telemetry core: `T007` (depends on `T005`) → `T008` (depends on `T002`, `T005`, `T007`)
  - Parallel batch B (after `T006`, `T007`, `T008`): `T009`, `T010`, `T012`, `T013`, `T014`
  - Module wiring: `T011` (after `T007`–`T010`) → `T015` (after `T003`, `T011`) → `T016` (after `T011`, `T014`, `T015`)
- **Phase 3 (US1 - Telemetry Migration)**: Depends on Phase 2 (`T016`). `T017`, `T018`, `T019` run in parallel; `T020` verifies US1.
- **Phase 4 (US2 - Decoupled Controllers & Services)**: Depends on Phase 2 (`T016`). All 6 tasks (`T021`–`T026`) touch disjoint feature modules and can execute in parallel!
- **Phase 5 (US3 - Parity & Smoke Test)**: `T027` runs after `T002`/`T019`; `T028` runs after `T017`–`T027`; `T029` runs after `T028`.
- **Phase 6 (Polish)**: `T030` and `T031` run in parallel; `T032` runs last as the final static verification gate.

### Parallel Opportunities

```bash
# Phase 2 Batch A (5 disjoint files):
T002: apps/speckit-rest/src/common/config.ts + tokens.ts
T003: apps/speckit-rest/src/common/http-response.ts
T004: apps/speckit-rest/src/common/api-exception.filter.ts
T005: apps/speckit-rest/src/modules/telemetry/telemetry.types.ts
T006: apps/speckit-rest/src/modules/telemetry/telemetry.decorator.ts

# Phase 4 (6 disjoint feature modules):
T021: projects.controller.ts
T022: jobs.controller.ts (@Sse)
T023: verify.service.ts + verify.controller.ts
T024: sdd-commands.service.ts + sdd-sessions.service.ts + sdd.controller.ts
T025: bugs.controller.ts + assessments.controller.ts
T026: command-executor.service.ts + commands.module.ts
```

---

## Implementation Strategy

### MVP First (Phases 1–3)
1. Complete Phase 1 baseline check (`T001`) and Phase 2 foundational telemetry + security middleware + `HttpResponse` + `AppModule` wiring (`T002`–`T016`).
2. Complete Phase 3 telemetry controller migration, SDK rename, and concurrency/error-path tests (`T017`–`T020`).

### Full Adapter-Agnostic Delivery (Phases 4–6)
3. Execute Phase 4 parallel decoupling across all remaining controllers, domain services, `@Sse()`, and dynamic CLI routes (`T021`–`T026`).
4. Complete Phase 5 test config rename, full monorepo `pnpm build && pnpm typecheck && pnpm test`, and live smoke verification (`T027`–`T029`).
5. Complete Phase 6 documentation updates (`T030`–`T031`) and final static isolation gate (`T032`).

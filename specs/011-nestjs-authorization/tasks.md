---

description: "Actionable, dependency-ordered task list for policy-based authorization rework with @nestjs/authorization"
---

# Tasks: Policy-Based Authorization Rework (`@nestjs/authorization`)

**Input**: Design documents from `/specs/011-nestjs-authorization/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/authorization-policies.md`, `quickstart.md`

**Tests**: Required by Constitution Principle III (Test-First Verification) and Spec `FR-009` / `SC-002` / `SC-004`. Dedicated policy unit tests and deny-by-default integration tests are written before implementation.

**Organization**: Tasks are organized by user story (`US1`, `US2`, `US3`) for incremental, independently verifiable delivery.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) for story phases only
- Every task includes exact repository-relative file paths

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install the official `@nestjs/authorization` package and prepare subject extraction helper.

- [X] T001 Add `"@nestjs/authorization": "^1.0.0"` to `apps/speckit-rest/package.json` dependencies and run `pnpm install`
- [X] T002 Export `getRequestAuthOrNull(req: object): AuthContext | null` from `apps/speckit-rest/src/common/audit.ts` for `AuthorizationModule`'s `getUser` callback, adhering to `data-model.md` (`AuthContext.name`, `AuthContext.scope`, `AuthContext.projectId`)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core authorization error mapping and policy classes that all controllers and services depend on.

**⚠️ CRITICAL**: No user story route wiring can begin until this phase is complete.

- [X] T003 [P] Write isolated policy unit test suite covering every actor scope (`null`, `read`, `write`, `admin`, same-project `session`, cross-project `session`) and `readonly` mode for `ServerAccessPolicy`, `SessionIsolationPolicy`, and `JobPolicy` in `apps/speckit-rest/test/authorization-policies.test.ts` (TDD — verify failing before T004–T006)
- [X] T004 [P] Implement `ServerAccessPolicy` (`@Policy()`, abilities `read`, `write`, `danger`, `mutate`, `executeRisk`) in `apps/speckit-rest/src/modules/auth/policies/server-access.policy.ts` per `data-model.md` (`AuthContext.scope`, `ServerAccessPolicy`)
- [X] T005 [P] Implement `SessionIsolationPolicy` (`@Policy()`, abilities `nonSession`, `accessProject`, `accessRoute`) in `apps/speckit-rest/src/modules/auth/policies/session-isolation.policy.ts` per `data-model.md` (`AuthContext.scope`, `AuthContext.projectId`, `SessionIsolationPolicy`)
- [X] T006 [P] Implement `JobPolicy` (`@Policy()`, abilities `view`, `cancel`) in `apps/speckit-rest/src/modules/auth/policies/job.policy.ts` per `data-model.md` (`AuthContext.scope`, `AuthContext.projectId`, `JobPolicy`)
- [X] T007 Update `formatErrorResponse()` in `apps/speckit-rest/src/common/errors.ts` to translate both direct `AuthorizationError` and `HttpException.cause instanceof AuthorizationError` into canonical HTTP envelopes per `data-model.md` (`AuthorizationError.reason`, `AuthorizationError.policy`, `AuthorizationError.ability`)
- [X] T008 Rewrite `apps/speckit-rest/src/modules/auth/auth.decorators.ts` exclusively on top of `@nestjs/authorization`'s `@Can()` / `@Can.Anyone()` and NestJS `applyDecorators()` (`AllowRead`, `AllowNonSessionRead`, `AllowWrite`, `AllowWriteWhenReadonly`, `AllowNonSessionWrite`, `AllowProjectRead`, `AllowProjectWrite`) per `contracts/authorization-policies.md` (depends on T004, T005)
- [X] T009 Register `AuthorizationModule.forRoot({ isGlobal: true, globalGuard: true, getUser, policies: [ServerAccessPolicy, SessionIsolationPolicy, JobPolicy] })` in `apps/speckit-rest/src/modules/auth/auth.module.ts`, remove `ScopeGuard` registration, and delete `apps/speckit-rest/src/modules/auth/scope.guard.ts` (depends on T002, T004–T008)

**Checkpoint**: Foundation ready — `test/authorization-policies.test.ts` passes standalone and global deny-by-default `AuthorizationGuard` is active.

---

## Phase 3: User Story 1 - Deny-by-Default Policy-Driven Route Authorization (Priority: P1) 🎯 MVP

**Goal**: Declare explicit `@Can(...)` / `@Can.Anyone()` policies on every static NestJS controller route across `apps/speckit-rest` and remove legacy `AuthService.requireScope()` boilerplate.

**Independent Test**: Run `pnpm --filter speckit-rest test test/authorization-policies.test.ts test/nest-bootstrap.test.ts test/folders.test.ts test/groups.test.ts` and verify public, read, write, readonly, and undecorated (deny-by-default) routes all behave per contract.

### Tests for User Story 1 ⚠️

- [X] T010 [US1] Add deny-by-default test (registering an intentionally undecorated controller route and asserting `403 forbidden` when authenticated) plus `AuthorizationService` resolution test in `apps/speckit-rest/test/nest-bootstrap.test.ts`

### Implementation for User Story 1

- [X] T011 [P] [US1] Apply `@Can.Anyone()` to `apps/speckit-rest/src/modules/meta/health.controller.ts` and `@AllowRead()` / `@AllowNonSessionRead()` to `apps/speckit-rest/src/modules/meta/meta.controller.ts` per `contracts/authorization-policies.md`
- [X] T012 [P] [US1] Apply `@AllowNonSessionWrite()` to `apps/speckit-rest/src/modules/folders/folders.controller.ts` and `@AllowNonSessionRead()` to `apps/speckit-rest/src/modules/mcp/mcp.controller.ts` per `contracts/authorization-policies.md`
- [X] T013 [P] [US1] Apply `@AllowNonSessionRead()` and `@AllowNonSessionWrite()` across all routes in `apps/speckit-rest/src/modules/groups/groups.controller.ts` per `contracts/authorization-policies.md`
- [X] T014 [P] [US1] Apply `@AllowProjectRead()` and `@AllowProjectWrite()` across `apps/speckit-rest/src/modules/verify/verify.controller.ts`, `apps/speckit-rest/src/modules/workspaces/bugs.controller.ts`, `apps/speckit-rest/src/modules/workspaces/assessments.controller.ts`, and `apps/speckit-rest/src/modules/workspaces/project-config.controller.ts` per `contracts/authorization-policies.md`
- [X] T015 [P] [US1] Apply `@AllowProjectRead()` and `@AllowProjectWrite()` across all routes in `apps/speckit-rest/src/modules/sdd/sdd.controller.ts` (keeping `POST features` on `@AllowProjectRead()` for conditional `dry_run`) per `contracts/authorization-policies.md`

**Checkpoint**: All non-session, workspace, verify, meta, and SDD controller routes declare explicit `@Can()` / `@Can.Anyone()` policies.

---

## Phase 4: User Story 2 - Unified Session-Token Project Isolation & Resource-Level Policies (Priority: P1)

**Goal**: Enforce session-token project isolation, route allow-list confinement, and per-resource project/job visibility through `SessionIsolationPolicy` and `JobPolicy`.

**Independent Test**: Run `pnpm --filter speckit-rest test test/session-tokens.test.ts test/session-token-routes.test.ts test/project-settings.test.ts` and confirm 100% pass with zero weakened assertions.

### Implementation for User Story 2

- [X] T016 [P] [US2] Apply `@AllowRead()` / `@AllowNonSessionWrite()` in `apps/speckit-rest/src/modules/projects/projects.controller.ts` and replace manual `auth.scope === "session"` filtering with `AuthorizationService.can(SessionIsolationPolicy, "accessProject" | "nonSession", ...)`
- [X] T017 [P] [US2] Apply `@AllowProjectRead()` / `@AllowNonSessionWrite()` in `apps/speckit-rest/src/modules/projects/project-settings.controller.ts` and `@AllowNonSessionWrite()` in `apps/speckit-rest/src/modules/projects/session-tokens.controller.ts` per `contracts/authorization-policies.md`
- [X] T018 [P] [US2] Apply `@AllowRead()` / `@AllowWriteWhenReadonly()` in `apps/speckit-rest/src/modules/jobs/jobs.controller.ts` and replace manual `isJobVisible` checks with `AuthorizationService.can(JobPolicy, "view", ...)`
- [X] T019 [US2] Update `apps/speckit-rest/src/modules/auth/security-lifecycle.service.ts` to delegate pre-routing session-token route checks to `AuthorizationService.can(SessionIsolationPolicy, "accessRoute", authCtx, req.method, pathname)`

**Checkpoint**: All session-token boundaries, project filtering, job concealment (`404`), and management denials (`403 session_token_route`) run through `@nestjs/authorization` policies.

---

## Phase 5: User Story 3 - Consistent Service-Level Authorization Across Dynamic CLI Routes & Conditional Operations (Priority: P2)

**Goal**: Unify all 93 dynamically mounted `specify` CLI routes and conditional `dry_run` feature creation under `AuthorizationService.authorize()` and remove legacy `AuthService.requireScope()`.

**Independent Test**: Run `pnpm --filter speckit-rest test test/server.test.ts test/daily-ops.test.ts test/advanced.test.ts` and `pnpm --filter speckit-mcp test` and confirm 100% pass.

### Implementation for User Story 3

- [X] T020 [P] [US3] Update `apps/speckit-rest/src/modules/commands/command-executor.service.ts` to inject `AuthorizationService` and enforce `authorize(ServerAccessPolicy, "executeRisk", actor, spec.risk)` and (when `spec.risk !== "read"`) `authorize(ServerAccessPolicy, "mutate", actor)` instead of `auth.requireScope()` / inline `config.readonly` check
- [X] T021 [P] [US3] Update `apps/speckit-rest/src/modules/sdd/sdd-commands.service.ts` and `apps/speckit-rest/src/modules/sdd/sdd-files.service.ts` so `ensureWritable(req)` delegates asynchronously to `AuthorizationService.authorize(ServerAccessPolicy, "write", actor)` + `authorize(ServerAccessPolicy, "mutate", actor)` (covering conditional `!dryRun` in `createFeature`)
- [X] T022 [US3] Remove obsolete `requireScope()` method from `apps/speckit-rest/src/modules/auth/auth.service.ts` and verify zero legacy `ScopeGuard` / `REQUIRE_SCOPE_KEY` / `requireScope` references remain (depends on T020, T021)

**Checkpoint**: Static controllers, 93 dynamic CLI routes, and conditional operations all share one single `@nestjs/authorization` source of truth.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates and full monorepo verification per `quickstart.md`.

- [X] T023 [P] Update `apps/speckit-rest/README.md` to document `@nestjs/authorization` deny-by-default policy architecture (`ServerAccessPolicy`, `SessionIsolationPolicy`, `JobPolicy`)
- [X] T024 Run full `specs/011-nestjs-authorization/quickstart.md` verification (`pnpm --filter speckit-rest build && pnpm typecheck && pnpm --filter speckit-rest test && pnpm --filter speckit-mcp test`), confirm zero startup missing-policy warnings from `@nestjs/authorization`, and verify audit log non-leakage

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately (`T001` → `T002`).
- **Phase 2 (Foundational)**: Depends on Phase 1; blocks all user stories (`T003` written first in TDD, then `T004`–`T006` in parallel, then `T007`–`T009`).
- **Phase 3 (US1 - P1 MVP)**: Depends on Phase 2; `T011`–`T015` touch disjoint controllers and run in parallel.
- **Phase 4 (US2 - P1)**: Depends on Phase 2; `T016`–`T018` run in parallel, followed by `T019`.
- **Phase 5 (US3 - P2)**: Depends on Phase 2; `T020` and `T021` run in parallel, followed by `T022`.
- **Phase 6 (Polish)**: Depends on Phases 3, 4, and 5 completion.

### Parallel Opportunities

- **Phase 2**: `T004`, `T005`, `T006` (all 3 `@Policy()` files) run in parallel.
- **Phase 3 (US1)**: `T011`–`T015` (all controller decorator migrations) run in parallel.
- **Phase 4 (US2)**: `T016`, `T017`, `T018` run in parallel.
- **Phase 5 (US3)**: `T020` and `T021` run in parallel.

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + US1)

1. Install `@nestjs/authorization`, implement the 3 pure boolean `@Policy()` classes, wire `AuthorizationModule.forRoot`, and verify `test/authorization-policies.test.ts` green.
2. Migrate all static controllers to explicit `@Can()` / `@Can.Anyone()` declarations and verify deny-by-default on undecorated routes.

### Complete Delivery (US2 + US3 + Polish)

3. Wire resource-level `SessionIsolationPolicy` and `JobPolicy` into Projects, Jobs, and `SecurityLifecycleService`.
4. Unify dynamic CLI routes (`CommandExecutorService`) and conditional SDD operations (`SddCommandsService`/`SddFilesService`) through `AuthorizationService` and delete `AuthService.requireScope()`.
5. Update docs and run full verification across `speckit-rest` and `speckit-mcp`.

---

description: "Actionable, dependency-ordered tasks for rewriting speckit-rest in NestJS v12 with native ESM modules"
---

# Tasks: Full Rewrite of `speckit-rest` in NestJS v12 with Native ESM

**Input**: Design documents from `/specs/009-rewrite-rest-nestjs/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/http-api-parity.md](./contracts/http-api-parity.md), [contracts/programmatic-and-cli-contract.md](./contracts/programmatic-and-cli-contract.md), [quickstart.md](./quickstart.md)

**Tests**: Required by Constitution Principle III (Test-First Verification). New NestJS module/DI/lifecycle tests are written first in each phase, and all 13 existing `apps/speckit-rest/test/*.ts` suites plus both `apps/speckit-mcp/test/*.ts` suites must pass with zero weakened or deleted assertions.

**Organization**: Tasks are grouped by user story to enable incremental, independently verifiable delivery while migrating `apps/speckit-rest` cleanly in place.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`US1`, `US2`, `US3`, `US4`) — used only in User Story phases
- Every task includes exact repository-relative file paths and explicit `data-model.md` (`Entity.field`) citations for constrained fields

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install verified NestJS v12 native ESM dependencies, configure strict ESM decorator compilation, and scaffold module directories.

- [X] T001 Update dependencies (`@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/platform-fastify@^12.6.3`, `reflect-metadata@^0.2.2`, `rxjs@^7.8.2`, devDependency `@nestjs/testing@^12.6.3`) and `engines.node` (`>=20.19.0`) in `apps/speckit-rest/package.json` and run `pnpm install`
- [X] T002 Enable `experimentalDecorators: true` and `emitDecoratorMetadata: true` while preserving strict `NodeNext` ESM settings in `apps/speckit-rest/tsconfig.json`
- [X] T003 [P] Create NestJS directory structure under `apps/speckit-rest/src/common/` and `apps/speckit-rest/src/modules/` (`auth`, `meta`, `projects`, `groups`, `jobs`, `commands`, `sdd`, `workspaces`, `verify`, `folders`, `mcp`) per `specs/009-rewrite-rest-nestjs/plan.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared NestJS DI tokens, configuration, error envelope filter, subprocess runner, mutex, audit lifecycle, rate limiter, and job store required by all user stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete. Every injected constructor parameter MUST use explicit `@Inject(TokenOrClass)` per `research.md` §3 so `tsc`, `tsx`, and Vitest 5 resolve DI identically.

- [X] T004 [P] Define NestJS DI injection tokens (`APP_CONFIG`, `AUTH_OPTIONS`, `SPECIFY_VERSION`, `FOLDER_PICKER`, `SBX_CLI`, `PROJECTS_OVERRIDE`, `RUNTIME_PORT`) in `apps/speckit-rest/src/common/tokens.ts`
- [X] T005 [P] Create shared domain types (`CommandSpec`, `ParamSpec`, `Envelope`, `Risk`, `Scope`) in `apps/speckit-rest/src/common/types.ts`, honoring `data-model.md` constraints for `CommandSpec.id`, `CommandSpec.method`, `CommandSpec.scope`, `CommandSpec.route`, `CommandSpec.cli`, `CommandSpec.risk`, `CommandSpec.json`, `CommandSpec.long`, `CommandSpec.confirm`, `CommandSpec.confirmUnless`, `CommandSpec.confirmWhen`, `CommandSpec.params`, `Envelope.ok`, `Envelope.command`, `Envelope.argv`, `Envelope.exitCode`, `Envelope.format`, `Envelope.durationMs`, `Envelope.data`, `Envelope.text`, `Envelope.stderr`, and `Envelope.error`
- [X] T006 [P] Implement `loadConfig`, `Config`, and `LOOPBACK_HOSTS` in `apps/speckit-rest/src/common/config.ts`, honoring all `data-model.md` constraints for `Config.host`, `Config.port`, `Config.token`, `Config.tokenFile`, `Config.tokensFile`, `Config.stateDir`, `Config.groupsDir`, `Config.auditLog`, `Config.rateLimit`, `Config.roots`, `Config.readonly`, `Config.allowTrust`, `Config.specifyBin`, `Config.minSpecifyVersion`, `Config.skipVersionCheck`, `Config.timeoutMs`, `Config.jobTimeoutMs`, `Config.maxOutputBytes`, `Config.allowedOrigins`, and `Config.maxJobs`
- [X] T007 [P] Implement `ApiError`, factory helpers (`badRequest`, `forbidden`, `notFound`), and pure `formatErrorResponse()` matching `data-model.md` §8 Error Envelope (`ok`, `error.code`, `error.message`, `error.details`) in `apps/speckit-rest/src/common/errors.ts`
- [X] T008 [P] Implement global NestJS `ApiExceptionFilter` (`@Catch()`) delegating to `formatErrorResponse()` in `apps/speckit-rest/src/common/api-exception.filter.ts`
- [X] T009 [P] Implement `@Injectable() KeyedMutex` in `apps/speckit-rest/src/common/mutex.ts` and `RateLimiter` in `apps/speckit-rest/src/common/ratelimit.ts`
- [X] T010 [P] Implement CLI output parsers (`parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`) in `apps/speckit-rest/src/common/parsers.ts`
- [X] T011 [P] Implement `@Injectable() ProcessRunnerService` plus `childEnv`, `runProcess`, `statusFor`, and `toEnvelope` (`shell: false`, scrubbed studio env vars, bounded output, process-group cleanup) in `apps/speckit-rest/src/common/runner.ts`, honoring `data-model.md` constraints for `Envelope.ok`, `Envelope.command`, `Envelope.argv`, `Envelope.exitCode`, `Envelope.format`, `Envelope.durationMs`, `Envelope.data`, `Envelope.text`, `Envelope.stderr`, and `Envelope.error`
- [X] T012 [P] Implement `@Injectable() AuditService`, `AuditLifecycleService` (`OnModuleInit` registering Fastify `onRequest` timer and `onResponse` mode-`0600` JSONL writer), `setAuditMeta`, and `getAuditMeta` in `apps/speckit-rest/src/common/audit.ts`, honoring `data-model.md` constraints for `AuditEntry.ts`, `AuditEntry.tokenName`, `AuditEntry.scope`, `AuditEntry.method`, `AuditEntry.url`, `AuditEntry.status`, `AuditEntry.durationMs`, `AuditEntry.project`, `AuditEntry.group`, `AuditEntry.action`, `AuditEntry.command`, `AuditEntry.sandboxed`, `AuditEntry.sandboxMode`, and `AuditEntry.sandboxPolicy`
- [X] T013 [P] Implement `@Injectable() JobStore` (with atomic `0600` persistence, startup `"interrupted"` recovery, and `OnApplicationShutdown` calling `cancelAll()`) in `apps/speckit-rest/src/modules/jobs/job-store.service.ts`, honoring `data-model.md` constraints for `JobView.id`, `JobView.command`, `JobView.project`, `JobView.status`, `JobView.createdAt`, `JobView.startedAt`, `JobView.finishedAt`, `JobView.exitCode`, `JobView.result`, `JobView.log`, `JobView.sandboxed`, `JobView.sandboxName`, and `Config.maxJobs`
- [X] T014 Implement `@Global() CoreModule` wiring `KeyedMutex`, `ProcessRunnerService`, `AuditService`, `AuditLifecycleService`, `RateLimiter`, and global `APP_FILTER` (`ApiExceptionFilter`) in `apps/speckit-rest/src/common/core.module.ts`

**Checkpoint**: Foundation ready — user story implementation can now proceed cleanly in priority order.

---

## Phase 3: User Story 1 - Drop-In Service Runtime, CLI Parity & Security Boundaries (Priority: P1) 🎯 MVP

**Goal**: Deliver a bootable NestJS v12 native ESM `speckit-rest` service with full CLI flag/env parity, localhost security perimeter (`Host`, `Origin`, constant-time bearer/scoped/session auth, rate limiting, audit logging), health/metadata/OpenAPI/offline Scalar `/docs`, `buildApp()` facade, and graceful shutdown.

**Independent Test**: Boot via `buildApp()` and CLI with fake `specify`; verify loopback bind rejection, `0600` token creation, `Host`/`Origin`/token/`404` ordering, rate limiting, JSONL audit logging, `/healthz`, `/v1/server`, `/v1/commands`, `/v1/openapi.json`, offline `/docs`, and `SIGINT`/`SIGTERM` cleanup.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they fail before US1 implementation is complete.**

- [X] T015 [P] [US1] Write failing NestJS DI, `AppModule.forRoot`, `buildApp()` facade, localhost perimeter ordering (`Host`/`Origin`/`401` before `404`), offline `/docs`, and `OnApplicationShutdown` lifecycle tests in `apps/speckit-rest/test/nest-bootstrap.test.ts`

### Implementation for User Story 1

- [X] T016 [P] [US1] Implement `resolveToken`, `loadScopedTokens`, `tokenMatches`, `allowedHostHeaders`, and `isSessionTokenRouteAllowed` in `apps/speckit-rest/src/modules/auth/auth.helpers.ts`, honoring `data-model.md` constraints for `ScopedToken.name`, `ScopedToken.token`, `ScopedToken.scope`, `AuthContext.name`, `AuthContext.scope`, `AuthContext.projectId`, `Config.tokenFile`, and `Config.tokensFile`
- [X] T017 [P] [US1] Implement `@Injectable() SessionTokenStore` (SHA-256 hashing, constant-time `verify`, clock injection, 24h TTL pruning, 100 live-token cap) in `apps/speckit-rest/src/modules/auth/session-tokens.store.ts`, honoring `data-model.md` constraints for `SessionTokenRecord.id`, `SessionTokenRecord.tokenHash`, `SessionTokenRecord.projectId`, `SessionTokenRecord.label`, `SessionTokenRecord.scope`, `SessionTokenRecord.createdAt`, and `SessionTokenRecord.expiresAt`
- [X] T018 [P] [US1] Implement declarative metadata decorators (`@RequireScope`, `@BlockReadonly`, `@DisallowSessionToken`) in `apps/speckit-rest/src/modules/auth/auth.decorators.ts`
- [X] T019 [US1] Implement `@Injectable() AuthService` (request `AuthContext` WeakMap, bearer token verification across primary/scoped/session stores, and `requireScope`) in `apps/speckit-rest/src/modules/auth/auth.service.ts`, honoring `data-model.md` constraints for `AuthContext.name`, `AuthContext.scope`, and `AuthContext.projectId`
- [X] T020 [US1] Implement `@Injectable() ScopeGuard` (`APP_GUARD` reading decorator metadata via `Reflector` and enforcing scope, readonly mode, and session-token restrictions) in `apps/speckit-rest/src/modules/auth/scope.guard.ts`
- [X] T021 [US1] Implement `SecurityLifecycleService` (`OnModuleInit` registering Fastify `onRequest` perimeter guard, `onListen` bound-port update, and unified `setErrorHandler`/`setNotFoundHandler` per `contracts/http-api-parity.md` §1) in `apps/speckit-rest/src/modules/auth/security-lifecycle.service.ts`
- [X] T022 [US1] Implement `@Global() AuthModule` exporting `AuthService` and `SessionTokenStore` and registering `APP_GUARD` (`ScopeGuard`) and `SecurityLifecycleService` (acyclic — zero dependency on `ProjectsModule`) in `apps/speckit-rest/src/modules/auth/auth.module.ts`
- [X] T023 [P] [US1] Extract static OpenAPI path definitions into `apps/speckit-rest/src/modules/meta/openapi-paths.ts` and implement `buildOpenApi()` in `apps/speckit-rest/src/modules/meta/openapi.ts` (temporarily importing `COMMANDS` from legacy `../../registry.js` until `T047` switches it to `../commands/cli-registry.js`)
- [X] T024 [P] [US1] Implement `DocsService` (`OnModuleInit` registering offline `@scalar/fastify-api-reference` at `/docs` with zero CDN calls) in `apps/speckit-rest/src/modules/meta/docs.service.ts`
- [X] T025 [P] [US1] Implement `HealthController` (`GET /healthz`) in `apps/speckit-rest/src/modules/meta/health.controller.ts` and `MetaController` (`GET /v1/server`, `GET /v1/commands`, `GET /v1/openapi.json`) in `apps/speckit-rest/src/modules/meta/meta.controller.ts` (temporarily importing `COMMANDS` from legacy `../../registry.js` until `T047`)
- [X] T026 [US1] Implement `MetaModule` in `apps/speckit-rest/src/modules/meta/meta.module.ts`
- [X] T027 [US1] Implement `AppModule.forRoot(deps)` composing `CoreModule`, `AuthModule`, `MetaModule`, and `JobStore` provider in `apps/speckit-rest/src/app.module.ts`
- [X] T028 [US1] Implement `buildApp(deps)` and `App` facade (`NestFactory.create<NestFastifyApplication>` with `FastifyAdapter` bodyLimit 2 MiB, `exposeHeadRoutes: false`, `ignoreTrailingSlash: true`, lazy `ready()`, and `nestApp.close()` lifecycle) in `apps/speckit-rest/src/bootstrap.ts` per `contracts/programmatic-and-cli-contract.md` §2
- [X] T029 [US1] Rewrite `apps/speckit-rest/src/cli.ts` (importing `"reflect-metadata"` first and bootstrapping via `./bootstrap.js`, temporarily importing `sweepOrphanJobSandboxes` from legacy `./sandbox/sandbox-executor.js` until `T060`) preserving all 17 CLI flags, env vars, `checkSpecifyVersion`, PID file, startup orphan sweep, startup banner, and `SIGINT`/`SIGTERM` shutdown per `contracts/programmatic-and-cli-contract.md` §3
- [X] T030 [US1] Update `apps/speckit-rest/src/index.ts` (importing `"reflect-metadata"` first, bridging `COMMANDS`/`SDD_COMMANDS`/`detectVerifyTargets` from legacy files until `T047`/`T060`) to export the complete public ESM API per `contracts/programmatic-and-cli-contract.md` §1 and verify `nest-bootstrap.test.ts` US1 tests pass

**Checkpoint**: MVP NestJS v12 native ESM server boots, enforces all security/audit/error boundaries, serves health/meta/OpenAPI/offline `/docs`, and passes US1 tests independently.

---

## Phase 4: User Story 2 - Full Spec Kit CLI, Project & Group Management Parity (Priority: P1)

**Goal**: Achieve 100% behavioral parity for projects, per-project settings, session token routes, Project Groups (with symlinks, health, repair, deletion preview, optional `.specify` init), host folder browsing/picker, and all 93 declaratively registered `specify` CLI routes with drift protection.

**Independent Test**: Run `test/drift.test.ts`, `test/validate.test.ts`, `test/project-settings.test.ts`, `test/session-tokens.test.ts`, `test/session-token-routes.test.ts`, `test/groups.test.ts`, `test/folders.test.ts`, and `test/server.test.ts` (CLI/project/auth assertions) against the NestJS v12 service.

### Tests for User Story 2 ⚠️

- [X] T031 [P] [US2] Add failing NestJS module wiring and DI integration tests for `ProjectsModule`, `GroupsModule`, `FoldersModule`, `CommandsModule` (93 CLI routes mounted), and `SessionTokensController` in `apps/speckit-rest/test/nest-bootstrap.test.ts`

### Implementation for User Story 2

- [X] T032 [P] [US2] Implement `@Injectable() ProjectRegistry` (root scanning, validation, registration, unregistration, atomic `0600` `projects.json`, virtual group lookup + attached `GroupRegistry` accessor for acyclic `?includeGroups=true`, per-project settings storage) in `apps/speckit-rest/src/modules/projects/project-registry.service.ts`, honoring `data-model.md` constraints for `ProjectEntry.id`, `ProjectEntry.path`, `ProjectEntry.source`, and `ProjectEntry.settings`
- [X] T033 [P] [US2] Implement `resolveProjectSettings`, `validateProjectSettingsPatch`, and defaults in `apps/speckit-rest/src/modules/projects/project-settings.helpers.ts`, honoring `data-model.md` constraints for `ProjectSandboxSettings.isDefaultEnabled`, `ProjectSandboxSettings.defaultMode`, `ProjectSandboxSettings.denyNetwork`, and `ProjectSandboxSettings.isJobsSandboxed`
- [X] T034 [US2] Implement `ProjectsController` (`GET /v1/projects`, `POST /v1/projects/register`, `POST /v1/projects/validate`, `DELETE /v1/projects/:projectId/registration`) in `apps/speckit-rest/src/modules/projects/projects.controller.ts` and `ProjectSettingsController` (`GET/PATCH /v1/projects/:projectId/settings`, including `422 sandbox_unsupported_for_group`) in `apps/speckit-rest/src/modules/projects/project-settings.controller.ts`
- [X] T035 [US2] Implement `SessionTokensController` (`POST /v1/session-tokens`, `DELETE /v1/session-tokens/:id`, injecting `@Global()` `SessionTokenStore` and local `ProjectRegistry` with zero circular imports) in `apps/speckit-rest/src/modules/projects/session-tokens.controller.ts`, honoring `data-model.md` constraints for `SessionTokenRecord.id`, `SessionTokenRecord.projectId`, `SessionTokenRecord.label`, and `SessionTokenRecord.expiresAt`
- [X] T036 [US2] Implement `ProjectsModule` (registering `ProjectsController`, `ProjectSettingsController`, and `SessionTokensController`, exporting `ProjectRegistry`) in `apps/speckit-rest/src/modules/projects/projects.module.ts`
- [X] T037 [P] [US2] Extract group filesystem, alias validation, cycle detection, and atomic `0600`/`0700` persistence helpers into `apps/speckit-rest/src/modules/groups/group-fs.ts`, honoring `data-model.md` constraints for `GroupMemberRecord.alias` and `GroupMemberRecord.targetPath`
- [X] T038 [P] [US2] Implement `@Injectable() GroupMembersService` (member symlink creation, alias rename, repair, non-destructive unlink, and live health checks) in `apps/speckit-rest/src/modules/groups/group-members.service.ts`, honoring `data-model.md` constraints for `GroupMemberRecord.alias`, `GroupMemberRecord.targetPath`, and `GroupMemberRecord.health`
- [X] T039 [P] [US2] Implement `@Injectable() GroupsInitService` (optional group-level `.specify` initialization via `specify init` with `shell: false`) in `apps/speckit-rest/src/modules/groups/groups-init.service.ts`, honoring `data-model.md` constraints for `ProjectGroupRecord.hasSpecify`
- [X] T040 [US2] Implement `@Injectable() GroupRegistry` (group CRUD, deletion preview, confirmation-gated delete, attaching itself to `ProjectRegistry` via one-way `ProjectsModule` import in constructor/`OnModuleInit`) in `apps/speckit-rest/src/modules/groups/group-registry.service.ts`, honoring `data-model.md` constraints for `ProjectGroupRecord.id`, `ProjectGroupRecord.name`, `ProjectGroupRecord.description`, `ProjectGroupRecord.rootPath`, `ProjectGroupRecord.hasSpecify`, `ProjectGroupRecord.members`, `ProjectGroupRecord.createdAt`, and `ProjectGroupRecord.updatedAt`
- [X] T041 [US2] Implement `GroupsController` (all 11 `/v1/groups*` endpoints per `contracts/http-api-parity.md` §2) in `apps/speckit-rest/src/modules/groups/groups.controller.ts` and `GroupsModule` in `apps/speckit-rest/src/modules/groups/groups.module.ts`
- [X] T042 [P] [US2] Implement `@Injectable() FoldersService` (`listFolders`, `createNativeFolderPicker`, single-instance concurrency lock), `FoldersController` (`GET /v1/folders`, `POST /v1/folders/pick`), and `FoldersModule` in `apps/speckit-rest/src/modules/folders/folders.service.ts`, `apps/speckit-rest/src/modules/folders/folders.controller.ts`, and `apps/speckit-rest/src/modules/folders/folders.module.ts`
- [X] T043 [P] [US2] Migrate all 93 declarative `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, and `findCommand` to `apps/speckit-rest/src/modules/commands/cli-registry.ts`, honoring `data-model.md` constraints for `CommandSpec.id`, `CommandSpec.method`, `CommandSpec.scope`, `CommandSpec.route`, `CommandSpec.cli`, `CommandSpec.risk`, `CommandSpec.json`, `CommandSpec.long`, `CommandSpec.confirm`, `CommandSpec.confirmUnless`, `CommandSpec.confirmWhen`, and `CommandSpec.params`
- [X] T044 [P] [US2] Implement argument validation, coercion, trust-flag gating, and path confinement (`buildArgs`, `toBool`, `BuildContext`) in `apps/speckit-rest/src/modules/commands/arg-builder.ts`, honoring `data-model.md` constraints for `CommandSpec.params` and `Config.allowTrust`
- [X] T045 [US2] Implement `@Injectable() CommandExecutorService` (scope check, readonly check, `confirm: true` 428 gate, per-project mutex, sync/async `202` execution) in `apps/speckit-rest/src/modules/commands/command-executor.service.ts`, honoring `data-model.md` constraints for `CommandSpec.risk`, `CommandSpec.confirm`, `CommandSpec.confirmUnless`, `CommandSpec.confirmWhen`, `CommandSpec.long`, `Envelope.ok`, `Envelope.command`, `Envelope.argv`, `Envelope.exitCode`, `Envelope.format`, `Envelope.durationMs`, `Envelope.data`, `Envelope.text`, `Envelope.stderr`, and `Envelope.error`
- [X] T046 [US2] Implement `CommandsModule` (`OnModuleInit` registering all 93 CLI routes onto the Fastify instance via `HttpAdapterHost`) in `apps/speckit-rest/src/modules/commands/commands.module.ts`
- [X] T047 [US2] Wire `ProjectsModule`, `GroupsModule`, `FoldersModule`, and `CommandsModule` into `apps/speckit-rest/src/app.module.ts`, update `src/modules/meta/meta.controller.ts` & `src/modules/meta/openapi.ts` & `src/index.ts` to reference `cli-registry.ts`, update import paths only (zero assertion edits) in `apps/speckit-rest/test/drift.test.ts`, `apps/speckit-rest/test/validate.test.ts`, `apps/speckit-rest/test/project-settings.test.ts`, `apps/speckit-rest/test/session-tokens.test.ts`, `apps/speckit-rest/test/session-token-routes.test.ts`, `apps/speckit-rest/test/groups.test.ts`, and `apps/speckit-rest/test/folders.test.ts`, and verify all US2 tests pass

**Checkpoint**: User Stories 1 and 2 are fully implemented and independently verified, including all 93 CLI routes, drift checks, projects, settings, groups, folders, and session tokens.

---

## Phase 5: User Story 3 - Daily SDD Workflows, Workspaces, Verification & Streaming Jobs (Priority: P1)

**Goal**: Achieve 100% parity for background job management and real-time SSE log streaming, all daily SDD routes and multi-turn sessions, bug/assessment/config workspaces, and host/Docker-Sandbox verification targets.

**Independent Test**: Run `test/daily-ops.test.ts`, `test/audit.test.ts`, `test/sandbox-executor.test.ts`, `test/sandbox-jobs.test.ts`, `test/server.test.ts`, and `test/advanced.test.ts` (including SSE streaming, interruption recovery, and fail-closed sandbox checks) against the NestJS v12 service.

### Tests for User Story 3 ⚠️

- [X] T048 [P] [US3] Add failing NestJS module wiring, SSE cleanup, `JobStore.onApplicationShutdown` cancellation, and backward-compatible state-directory load tests (pre-existing `token`, `projects.json`, `groups.json`, `jobs.json` with unfinished job marked `"interrupted"`, and `sdd-sessions.json` per `SC-004`) for `JobsModule`, `SddModule`, `WorkspacesModule`, and `VerifyModule` in `apps/speckit-rest/test/nest-bootstrap.test.ts`

### Implementation for User Story 3

- [X] T049 [US3] Implement `JobsController` (`GET /v1/jobs`, `GET /v1/jobs/:id`, `DELETE /v1/jobs/:id`, and `GET /v1/jobs/:id/events` raw SSE stream with `status`/`log` replay/`done`/`: ping` and disconnect cleanup per `contracts/http-api-parity.md` §3) in `apps/speckit-rest/src/modules/jobs/jobs.controller.ts` and `JobsModule` in `apps/speckit-rest/src/modules/jobs/jobs.module.ts`
- [X] T050 [P] [US3] Extract `SDD_COMMANDS`, `parseTasksMarkdown`, and `buildTransientWorkflowYaml` into `apps/speckit-rest/src/modules/sdd/sdd-parsers.ts`
- [X] T051 [P] [US3] Implement `@Injectable() SddFilesService` (status dashboard, constitution read/write, features list/get/create, active-feature switch, confined nested feature files, template resolution, setup-plan/setup-tasks/prerequisites helper scripts) in `apps/speckit-rest/src/modules/sdd/sdd-files.service.ts`
- [X] T052 [P] [US3] Implement `@Injectable() SddCommandsService` (SDD phase/extension slash-command dispatch and ad-hoc prompt execution) in `apps/speckit-rest/src/modules/sdd/sdd-commands.service.ts`
- [X] T053 [P] [US3] Implement `@Injectable() SddSessionsService` (atomic `0600` persisted multi-turn SDD sessions: list, get, create, reply, delete) in `apps/speckit-rest/src/modules/sdd/sdd-sessions.service.ts`, honoring `data-model.md` constraints for `SddSession.id`, `SddSession.projectId`, `SddSession.command`, `SddSession.feature`, `SddSession.integration`, `SddSession.model`, `SddSession.createdAt`, `SddSession.updatedAt`, and `SddSession.turns`
- [X] T054 [US3] Implement `SddController` (all `/v1/projects/:projectId/sdd/*` endpoints including Fastify `find-my-way` wildcard `@Get(':feature/files/*')` and `@Put(':feature/files/*')` with `@Param('*')`) in `apps/speckit-rest/src/modules/sdd/sdd.controller.ts` and `SddModule` (exporting `SddCommandsService`) in `apps/speckit-rest/src/modules/sdd/sdd.module.ts`
- [X] T055 [P] [US3] Implement `@Injectable() WorkspacesService` (confined bug workspace, idea assessment workspace, project config, hooks, and extension YAML config operations) in `apps/speckit-rest/src/modules/workspaces/workspaces.service.ts`
- [X] T056 [P] [US3] Implement `BugsController` in `apps/speckit-rest/src/modules/workspaces/bugs.controller.ts`, `AssessmentsController` in `apps/speckit-rest/src/modules/workspaces/assessments.controller.ts`, and `ProjectConfigController` in `apps/speckit-rest/src/modules/workspaces/project-config.controller.ts`
- [X] T057 [US3] Implement `WorkspacesModule` (importing `SddModule` for stage command dispatch) in `apps/speckit-rest/src/modules/workspaces/workspaces.module.ts`
- [X] T058 [P] [US3] Migrate sandbox execution helpers (`jobSandboxName`, `preflightJobSandbox`, `runInSandbox`, `sweepOrphanJobSandboxes`) to `apps/speckit-rest/src/modules/verify/sandbox-executor.ts`, honoring `data-model.md` constraints for `JobView.sandboxed`, `JobView.sandboxName`, `ProjectSandboxSettings.isJobsSandboxed`, `ProjectSandboxSettings.defaultMode`, and `ProjectSandboxSettings.denyNetwork`
- [X] T059 [US3] Implement `@Injectable() VerifyService` (`detectVerifyTargets` + host and fail-closed Docker Sandbox execution, rejecting sandboxed execution on Project Groups) in `apps/speckit-rest/src/modules/verify/verify.service.ts`, `VerifyController` in `apps/speckit-rest/src/modules/verify/verify.controller.ts`, and `VerifyModule` in `apps/speckit-rest/src/modules/verify/verify.module.ts`
- [X] T060 [US3] Register `JobsModule`, `SddModule`, `WorkspacesModule`, and `VerifyModule` in `apps/speckit-rest/src/app.module.ts`, update `src/cli.ts` and `src/index.ts` imports (`sandbox-executor.ts`, `sdd-parsers.ts`, `verify.service.ts`), update import paths only (zero assertion edits) in `apps/speckit-rest/test/daily-ops.test.ts`, `apps/speckit-rest/test/audit.test.ts`, `apps/speckit-rest/test/sandbox-executor.test.ts`, `apps/speckit-rest/test/sandbox-jobs.test.ts`, `apps/speckit-rest/test/server.test.ts`, and `apps/speckit-rest/test/advanced.test.ts`, and run `pnpm --filter speckit-rest test`

**Checkpoint**: User Stories 1, 2, and 3 are fully operational and verified across all REST/SDD/workspace/verify/job/SSE suites.

---

## Phase 6: User Story 4 - Monorepo Compatibility, MCP Stdio Bridge & Modular Architecture (Priority: P2)

**Goal**: Complete the MCP stdio JSON-RPC bridge module, remove superseded legacy flat source files, and verify 100% monorepo compatibility (`speckit-mcp`, `speckit-web`, `speckit-acp`, `@speckit-studio/client`), strict ESM output, and cohesive module boundaries.

**Independent Test**: Run `pnpm --filter speckit-mcp test`, `pnpm typecheck`, `pnpm build`, `pnpm test`, and inspect `apps/speckit-rest/dist/` ESM output and `apps/speckit-rest/src/modules/` file sizes.

### Tests for User Story 4 ⚠️

- [X] T061 [P] [US4] Add failing NestJS tests for `McpModule`, `McpBridgeService` JSON-RPC validation/timeouts/disconnects, and `OnApplicationShutdown` child-process termination in `apps/speckit-rest/test/nest-bootstrap.test.ts`

### Implementation for User Story 4

- [X] T062 [US4] Implement `@Injectable() McpBridgeService` (lazy `specify mcp` subprocess with `shell: false`, scrubbed env, JSON-RPC 2.0 correlation, timeout `504`, disconnect `502`, `OnApplicationShutdown` cleanup) in `apps/speckit-rest/src/modules/mcp/mcp-bridge.service.ts`, `McpController` (`POST /v1/mcp`) in `apps/speckit-rest/src/modules/mcp/mcp.controller.ts`, and `McpModule` in `apps/speckit-rest/src/modules/mcp/mcp.module.ts`
- [X] T063 [US4] Register `McpModule` in `apps/speckit-rest/src/app.module.ts`
- [X] T064 [US4] Delete superseded pre-rewrite flat files from `apps/speckit-rest/src/` (`server.ts`, `auth.ts`, `audit.ts`, `config.ts`, `docs.ts`, `errors.ts`, `folders.ts`, `groups.ts`, `groups-init.ts`, `groups-routes.ts`, `jobs.ts`, `mcp.ts`, `mutex.ts`, `openapi.ts`, `parsers.ts`, `project-settings.ts`, `projects.ts`, `ratelimit.ts`, `registry.ts`, `runner.ts`, `sdd.ts`, `session-tokens.ts`, `types.ts`, `validate.ts`, `verify.ts`, `workspaces.ts`, and `sandbox/sandbox-executor.ts`)
- [X] T065 [US4] Verify `apps/speckit-mcp` integration tests pass unmodified (`pnpm --filter speckit-mcp test`) and run full workspace checks (`pnpm typecheck && pnpm build && pnpm test`)
- [X] T066 [US4] Audit compiled `apps/speckit-rest/dist/` for pure ESM output (zero CommonJS artifacts) and verify file-size modularity across `apps/speckit-rest/src/modules/` against `SC-006` (~300 lines/file target, excluding justified declarative tables in `plan.md` § Complexity Tracking)

**Checkpoint**: All 4 user stories are complete, all legacy files are removed, and the entire monorepo builds, typechecks, and passes all tests cleanly.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates, live runtime/security/`pm2` smoke validation, and final quality gate verification.

- [X] T067 [P] Update `apps/speckit-rest/README.md` to reflect the NestJS v12 native ESM module architecture, updated `src/modules/` layout table, and Node.js `>= 20.19` prerequisite, and audit/update any stale raw-Fastify or `src/openapi.ts` path references in `docs/README.md`, `docs/configuration.md`, and `docs/security.md`
- [X] T068 Execute live CLI, `tsx` dev runner, security boundary (`401`/`403`), offline `/docs`, `SIGTERM` graceful-shutdown, and `ecosystem.config.cjs` / `pm2` supervision validation scenarios from `specs/009-rewrite-rest-nestjs/quickstart.md`
- [X] T069 Run final clean full-workspace verification (`pnpm typecheck && pnpm build && pnpm test`) and inspect `git status` / `git diff` to verify zero stray files and zero weakened test assertions

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately (`T001` → `T002`; `T003` in parallel).
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T004`–`T013` run in parallel → `T014` wires `CoreModule`). **BLOCKS all user stories.**
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2 (`T015` test first → `T016`–`T030`). Establishes `AuthModule`, `MetaModule`, `AppModule`, `bootstrap.ts`, `cli.ts`, and `index.ts`.
- **Phase 4 (US2 — P1)**: Depends on Phase 3 (`ProjectsModule`, `GroupsModule`, `FoldersModule`, `CommandsModule` can be developed in parallel after `T031`, then integrated in `T047`).
- **Phase 5 (US3 — P1)**: Depends on Phase 4 (`JobsController`, `SddModule`, `WorkspacesModule`, `VerifyModule` rely on `ProjectRegistry` and `JobStore`; `SddModule` exports `SddCommandsService` for `WorkspacesModule`).
- **Phase 6 (US4 — P2)**: Depends on Phase 5 (`McpModule` lands, then legacy flat files are removed in `T064`, followed by full monorepo validation).
- **Phase 7 (Polish)**: Depends on Phase 6.

### Within Each User Story

1. Write failing NestJS module/lifecycle tests first (`nest-bootstrap.test.ts`).
2. Implement pure helpers and injectable domain services before controllers.
3. Wire controllers and module definitions into `AppModule`.
4. Update existing test file import paths (never weakening assertions) and verify the story's deterministic test suite passes before moving to the next phase.

### Parallel Opportunities

- **Phase 2**: `T004`, `T005`, `T006`, `T007`, `T008`, `T009`, `T010`, `T011`, `T012`, `T013` all target disjoint files under `src/common/` and `src/modules/jobs/` and can run in parallel.
- **Phase 3 (US1)**: `T016`, `T017`, `T018` (auth primitives) and `T023`, `T024`, `T025` (meta/OpenAPI/docs) can run in parallel.
- **Phase 4 (US2)**: `Projects` (`T032`–`T033`), `Groups` helpers (`T037`–`T039`), `Folders` (`T042`), and `Commands` registry/arg-builder (`T043`–`T044`) can run in parallel.
- **Phase 5 (US3)**: `Sdd` services (`T050`–`T053`), `Workspaces` service/controllers (`T055`–`T056`), and `Verify` sandbox executor (`T058`) can run in parallel.

---

## Parallel Example: User Story 2

```bash
# Run independent domain service/helper tasks for US2 in parallel:
Task T032: "Implement ProjectRegistry in apps/speckit-rest/src/modules/projects/project-registry.service.ts"
Task T033: "Implement project settings helpers in apps/speckit-rest/src/modules/projects/project-settings.helpers.ts"
Task T037: "Extract group filesystem helpers in apps/speckit-rest/src/modules/groups/group-fs.ts"
Task T042: "Implement FoldersModule in apps/speckit-rest/src/modules/folders/*"
Task T043: "Migrate 93 CLI COMMANDS to apps/speckit-rest/src/modules/commands/cli-registry.ts"
Task T044: "Implement arg-builder in apps/speckit-rest/src/modules/commands/arg-builder.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + Phase 3 / US1)

1. Complete Setup (`T001`–`T003`) and Foundational (`T004`–`T014`).
2. Complete User Story 1 (`T015`–`T030`) to prove NestJS v12 native ESM booting, explicit `@Inject()` DI under `tsc`/`tsx`/Vitest 5, localhost security perimeter, unified error filter, audit logging, and offline `/docs`.
3. **STOP and VALIDATE**: Confirm `nest-bootstrap.test.ts` passes before migrating domain modules.

### Incremental Delivery

1. **MVP (US1)**: Core NestJS v12 ESM runtime + security + meta/OpenAPI/docs.
2. **Core API Parity (US2)**: Projects, settings, session tokens, groups, folders, and all 93 CLI commands (`drift.test.ts` green).
3. **Workflow Parity (US3)**: Jobs + SSE, daily SDD + sessions, bug/assessment/config workspaces, verify + Docker Sandbox.
4. **Cutover & Workspace Parity (US4)**: MCP bridge, delete legacy flat files, verify `speckit-mcp` + full monorepo `typecheck`/`build`/`test`.
5. **Polish**: Update README and run live CLI + `pm2` quickstart smoke tests.

---

## Notes

- Every NestJS service/controller/guard/filter constructor MUST annotate injected parameters with explicit `@Inject(...)` so `tsx` (esbuild) and Vitest 5 (Oxc) resolve dependencies without SWC plugins (`research.md` §3).
- Every relative import in `apps/speckit-rest/src/` MUST include explicit `.js` extensions for strict `NodeNext` ESM resolution.
- When migrating existing test imports (`T047`, `T060`), update ONLY module import paths — never delete, skip, or weaken assertions (Constitution Principle III).

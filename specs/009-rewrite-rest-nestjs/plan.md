# Implementation Plan: Full Rewrite of `speckit-rest` in NestJS v12 with Native ESM

**Branch**: `009-rewrite-rest-nestjs` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/009-rewrite-rest-nestjs/spec.md`

## Summary

Rewrite `apps/speckit-rest` completely on **NestJS v12** (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify` `^12.6.3`) using **native ECMAScript Modules** (`"type": "module"`, TypeScript `NodeNext`), replacing the procedural Fastify route-wiring monolith (`server.ts` + large single-file route modules) with 11 cohesive, feature-scoped NestJS modules backed by `@nestjs/platform-fastify` (Fastify 5). Preserve 100% wire-level HTTP/SSE/OpenAPI/offline-docs parity, 100% CLI flag/env/state-file compatibility, 100% localhost security perimeter enforcement, and 100% programmatic export compatibility (`buildApp`, `loadConfig`, etc.) so all sibling workspace packages (`speckit-web`, `speckit-mcp`, `speckit-acp`, `@speckit-studio/client`) and every existing test suite pass without breaking changes.

## Technical Context

**Language/Version**: TypeScript `5.9.3` (strict ESM `NodeNext`), Node.js `>= 20.19` (`>= 22` recommended; verified on `v24.20.0`)

**Primary Dependencies**: `@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/platform-fastify@^12.6.3`, `reflect-metadata@^0.2.2`, `rxjs@^7.8.2`, `fastify@^5.12.8`, `@scalar/fastify-api-reference@^1.85.0`, `@speckit-studio/sandbox-sdk` (workspace); devDependency `@nestjs/testing@^12.6.3`

**Storage**: Existing local filesystem JSON/JSONL persistence under `stateDir` (`token`, `projects.json`, `groups.json`, `jobs.json`, `sdd-sessions.json`, `--audit-log`, and managed `groups/` symlink directories) with atomic temp-file-plus-rename writes (`0600` files, `0700` directories); in-memory `SessionTokenStore`

**Testing**: Vitest `5.1.2` + `@nestjs/testing@^12.6.3` with deterministic offline fixtures (`fake-specify.mjs`, `fake-sbx.mjs`), Fastify in-process `inject()`, and `test/drift.test.ts` CLI drift detection; explicit `@Inject()` constructor decorators guarantee deterministic DI across `tsc`, `tsx` (esbuild), and Vitest 5 (Oxc) without requiring SWC plugins

**Target Platform**: Localhost server on macOS / Linux (Node.js ESM CLI binary `dist/cli.js`, `tsx` dev runner, and `pm2` `ecosystem.config.cjs`)

**Project Type**: Monorepo localhost REST web service + CLI + programmatic library package (`apps/speckit-rest`)

**Performance Goals**: Zero perceptible latency regression over raw Fastify 5 (<5ms routing/guard overhead for local loopback requests), non-blocking startup orphan-sandbox sweep, bounded memory for job logs (1 MiB in-memory / 64 KiB on disk per job, max 200 jobs) and request payloads (2 MiB)

**Constraints**: Loopback-only binding by default, offline-only `/docs` (zero external CDN requests), strict native ESM output (zero CJS emit), zero breaking changes to `/v1/*` contracts or existing state files, every subprocess executed with `shell: false`, explicit timeouts, and scrubbed environment

**Scale/Scope**: Full in-place rewrite of `apps/speckit-rest` (~7,580 existing LOC across 29 files) covering 93 declarative `specify` CLI routes, ~60 custom SDD/group/workspace/verify/project/job/folder/session/MCP/meta routes, 13 existing test suites in `apps/speckit-rest/test/`, and 2 cross-package integration suites in `apps/speckit-mcp/test/`

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-evaluated after Phase 1 design.*

| Principle / Gate | Pre-Design Status | Post-Design Status | Verification Notes |
|---|---|---|---|
| **I. Spec-First & Contract-Driven** | PASS | PASS | `spec.md`, `data-model.md`, `contracts/http-api-parity.md`, and `contracts/programmatic-and-cli-contract.md` completed before coding; 100% additive/parity contract; `{ ok: false, error: { code, message, details? } }` enforced globally via unified `ApiExceptionFilter` + Fastify error/not-found handlers. |
| **II. Localhost Defense-in-Depth (NON-NEGOTIABLE)** | PASS | PASS | Loopback-only bind, `Host`/`Origin` validation, SHA-256 constant-time token verification, session-token deny-by-default route allow-list, and rate limiting run on transport `onRequest` *before* routing (protecting controllers, 93 CLI routes, `/docs`, and 404s equally). Subprocesses remain `shell: false` with scrubbed env and strict path confinement; sandboxed verify fails closed. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS | PASS | All 13 existing `speckit-rest` test suites (including `drift.test.ts`) and 2 `speckit-mcp` integration suites remain intact with zero weakened/deleted assertions; new NestJS module/DI/lifecycle tests added first using `@nestjs/testing`. |
| **IV. Reversible Persistence & Human-Gated Actions** | PASS | PASS | Identical on-disk JSON/JSONL schemas, atomic writes (`0600`/`0700`), confirmation gates (`confirm: true`, `428`), and non-destructive group unlink/delete guarantees preserved. |
| **V. Cohesive, Minimal Architecture** | PASS (with tracked note) | PASS (with tracked note) | All new npm dependencies verified against registry (`@nestjs/*@12.6.3`, `reflect-metadata@0.2.2`, `rxjs@7.8.2`); no `@swc/core`/`unplugin-swc` bloat thanks to explicit `@Inject()`. Code reorganized into 11 cohesive feature modules (~150–300 LOC per file). Fastify 5 baseline preserved via `@nestjs/platform-fastify`; `cli-registry.ts` (~494 lines) and NestJS v12 runtime baseline addition tracked in Complexity Tracking below. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | PASS | Transport `onResponse` audit logger writes `0600` JSONL entries for every request without secrets; `Authorization` redacted from logs; `OnApplicationShutdown` cancels all jobs and kills `specify mcp`; explicit timeouts and output byte caps preserved. |
| **Quality Gates (`typecheck`, `build`, `test`, `drift.test.ts`, docs)** | PASS | PASS | Quickstart validates full `pnpm typecheck`, `pnpm build`, `pnpm test` (including `drift.test.ts` and `speckit-mcp`), live CLI smoke, and `pm2` supervision; `apps/speckit-rest/README.md` updated alongside rewrite. |

## Project Structure

### Documentation (this feature)

```text
specs/009-rewrite-rest-nestjs/
├── plan.md                                  # This file
├── research.md                              # Phase 0 research & verified NestJS v12 ESM decisions
├── data-model.md                            # Phase 1 entities, schemas, state invariants
├── quickstart.md                            # Phase 1 end-to-end validation guide
├── contracts/
│   ├── http-api-parity.md                   # HTTP routes, security perimeter, SSE, audit contract
│   └── programmatic-and-cli-contract.md     # Public ESM exports, buildApp() facade, CLI contract
└── tasks.md                                 # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── package.json                             # type: "module", NestJS v12 + Fastify 5 deps, engines >=20.19
├── tsconfig.json                            # extends tsconfig.base.json + experimentalDecorators/emitDecoratorMetadata
├── tsconfig.build.json                      # src/ -> dist/ native ESM output
├── README.md                                # Updated architecture & module layout docs
├── tools/
│   ├── dump_cli.py                          # Unchanged CLI tree dumper
│   └── cli-tree.json                        # Unchanged CLI snapshot for drift detection
├── src/
│   ├── index.ts                             # Public native ESM package exports (imports reflect-metadata)
│   ├── cli.ts                               # CLI entry point (flags, version check, listen, orphan sweep, signals)
│   ├── bootstrap.ts                         # buildApp(deps): NestFactory + FastifyAdapter + App facade
│   ├── app.module.ts                        # AppModule.forRoot(deps) composing all feature modules
│   ├── common/
│   │   ├── tokens.ts                        # NestJS DI injection tokens (APP_CONFIG, AUTH_OPTIONS, etc.)
│   │   ├── config.ts                        # loadConfig(), Config, LOOPBACK_HOSTS
│   │   ├── errors.ts                        # ApiError, badRequest/forbidden/notFound, formatErrorResponse()
│   │   ├── api-exception.filter.ts          # Global APP_FILTER mapping errors to structured envelope
│   │   ├── types.ts                         # CommandSpec, ParamSpec, Envelope, Risk, Scope
│   │   ├── mutex.ts                         # @Injectable() KeyedMutex
│   │   ├── runner.ts                        # @Injectable() ProcessRunnerService + childEnv/runProcess/toEnvelope
│   │   ├── parsers.ts                       # parseRichTable, parseKeyValueBlocks, parseTextOutput
│   │   ├── audit.ts                         # @Injectable() AuditService, AuditLifecycleService, setAuditMeta/getAuditMeta
│   │   ├── ratelimit.ts                     # RateLimiter
│   │   └── core.module.ts                   # @Global() CoreModule exporting shared infrastructure
│   └── modules/
│       ├── auth/
│       │   ├── auth.module.ts               # @Global() AuthModule (perimeter hook + APP_GUARD ScopeGuard + AuthService + SessionTokenStore)
│       │   ├── auth.helpers.ts              # resolveToken, loadScopedTokens, tokenMatches, allowedHostHeaders, isSessionTokenRouteAllowed
│       │   ├── auth.service.ts              # @Injectable() AuthService (getAuth, requireScope, verifyBearer)
│       │   ├── auth.decorators.ts           # @RequireScope(), @BlockReadonly(), @DisallowSessionToken()
│       │   ├── scope.guard.ts               # @Injectable() ScopeGuard (APP_GUARD)
│       │   ├── security-lifecycle.service.ts # OnModuleInit registers Fastify onRequest perimeter & onListen port tracker
│       │   └── session-tokens.store.ts      # @Injectable() SessionTokenStore
│       ├── meta/
│       │   ├── meta.module.ts               # MetaModule
│       │   ├── health.controller.ts         # GET /healthz
│       │   ├── meta.controller.ts           # GET /v1/server, /v1/commands, /v1/openapi.json
│       │   ├── docs.service.ts              # OnModuleInit registers offline @scalar/fastify-api-reference at /docs
│       │   ├── openapi.ts                   # buildOpenApi() + dynamic CLI command OpenAPI generator
│       │   └── openapi-paths.ts             # Static OpenAPI path definitions (SDD, groups, workspaces, verify, etc.)
│       ├── projects/
│       │   ├── projects.module.ts           # ProjectsModule (no circular deps; also hosts SessionTokensController)
│       │   ├── project-registry.service.ts  # @Injectable() ProjectRegistry (scan roots, register/validate/unregister, settings, attached GroupRegistry accessor)
│       │   ├── project-settings.helpers.ts  # resolveProjectSettings, validateProjectSettingsPatch
│       │   ├── projects.controller.ts       # GET /v1/projects, POST /register, POST /validate, DELETE /:projectId/registration
│       │   ├── project-settings.controller.ts # GET/PATCH /v1/projects/:projectId/settings
│       │   └── session-tokens.controller.ts # POST /v1/session-tokens, DELETE /v1/session-tokens/:id (uses @Global() SessionTokenStore + ProjectRegistry)
│       ├── groups/
│       │   ├── groups.module.ts             # GroupsModule (one-way import of ProjectsModule; attaches GroupRegistry to ProjectRegistry on init)
│       │   ├── groups.controller.ts         # All /v1/groups* routes
│       │   ├── group-registry.service.ts    # @Injectable() GroupRegistry (group CRUD, deletion preview, persistence)
│       │   ├── group-members.service.ts     # Member symlink link/rename/repair/unlink & health checks
│       │   ├── group-fs.ts                  # Alias validation, cycle checks, symlink & atomic persistence helpers
│       │   └── groups-init.service.ts       # Optional group-level .specify initialization workflow
│       ├── jobs/
│       │   ├── jobs.module.ts               # JobsModule
│       │   ├── job-store.service.ts         # @Injectable() JobStore + OnApplicationShutdown (cancelAll)
│       │   └── jobs.controller.ts           # GET /v1/jobs, GET/DELETE /v1/jobs/:id, GET /v1/jobs/:id/events (SSE)
│       ├── commands/
│       │   ├── commands.module.ts           # CommandsModule (OnModuleInit mounts 93 CLI routes via HttpAdapterHost)
│       │   ├── cli-registry.ts              # COMMANDS (93 entries), EXCLUDED_COMMANDS, EXCLUDED_OPTIONS, findCommand
│       │   ├── arg-builder.ts               # buildArgs, toBool, path/option validation
│       │   └── command-executor.service.ts  # @Injectable() CommandExecutorService (scope, confirm, mutex, sync/async exec)
│       ├── sdd/
│       │   ├── sdd.module.ts                # SddModule
│       │   ├── sdd.controller.ts            # All /v1/projects/:projectId/sdd/* routes (incl. wildcard files/*)
│       │   ├── sdd-files.service.ts         # Status, constitution, features, active-feature, confined file read/write, templates, scripts
│       │   ├── sdd-commands.service.ts      # Phase/command dispatch & ad-hoc prompt execution (also injected by WorkspacesModule)
│       │   ├── sdd-sessions.service.ts      # Persisted multi-turn SDD sessions (list, get, create, reply, delete)
│       │   └── sdd-parsers.ts               # SDD_COMMANDS, parseTasksMarkdown, buildTransientWorkflowYaml
│       ├── workspaces/
│       │   ├── workspaces.module.ts         # WorkspacesModule (imports SddModule for command dispatch)
│       │   ├── workspaces.service.ts        # Confined bug/assessment/config filesystem operations
│       │   ├── bugs.controller.ts           # /v1/projects/:projectId/bugs* routes
│       │   ├── assessments.controller.ts    # /v1/projects/:projectId/assessments* routes
│       │   └── project-config.controller.ts # /v1/projects/:projectId/config/* routes
│       ├── verify/
│       │   ├── verify.module.ts             # VerifyModule
│       │   ├── verify.controller.ts         # GET /verify/targets, POST /verify/:target
│       │   ├── verify.service.ts            # detectVerifyTargets + host/sandbox execution orchestration
│       │   └── sandbox-executor.ts          # jobSandboxName, preflightJobSandbox, runInSandbox, sweepOrphanJobSandboxes
│       ├── folders/
│       │   ├── folders.module.ts            # FoldersModule
│       │   ├── folders.controller.ts        # GET /v1/folders, POST /v1/folders/pick
│       │   └── folders.service.ts           # listFolders, createNativeFolderPicker, picker concurrency lock
│       └── mcp/
│           ├── mcp.module.ts                # McpModule
│           ├── mcp.controller.ts            # POST /v1/mcp
│           └── mcp-bridge.service.ts        # @Injectable() McpBridgeService + OnApplicationShutdown (kills specify mcp)
└── test/
    ├── fixtures/                            # Unchanged fake-specify.mjs & fake-sbx.mjs
    ├── nest-bootstrap.test.ts               # NEW: NestJS v12 DI graph, @nestjs/testing module wiring, lifecycle shutdown tests
    └── *.test.ts                            # All 13 existing test suites (only import paths updated where files moved; 0 assertions weakened)
```

**Structure Decision**: In-place feature-modular NestJS v12 rewrite inside `apps/speckit-rest/`, organizing every domain into its own self-contained NestJS module under `src/modules/<feature>/` with shared transport/security/config primitives in `src/common/`. To guarantee a strictly acyclic NestJS module dependency graph without `forwardRef()`, `CoreModule` and `AuthModule` are `@Global()`, `ProjectsModule` hosts `SessionTokensController` (consuming global `SessionTokenStore` + local `ProjectRegistry`), and `GroupsModule` imports `ProjectsModule` one-way (attaching `GroupRegistry` to `ProjectRegistry` during initialization so `ProjectsController` serves `?includeGroups=true` without importing `GroupsModule`). This directly satisfies Constitution Principle V (feature-grouped modules targeting ~300 lines/file) and preserves zero-touch compatibility for `apps/speckit-web`, `apps/speckit-mcp`, `apps/speckit-acp`, `packages/client`, and `ecosystem.config.cjs`.

## Complexity Tracking

| Deviation / Complexity | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Adding **NestJS v12** (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify`, `reflect-metadata`, `rxjs`) alongside Fastify 5 | Explicit stakeholder requirement (`USER_REQUEST`: "fully rewrite speckit-rest in nestjs v12 with esm module"); replaces manual Fastify wiring with standardized NestJS DI modules, guards, exception filters, and lifecycle hooks while retaining the Constitution's Fastify 5 HTTP runtime baseline. | Keeping raw Fastify without NestJS directly rejects the user's request; using Express 5 instead of Fastify 5 would add a second HTTP server stack to the monorepo and break offline Scalar + `inject()` parity. |
| Hybrid transport perimeter (`onRequest` hook) + NestJS `APP_GUARD` (`ScopeGuard`) | NestJS `APP_GUARD` runs only *after* route matching; keeping `Host`/`Origin`/Bearer/Session-allow-list/Rate-Limit in `onRequest` guarantees 403/401/429 precedence on unmatched 404 paths, `/docs/*`, and the 93 dynamic CLI routes, while NestJS controllers cleanly use `@RequireScope()` / `@BlockReadonly()`. | Pure `APP_GUARD` alone would leak `404` responses before `Host`/`Origin`/auth checks on unknown routes and fail existing security regression tests. |
| Dynamic Fastify route mounting in `CommandsModule.onModuleInit` for the 93 `specify` CLI commands | All 93 CLI routes are data-driven from `cli-registry.ts` and validated against `tools/cli-tree.json` by `test/drift.test.ts`. | Hand-coding 93 static controller methods duplicates the registry, creates drift risk, and adds ~1,500 lines of boilerplate. |
| `src/modules/commands/cli-registry.ts` (~494 lines) & `src/modules/meta/openapi-paths.ts` (~500 lines) exceed the ~300-line guideline | Pure declarative data tables (93 CLI command descriptors and static OpenAPI path schemas); keeping each table cohesive makes diffing against `tools/cli-tree.json` and auditing OpenAPI coverage straightforward. | Artificially sharding declarative data tables across arbitrary numbered files degrades grepability and reviewability. |

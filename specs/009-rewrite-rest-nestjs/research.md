# Phase 0 Research: Full Rewrite of `speckit-rest` in NestJS v12 with Native ESM

**Feature**: `009-rewrite-rest-nestjs`  
**Date**: 2026-12-05  
**Spec**: [spec.md](./spec.md)

## 1. NestJS v12 Native ESM Packaging & Runtime Requirements

- **Decision**: Use `@nestjs/core@^12.6.3`, `@nestjs/common@^12.6.3`, `@nestjs/platform-fastify@^12.6.3`, `reflect-metadata@^0.2.2`, `rxjs@^7.8.2` (plus `@nestjs/testing@^12.6.3` in devDependencies) with `"type": "module"` and TypeScript `"module": "NodeNext"` / `"moduleResolution": "NodeNext"`.
- **Rationale**: Verified directly against the npm registry (`npm view`):
  - `@nestjs/core@12.6.3`, `@nestjs/common@12.6.3`, `@nestjs/platform-fastify@12.6.3`, and `@nestjs/testing@12.6.3` all ship natively with `"type": "module"` and explicit ESM `"exports"` maps.
  - NestJS v12.2.0+ resolved early v12 Fastify/ESM issues (`Reply is not a constructor` namespace binding bugs and aggressive `@nestjs/platform-express` preloading).
  - NestJS v12 requires Node.js `>= 20.19` (or `>= 22.12`); the development host runs Node `v24.20.0`, and `@scalar/fastify-api-reference` (`1.87.0`) declares `>= 22`. Updating `apps/speckit-rest`'s `engines.node` to `>=20.19.0` (while documenting `>=22` when paired with latest Scalar/ACP) keeps runtime expectations explicit and accurate.
- **Alternatives considered**:
  - Staying on CommonJS with `require(esm)`: Rejected — directly contradicts the user requirement to use native ESM modules and deviates from the monorepo's `NodeNext` ESM baseline (`tsconfig.base.json`).

## 2. HTTP Adapter Selection (`FastifyAdapter` vs `ExpressAdapter`)

- **Decision**: Use `@nestjs/platform-fastify` (`FastifyAdapter`) backed by Fastify 5 (`fastify@^5.12.8`).
- **Rationale**:
  1. **Constitution alignment**: `.specify/memory/constitution.md` explicitly defines **Fastify 5** as the workspace HTTP runtime baseline.
  2. **Offline Scalar docs parity**: `@scalar/fastify-api-reference` is already installed, verified offline (`type: "module"`), and serves `/docs`, `/docs/`, `/docs/js/scalar.js`, `/docs/openapi.json`, and `/docs/openapi.yaml` locally with zero CDN calls.
  3. **In-process injection & test parity**: `FastifyAdapter` natively supports `inject()` (zero-socket HTTP testing) and matches Fastify's `bodyLimit: 2 * 1024 * 1024`, `exposeHeadRoutes: false`, and `routerOptions: { ignoreTrailingSlash: true }`.
  4. **SSE & raw response streaming**: Fastify's `reply.hijack()` + `reply.raw` preserves exact `GET /v1/jobs/:id/events` Server-Sent Events framing (`event: status`, `event: log`, `event: done`, `: ping` heartbeats) and disconnect cleanup without buffering issues.
  5. **Wildcard route compatibility**: `find-my-way` supports `*` / `@Param('*')` matching existing nested path routes (`/files/*`).
- **Alternatives considered**:
  - `@nestjs/platform-express` (Express 5): Rejected — introduces a second HTTP server stack into the monorepo (conflicting with the Constitution's Fastify 5 baseline), requires replacing `@scalar/fastify-api-reference` and rewriting every `app.inject()` integration test to use `supertest`/live sockets, and adds Express-5-specific `path-to-regexp` v8 wildcard differences.

## 3. ESM Decorator & Dependency Injection Compatibility (`tsc`, `tsx`, Vitest 5)

- **Decision**: Enable `"experimentalDecorators": true` and `"emitDecoratorMetadata": true` in `apps/speckit-rest/tsconfig.json`, import `"reflect-metadata"` once at entry points (`src/index.ts`, `src/cli.ts`, `src/bootstrap.ts`), AND annotate every injected constructor parameter explicitly with `@Inject(TokenOrClass)`.
- **Rationale**:
  - `tsc -p tsconfig.build.json` emits full decorator metadata, **but** `tsx` (esbuild) used by `pnpm dev:rest` and Vitest 5 (Oxc/Vite) used by `pnpm test` (both in `apps/speckit-rest` and `apps/speckit-mcp`) do **not** emit TypeScript `design:paramtypes` metadata by default.
  - When every constructor dependency carries an explicit `@Inject(ClassOrToken)` parameter decorator, NestJS reads `SELF_DECLARED_DEPS_METADATA` directly and never relies on `design:paramtypes`.
  - This guarantees 100% deterministic NestJS DI resolution across `tsc`, `tsx`, and Vitest 5 in both `speckit-rest` and `speckit-mcp` **without** adding heavy native compiler plugins (`@swc/core`, `unplugin-swc`) or changing `apps/speckit-mcp`'s test configuration.
  - Every relative import in `apps/speckit-rest/src/` uses explicit `.js` extensions (`import { ... } from "./foo.js"`) for strict NodeNext ESM resolution.
- **Alternatives considered**:
  - Adding `unplugin-swc` + `@swc/core` to Vitest and replacing `tsx` with a custom SWC loader: Rejected — adds heavy native binary dependencies, complicates `apps/speckit-mcp` tests (which import `speckit-rest` directly), and violates Constitution Principle V (minimal architecture, fewer dependencies).

## 4. Security Perimeter, Guard Ordering, Error Envelope & Audit Lifecycle

- **Decision**: Split request-pipeline concerns cleanly across transport-level perimeter hooks and NestJS declarative guards/filters:
  1. **Transport Perimeter (`onRequest` via `SecurityLifecycleService` in `AuthModule`)**: Runs before route matching so *every* request—including NestJS controller routes, dynamically registered CLI command routes, `/docs/*`, and unmatched `404` paths—passes `Host` allow-list (`403 bad_host`), `Origin`/CSRF validation (`403 bad_origin`), public read bypass (`GET /healthz`, `GET /docs*`), constant-time SHA-256 verification of primary/scoped/session bearer tokens (`401 unauthorized` + `WWW-Authenticate`), session-token deny-by-default route allow-list (`403 forbidden`, `reason: "session_token_route"`), and per-token sliding-window rate limiting (`429 rate_limited` + `Retry-After`).
  2. **Declarative NestJS Authorization (`APP_GUARD`: `ScopeGuard`)**: Evaluates `@RequireScope("read" | "write" | "danger")`, `@BlockReadonly()`, and `@DisallowSessionToken()` metadata on NestJS controllers cleanly via `Reflector`, reusing `AuthService` (which the dynamic CLI route handler also calls).
  3. **Unified Error Formatting (`APP_FILTER`: `ApiExceptionFilter` + Fastify `setErrorHandler` / `setNotFoundHandler`)**: A single pure `formatErrorResponse(err)` helper guarantees `{ ok: false, error: { code, message, details? } }` across NestJS controller exceptions (`ApiError`, NestJS `HttpException`, `400`/`404`/`413`/`500`), Fastify JSON body-parser errors (`400`/`413`), unknown routes (`404 not_found`), and dynamic CLI command routes.
  4. **Structured Audit Logging (`onResponse` via `AuditLifecycleService` in `CoreModule`)**: Captures request start timestamp on `onRequest` and writes an owner-only (`0600`) JSONL audit line on `onResponse` for every request (including `401`/`403`/`404`/`429` rejections), merging `req.params` (`projectId`, `groupId`) and per-request `RequestAuditMeta`.
- **Rationale**: In NestJS, `APP_GUARD` executes *after* route matching; relying solely on `APP_GUARD` would leak `404` on unknown routes before checking `Host`/`Origin`/Bearer tokens and would leave dynamically registered Fastify routes unprotected. Running the perimeter check in `onRequest` preserves 100% security parity while letting NestJS controllers use idiomatic `@RequireScope()` / `@BlockReadonly()` guards and `@UseFilters`/global `APP_FILTER`.
- **Alternatives considered**:
  - NestJS `MiddlewareConsumer` on `*` instead of Fastify `onRequest`: Rejected — Fastify middleware executes differently for encapsulated plugins (`/docs`) and 404 routes compared to `onRequest` hooks, risking subtle regressions in `Host`/`Origin`/auth precedence.

## 5. Declarative `specify` CLI Command Registry (93 Routes) & Drift Protection

- **Decision**: Keep the declarative `COMMANDS`, `EXCLUDED_COMMANDS`, and `EXCLUDED_OPTIONS` catalog in `src/modules/commands/cli-registry.ts` (re-exported from `src/index.ts`), and register all 93 routes dynamically onto the Fastify instance during `CommandsModule`'s `onModuleInit` lifecycle hook via `HttpAdapterHost`, delegating execution to injectable `CommandExecutorService` (which uses `AuthService`, `ProjectRegistry`, `KeyedMutex`, `JobStore`, `ProcessRunnerService`, and `ArgBuilderService`).
- **Rationale**:
  - The 93 routes are data-driven from `COMMANDS` and continuously verified against `tools/cli-tree.json` (and live `specify_cli`) by `test/drift.test.ts`.
  - Hand-writing 93 boilerplate NestJS controller methods would duplicate the registry, break single-source-of-truth drift detection, and bloat the codebase by thousands of lines.
  - Registering them in `CommandsModule.onModuleInit` via `HttpAdapterHost` keeps them fully inside NestJS DI, covered by the `onRequest` security perimeter, `onResponse` audit logger, and unified error handler, while preserving 100% drift test compatibility.
- **Alternatives considered**:
  - Generating 93 static controller methods or using a single catch-all NestJS controller route: Rejected — static methods cause drift/bloat; a catch-all controller conflicts with NestJS's specific `/v1/projects/:projectId/sdd/*`, `/verify/*`, `/bugs/*`, `/assessments/*`, `/config/*`, and `/settings` routes in `find-my-way`.

## 6. Wildcard Routes & FastifyAdapter Configuration Parity

- **Decision**:
  - Configure `new FastifyAdapter({ logger: deps.logger ?? false, bodyLimit: 2 * 1024 * 1024, exposeHeadRoutes: false, routerOptions: { ignoreTrailingSlash: true } })`.
  - Use Fastify `find-my-way` wildcard syntax (`@Get(':feature/files/*')`, `@Put(':feature/files/*')`, `@Get(':slug/files/*')`, `@Put(':slug/files/*')`) with `@Param('*')` in `SddController`, `BugsController`, and `AssessmentsController`.
  - Disable NestJS's default console bootstrap logger unless `deps.logger` is enabled (`logger: deps.logger ? undefined : false` in `NestFactory.create`) so test suites and CLI startup banner output stay clean and noiseless.
- **Rationale**: Matches every existing Fastify routing, payload size, trailing-slash, and wildcard path behavior verbatim, verified against NestJS v12 `FastifyAdapter` + `find-my-way` documentation.
- **Alternatives considered**:
  - Express-style `*path` named wildcards: Rejected — incompatible with `find-my-way` under `FastifyAdapter`.

## 7. Programmatic `buildApp()` Facade & Graceful Lifecycle Compatibility

- **Decision**: Provide `buildApp(deps: AppDeps): Promise<App>` in `src/bootstrap.ts` (re-exported from `src/index.ts`), which builds `NestFactory.create<NestFastifyApplication>(AppModule.forRoot(deps), adapter, { logger: false })`, calls `await nestApp.init()` (intentionally **not** calling `fastify.ready()` eagerly), and returns an `App` facade exposing:
  - `nestApp: NestFastifyApplication` (for NestJS-native introspection/DI access)
  - `jobs: JobStore`, `sessionTokens: SessionTokenStore`
  - `inject(...)` -> delegates to `fastify.inject(...)` (triggers `ready()` lazily on first call)
  - `listen(opts)` -> delegates to `fastify.listen(opts)` (updates bound port in `RuntimeStateService` via `onListen`)
  - `close()` -> delegates to `nestApp.close()` (runs NestJS `OnModuleDestroy`/`OnApplicationShutdown` cancelling all jobs and closing `McpBridgeService`, then closes Fastify cleanly without recursion)
  - `get(...)` / `route(...)` -> delegates to `fastify` (supports `test/session-token-routes.test.ts` registering a dummy future route before first `inject()`)
  - `server` and `log` getters -> delegate to `fastify.server` and `fastify.log`
- **Rationale**: Preserves 100% compatibility with `apps/speckit-rest/src/cli.ts`, `apps/speckit-mcp/test/mcp.test.ts`, `apps/speckit-mcp/test/groups-mcp.test.ts`, and all 12 test suites in `apps/speckit-rest/test/` without weakening or deleting a single assertion, while running 100% through NestJS v12's DI container and lifecycle hooks.
- **Alternatives considered**:
  - Returning raw `NestFastifyApplication` directly and rewriting all callers (`cli.ts`, `speckit-mcp` tests, all `speckit-rest` tests): Rejected — breaks `speckit-mcp` tests' `restApp.listen({ host, port })`, `restApp.server.address()`, and `restApp.close()` contract, violating FR-015 and SC-001/SC-002.

## 8. Feature Module Decomposition & File-Size Governance (~300 Lines Target)

- **Decision**: Decompose the existing ~7,580 LOC (including monolithic files like `sdd.ts` at 1,157 lines, `groups.ts` at 872 lines, `openapi.ts` at 815 lines, `workspaces.ts` at 488 lines, `projects.ts` at 424 lines, `server.ts` at 392 lines) into 11 cohesive NestJS feature modules under `src/modules/` plus shared infrastructure under `src/common/`:
  - Split `sdd.ts` (1,157 lines) into `sdd.module.ts`, `sdd.controller.ts`, `sdd-files.service.ts`, `sdd-commands.service.ts`, `sdd-sessions.service.ts`, and `sdd-parsers.ts`.
  - Split `groups.ts` (872 lines) + `groups-init.ts` + `groups-routes.ts` into `groups.module.ts`, `groups.controller.ts`, `groups.service.ts`, `groups-members.service.ts`, `groups-fs.ts`, and `groups-init.service.ts`.
  - Split `workspaces.ts` (488 lines) into `workspaces.module.ts`, `bugs.controller.ts`, `assessments.controller.ts`, `project-config.controller.ts`, and `workspaces.service.ts`.
  - Split `openapi.ts` (815 lines) into `openapi.ts` (builder + CLI route generator) and `openapi-paths.ts` (static SDD/group/workspace/verify/folder/session path definitions).
  - Keep `cli-registry.ts` (494 lines) as a single declarative table (justified in Complexity Tracking because splitting a flat 93-entry CLI mapping table harms drift-review readability and `test/drift.test.ts` clarity).
- **Rationale**: Directly fulfills Constitution Principle V (~300 lines per file, feature-grouped cohesion) and SC-006.
- **Alternatives considered**:
  - Grouping by technical layer (`controllers/`, `services/`, `guards/`): Rejected — violates SWE 2.0 §4.1 and Constitution Principle V ("Code MUST be organized by feature in small, cohesive modules").

## 9. Constitution Baseline Note

- **Observation**: `.specify/memory/constitution.md` lists `Fastify 5` in its Workspace Runtime Baseline (which we preserve via `@nestjs/platform-fastify`) and does not yet list NestJS v12. Adopting NestJS v12 in `apps/speckit-rest` is an explicit stakeholder directive (`USER_REQUEST`), keeps Fastify 5 intact, and introduces zero violations of Core Principles I–VI. Documenting this in `plan.md`'s Constitution Check (and optionally proposing a minor patch amendment to `.specify/memory/constitution.md` after implementation) keeps governance transparent and compliant.

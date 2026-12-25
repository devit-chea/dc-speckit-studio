# Research & Design Decisions: Simplify Spec Kit REST Bootstrap & Entry Point

**Feature**: `012-simplify-nestjs-bootstrap`  
**Date**: 2026-12-05

## 1. Native `NestFastifyApplication` Surface vs. Custom Proxy Facade

- **Decision**: Replace the custom `App` proxy object in `apps/speckit-rest/src/bootstrap.ts` with `export type App = NestFastifyApplication` returned directly by `createApp()` and `buildApp()`.
- **Rationale**: Inspected `@nestjs/platform-fastify@^12.6.3` (`interfaces/nest-fastify-application.interface.d.ts` and `adapters/fastify-adapter.js`) and `@nestjs/core@^12.6.3` (`nest-application.js`, `nest-application-context.js`):
  - `NestFastifyApplication` natively provides `inject(opts)`, `listen(port, host)`, `getUrl()`, `get(Token)`, `enableShutdownHooks()`, and `close()`.
  - `FastifyAdapter.listen()` accepts both `(port, host)` and `({ host, port })`, though `(port, host)` is the standard NestJS `INestApplication` signature.
  - `NestApplication.getUrl()` reads `this.httpServer.address()`, handles IPv4 (`127.0.0.1`), IPv6 bracket formatting (`[::1]`), and `0.0.0.0` normalization, returning `http://<host>:<assigned-port>` even when bound to ephemeral port `0` — eliminating `app.getHttpAdapter().getInstance() as unknown as FastifyInstance` and manual `fastify.server.address()` parsing in `main.ts` and tests.
  - `NestFastifyApplication.close()` calls `FastifyAdapter.close()`, which swallows `ERR_SERVER_NOT_RUNNING`, and all registered `OnApplicationShutdown` hooks (`JobStore.cancelAll()`, `McpBridgeService.close()`) are idempotent. Double `app.close()` is safe without a manual `let closed = false` wrapper.
- **Alternatives considered**:
  - Keep a thin proxy object for backward compatibility with `app.jobs` / `app.server` / `app.get("/route", ...)`: Rejected because only internal monorepo test suites (`apps/speckit-rest/test/*`, `apps/speckit-mcp/test/*`) call `buildApp()`, and the proxy was the exact non-idiomatic Fastify boilerplate the user asked to remove.
  - Switch HTTP adapter from Fastify 5 to Express: Rejected as out of scope; Fastify 5 powers `@scalar/fastify-api-reference`, dynamic CLI route mounting, and high-throughput `app.inject()`.

## 2. Single Shared `FastifyAdapter` Configuration Without Type Casts

- **Decision**: Extract `createFastifyAdapter(logger?: FastifyServerOptions["logger"]): FastifyAdapter` in `apps/speckit-rest/src/bootstrap.ts` and share it between `createApp()`, `buildApp()`, `main.ts`, and `@nestjs/testing` suites.
- **Rationale**:
  - Previously, `bodyLimit: 2 * 1024 * 1024`, `exposeHeadRoutes: false`, and `routerOptions: { ignoreTrailingSlash: true }` were duplicated verbatim in `src/bootstrap.ts` and `src/main.ts`.
  - Inspecting `fastify/fastify.d.ts` confirmed `FastifyServerOptions["logger"]` accepts `boolean | (FastifyLoggerOptions & PinoLoggerOptions)`. Typing the parameter as `FastifyServerOptions["logger"]` removes even the `as boolean` cast previously required in `bootstrap.ts`.
- **Alternatives considered**:
  - Keeping adapter instantiation inline in `main.ts` and `bootstrap.ts`: Rejected (violates FR-002 and risks config drift between production and tests).

## 3. Moving Standalone Boot Housekeeping into `OnApplicationBootstrap`

- **Decision**: Encapsulate missing-root warnings (`fs.existsSync`) and non-blocking orphan sandbox cleanup (`sweepOrphanJobSandboxes`) in a dedicated `StartupLifecycleService implements OnApplicationBootstrap` provider (`apps/speckit-rest/src/common/startup-lifecycle.service.ts`), gated by `AppModuleOptions.standaloneBoot` (`STANDALONE_BOOT` DI token, default `false`).
- **Rationale**:
  - `NestApplication.listen()` invokes `this.init()`, which runs all `OnModuleInit` hooks followed by all `OnApplicationBootstrap` hooks before binding the TCP socket.
  - Missing-root `fs.existsSync` checks run synchronously and emit NestJS `Logger.warn(...)` messages before the listening summary.
  - `sweepOrphanJobSandboxes(this.sbxCli ?? new SbxCli())` already catches all errors internally and returns `string[]`; running it via non-blocking `.then(...)` preserves zero startup latency impact and logs any reaped container names via NestJS `Logger.log(...)`.
  - Injecting `@Optional() @Inject(SBX_CLI)` makes the lifecycle hook 100% deterministically testable without touching a host Docker daemon, while defaulting `standaloneBoot` to `false` guarantees `buildApp()` test suites never trigger host `sbx` invocations.
  - Explicit `@Inject(...)` decorators on every constructor parameter satisfy the repo's ESM `tsx` / Vitest 5 (Oxc) requirement (no `emitDecoratorMetadata` at runtime).
- **Alternatives considered**:
  - Keeping root checks and `sweepOrphanJobSandboxes` inside `main.ts`: Rejected (violates FR-004 and keeps `main.ts` coupled to `node:fs` and `@speckit-studio/sandbox-sdk`).
  - Running `sweepOrphanJobSandboxes` unconditionally on every `AppModule` boot: Rejected (would shell out to host `sbx` during deterministic unit/integration tests, violating Constitution Principle III).

## 4. Testing Unlisted Future Routes Without Raw `app.get("/route", handler)`

- **Decision**: Update `apps/speckit-rest/test/session-token-routes.test.ts` to mount `/v1/future-unlisted-route` as an idiomatic NestJS `@Controller("v1/future-unlisted-route")` decorated with `@AllowRead()` via `Test.createTestingModule({ imports: [AppModule.forRoot(...)], controllers: [FutureUnlistedController] })` and `createFastifyAdapter()`.
- **Rationale**:
  - On `NestFastifyApplication`, `app.get(Token)` is NestJS DI retrieval—not Fastify route registration.
  - Mounting a real NestJS `@Controller` decorated with `@AllowRead()` proves an even stronger security invariant: a valid NestJS route that succeeds (`200`) for primary/scoped tokens is still denied (`403 session_token_route`) for session tokens by `SessionIsolationPolicy` before handler execution.
  - Matches the established pattern already used in `apps/speckit-rest/test/nest-bootstrap.test.ts` for testing `@nestjs/authorization` deny-by-default behavior.
- **Alternatives considered**:
  - Calling `app.getHttpAdapter().get("/v1/future-unlisted-route", ...)` directly in the test: Rejected in favor of a genuine NestJS controller so even the test suite stays idiomatic NestJS.

## 5. Clean Export Boundary (No Internal Re-Exports)

- **Decision**: Remove `export { VERSION }` from `apps/speckit-rest/src/bootstrap.ts`; have `apps/speckit-rest/src/index.ts` export `VERSION` directly from `./common/version.js` and bootstrap symbols (`createApp`, `createFastifyAdapter`, `buildApp`, `type App`, `type AppDeps`, `type CreateAppOptions`) from `./bootstrap.js`.
- **Rationale**: Audit confirmed zero internal files import `VERSION` from `bootstrap.js` (only `src/index.ts` did). Removing the re-export from `bootstrap.ts` respects the project's strict no-internal-re-export convention while keeping `speckit-rest`'s package root export surface backward compatible for workspace consumers.

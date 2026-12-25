# Data Model: Simplify Spec Kit REST Bootstrap & Entry Point

**Feature**: `012-simplify-nestjs-bootstrap`  
**Date**: 2026-12-05

This feature is a bootstrap and lifecycle refactoring of `apps/speckit-rest`. It introduces no new persisted entities, database tables, or HTTP response schemas; it defines clean TypeScript configuration interfaces, DI tokens, and lifecycle provider contracts.

## Entities & Types

### 1. `App` (Type Alias)

- **Location**: `apps/speckit-rest/src/bootstrap.ts` (exported via `src/index.ts`)
- **Definition**: `export type App = NestFastifyApplication`
- **Relationships**: Returned directly by `createApp()` and `buildApp()`. Exposes all native NestJS application methods (`init`, `listen`, `getUrl`, `inject`, `get`, `enableShutdownHooks`, `close`) with zero custom proxy wrapper.

### 2. `AppModuleOptions` (Extended Interface)

- **Location**: `apps/speckit-rest/src/app.module.ts`
- **Fields**:
  - Existing fields preserved unchanged: `config?`, `token?`, `scopedTokens?`, `specifyVersion?`, `projects?`, `folderPicker?`, `sbxCli?`, `ignoreEnvFile?`, `defaultStateDir?`, `checkVersionOnBoot?`.
  - **Added**: `standaloneBoot?: boolean` — When `true`, enables standalone server startup housekeeping inside `StartupLifecycleService.onApplicationBootstrap()` (missing root directory warnings and non-blocking orphan sandbox container sweep). Defaults to `false`.

### 3. `CreateAppOptions` (Interface)

- **Location**: `apps/speckit-rest/src/bootstrap.ts`
- **Extends**: `AppModuleOptions`
- **Fields**:
  - `fastifyLogger?: FastifyServerOptions["logger"]` — Fastify/Pino logger config passed into `createFastifyAdapter()`. Defaults to `false`.
  - `nestLogger?: NestApplicationOptions["logger"]` — NestJS framework logger setting passed into `NestFactory.create()`. Defaults to `undefined` (NestJS standard console logger for standalone server).

### 4. `AppDeps` (Interface)

- **Location**: `apps/speckit-rest/src/bootstrap.ts`
- **Extends**: `Omit<AppModuleOptions, "config" | "token">`
- **Fields**:
  - `config: Config` (required) — Explicit resolved server configuration.
  - `token: string` (required) — Primary admin bearer token.
  - `logger?: FastifyServerOptions["logger"]` — Optional Fastify logger override for tests/embedded callers (defaults to `false`).
  - Inherits optional overrides (`scopedTokens?`, `specifyVersion?`, `projects?`, `folderPicker?`, `sbxCli?`, `standaloneBoot?`, etc.).

### 5. `STANDALONE_BOOT` (DI Injection Token)

- **Location**: `apps/speckit-rest/src/common/tokens.ts`
- **Definition**: `export const STANDALONE_BOOT = Symbol("STANDALONE_BOOT");`
- **Value type**: `boolean` (provided by `AppModule.forRoot()`, defaulting to `false`).

### 6. `StartupLifecycleService` (NestJS Lifecycle Provider)

- **Location**: `apps/speckit-rest/src/common/startup-lifecycle.service.ts`
- **Implements**: `OnApplicationBootstrap`
- **Injected Dependencies** (all via explicit `@Inject(...)`):
  - `@Inject(APP_CONFIG_KEY) config: Config`
  - `@Inject(STANDALONE_BOOT) standaloneBoot: boolean`
  - `@Optional() @Inject(SBX_CLI) sbxCli?: SbxCli`
- **Lifecycle Behavior (`onApplicationBootstrap()`)**:
  1. If `!this.standaloneBoot`, returns immediately (no-op).
  2. For each root path `r` in `this.config.roots`, if `!fs.existsSync(r)`, logs `this.logger.warn(\`Configured root does not exist: ${r}\`)`.
  3. Invokes `sweepOrphanJobSandboxes(this.sbxCli ?? new SbxCli())` asynchronously (non-blocking). When `removed.length > 0`, logs `this.logger.log(\`Removed orphaned sandbox job containers: ${removed.join(", ")}\`)`.

## Lifecycle State Transitions

```text
Uncreated
   │ createApp(options)
   ▼
Created (NestFastifyApplication, routes/modules wired on init)
   ├── [Programmatic / Tests: buildApp(deps)] ──► app.init() ──► OnModuleInit + OnApplicationBootstrap (no-op unless standaloneBoot) ──► app.inject(...) / app.listen(0, "127.0.0.1") ──► app.close() (idempotent)
   └── [Standalone CLI: main.ts] ───────────────► app.enableShutdownHooks() ──► app.listen(port, host) ──► init() + OnApplicationBootstrap (root warnings + non-blocking orphan sweep) + bind socket ──► app.getUrl() ──► SIGTERM/SIGINT ──► OnApplicationShutdown
```

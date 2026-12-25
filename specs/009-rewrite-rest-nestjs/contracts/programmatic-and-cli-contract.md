# Contract: Programmatic Exports, `buildApp()` Facade & CLI Entry Point

**Feature**: `009-rewrite-rest-nestjs`  
**Date**: 2026-12-05

This contract preserves full backward compatibility for:
1. CLI execution (`node dist/cli.js`, `tsx src/cli.ts`, `pm2` via `ecosystem.config.cjs`)
2. Monorepo consumers importing `"speckit-rest"` (`apps/speckit-mcp/test/mcp.test.ts`, `apps/speckit-mcp/test/groups-mcp.test.ts`)
3. Existing deterministic test suites in `apps/speckit-rest/test/*.ts`

---

## 1. Package Public Exports (`apps/speckit-rest/src/index.ts`)

Must remain a native ESM module (`"type": "module"`) importing `"reflect-metadata"` before exporting:

```ts
export { buildApp, VERSION, type App, type AppDeps } from "./bootstrap.js";
export { loadConfig, type Config } from "./common/config.js";
export { resolveToken, loadScopedTokens, type ScopedToken, type TokenScope } from "./modules/auth/auth.helpers.js";
export { COMMANDS, EXCLUDED_COMMANDS, EXCLUDED_OPTIONS } from "./modules/commands/cli-registry.js";
export { SDD_COMMANDS, parseTasksMarkdown, buildTransientWorkflowYaml } from "./modules/sdd/sdd-parsers.js";
export { detectVerifyTargets } from "./modules/verify/verify.service.js";
export { parseRichTable, parseKeyValueBlocks, parseTextOutput } from "./common/parsers.js";
export { isVersionAtLeast, checkSpecifyVersion } from "./cli.js";
export { buildOpenApi } from "./modules/meta/openapi.js";
export type { CommandSpec, ParamSpec, Envelope } from "./common/types.js";
```

---

## 2. `buildApp(deps: AppDeps): Promise<App>` Contract

### `AppDeps`
- `config: Config`
- `token: string`
- `scopedTokens?: ScopedToken[]`
- `specifyVersion?: string`
- `projects?: ProjectRegistry`
- `folderPicker?: FolderPicker | null`
- `sbxCli?: SbxCli`
- `logger?: boolean | object`

### Returned `App` Facade
Backed by `NestFactory.create<NestFastifyApplication>(AppModule.forRoot(deps), new FastifyAdapter(...))` initialized via `await nestApp.init()` (leaving Fastify's `ready()` lazy for test route registration):

| Property / Method | Contract |
|---|---|
| `nestApp` | Underlying `NestFastifyApplication` (for NestJS DI inspection in tests) |
| `jobs` | `JobStore` instance resolved from NestJS DI |
| `sessionTokens` | `SessionTokenStore` instance resolved from NestJS DI |
| `inject(opts)` | Delegates to Fastify `inject()` (lazily triggers `ready()` on first call) |
| `listen(opts)` | Delegates to Fastify `listen({ host, port })`, updating `boundPort` for Host allow-list |
| `close()` | Delegates to `nestApp.close()` (runs NestJS `OnModuleDestroy` + `OnApplicationShutdown` hooks cancelling jobs and killing `specify mcp`, then closes Fastify cleanly) |
| `get(url, handler)` / `route(opts)` | Delegates to underlying Fastify instance (allows test suites to register pre-`ready()` dummy routes) |
| `server` | Underlying Node `http.Server` (`app.server.address()`) |
| `log` | Fastify logger instance |

---

## 3. CLI Entry Point Contract (`apps/speckit-rest/src/cli.ts`)

- Preserves shebang `#!/usr/bin/env node` and compiled path `dist/cli.js` (`package.json` `"bin": { "speckit-rest": "dist/cli.js" }`).
- Preserves all 17 CLI options (`--host`, `--port`, `--root`, `--readonly`, `--allow-trust`, `--specify-bin`, `--min-version`, `--skip-version-check`, `--token-file`, `--tokens-file`, `--state-dir`, `--groups-dir`, `--audit-log`, `--rate-limit`, `--pid-file`, `--print-token-path`, `-h`/`--help`).
- Preserves `SPECKIT_REST_*`, `SPECIFY_BIN`, and `LOG_LEVEL` env var parsing with CLI flags winning.
- Startup sequence:
  1. Parse args & resolve `Config` (defaulting `stateDir` to `$XDG_STATE_HOME/speckit-rest` or `~/.local/state/speckit-rest`).
  2. Handle `--help` / `--print-token-path` early exits.
  3. Warn on missing scan roots (non-fatal).
  4. Unless `--skip-version-check`, run `checkSpecifyVersion(config.specifyBin, config.minSpecifyVersion, ...)`.
  5. Resolve primary token (`0600`) and optional `--tokens-file`.
  6. Call `buildApp(...)` and `await app.listen({ host, port })`.
  7. Trigger non-blocking `sweepOrphanJobSandboxes(new SbxCli())`.
  8. Write `--pid-file` (`0600`) if requested, print startup banner, and register idempotent `SIGINT`/`SIGTERM` handlers calling `await app.close()`, removing PID file, and exiting `0`.
- Direct-execution guard (`dist/cli.js` or `cli.ts`) MUST prevent `main()` from running when `cli.ts` is imported by tests (`checkSpecifyVersion`, `isVersionAtLeast`) while executing reliably under `node dist/cli.js`, `tsx src/cli.ts`, and `pm2` (`interpreter: "none"`).

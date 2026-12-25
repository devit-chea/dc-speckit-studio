# Phase 0 Research: Extract Specify CLI Wrapper Package (`@speckit-studio/specify-cli`)

**Feature**: `010-specify-cli-package` | **Date**: 2026-12-05

## 1. Package Identity, Location & Zero-Dependency Policy

- **Decision**: Create `packages/specify-cli` with package name `@speckit-studio/specify-cli`, `"type": "module"`, Node.js `>= 20`, TypeScript `NodeNext` extending `../../tsconfig.base.json`, and **zero runtime dependencies** (Node.js built-ins only: `node:child_process`, `node:fs`, `node:path`).
- **Rationale**: Matches `packages/sandbox-sdk` (`@speckit-studio/sandbox-sdk`) and `packages/client` (`@speckit-studio/client`) already discovered by `pnpm-workspace.yaml` (`packages/*`). Zero external runtime dependencies eliminates supply-chain surface, guarantees zero framework coupling (no NestJS, Fastify, or Zod inside the wrapper), and makes the package usable from any CLI tool, script, MCP server, or NestJS/Fastify app.
- **Alternatives considered**:
  - Putting the wrapper inside `packages/client`: Rejected — `packages/client` is an HTTP client SDK with a browser entrypoint (`./browser`), whereas `specify-cli` spawns local OS child processes (`node:child_process`). Mixing Node subprocess code with browser-safe HTTP code risks bundler breakage and violates single responsibility.
  - Keeping the wrapper inside `apps/speckit-rest` and importing `speckit-rest` from other apps: Rejected — forces every consumer to pull NestJS, Fastify, Scalar, and `@nestjs/throttler` just to wrap `specify`.

## 2. Error Model Decoupling (`SpecifyCliError` ↔ `ApiError`)

- **Decision**: Introduce a dedicated `SpecifyCliError` class in `packages/specify-cli/src/errors.ts` carrying `{ code: SpecifyCliErrorCode, statusHint: number, message: string, details?: unknown }`. Update `apps/speckit-rest/src/common/errors.ts` (`formatErrorResponse`) to recognize `SpecifyCliError` directly and emit `{ ok: false, error: { code: err.code, message: err.message, details? } }` with HTTP status `err.statusHint`.
- **Rationale**: Currently `arg-builder.ts` and `mcp-bridge.service.ts` throw NestJS/REST-specific `ApiError`. Replacing those throws with `SpecifyCliError` keeps `@speckit-studio/specify-cli` 100% HTTP-framework-agnostic while preserving identical HTTP status codes (`400`, `403`, `502`, `504`) and structured JSON error envelopes inside `apps/speckit-rest` without adding repetitive `try/catch` blocks across controllers and services.
- **Alternatives considered**:
  - Catching and converting errors at every call site in `apps/speckit-rest`: Rejected — error-prone and noisy across `CommandExecutorService`, `McpBridgeService`, and `GroupsInitService`.
  - Throwing plain `Error` objects with string prefixes: Rejected — violates Constitution Principle I and Spec FR-014 (requires structured machine-readable error codes).

## 3. Decoupling Path Confinement in `buildArgs`

- **Decision**: Replace `BuildContext.projects: ProjectRegistry` with a pure predicate callback `isPathAllowed: (absPath: string) => boolean | Promise<boolean>` in `@speckit-studio/specify-cli`, plus provide a helper `createRootPathChecker(roots: string[])` inside `packages/specify-cli` for standalone callers who don't have a `ProjectRegistry`.
- **Rationale**: In `apps/speckit-rest/src/modules/commands/arg-builder.ts`, `ctx.projects` is used in exactly one place: `await ctx.projects.isInsideRoots(abs)`. Decoupling via `isPathAllowed` eliminates any dependency on `ProjectRegistry` while `apps/speckit-rest` simply passes `isPathAllowed: (p) => this.projects.isInsideRoots(p)` (preserving full root + registered-project + symlink confinement semantics).
- **Alternatives considered**:
  - Passing `roots: string[]` directly to `buildArgs`: Rejected — `apps/speckit-rest` also allows registered full-path projects outside `roots`, which `ProjectRegistry.isInsideRoots()` handles. A predicate callback supports both root-list checking and registry-backed checking cleanly.

## 4. Extraction Boundary (What Moves vs. What Stays in `apps/speckit-rest`)

- **Decision**: Move every `specify`-CLI-specific concern into `packages/specify-cli`, while keeping HTTP/REST/Studio-persistence concerns in `apps/speckit-rest`:
  - **Moves to `packages/specify-cli`**:
    1. CLI command types (`Risk`, `ParamType`, `ParamSpec`, `Scope`, `CommandSpec`, `Envelope`) — REST-only auth types (`TokenScope`, `ScopedToken`, `AuthContext`) stay in `apps/speckit-rest/src/common/types.ts`.
    2. Declarative 93-command registry (`COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, `findCommand`).
    3. Safe argument validator & builder (`buildArgs`, `toBool`, `RESERVED_KEYS`, `BuildContext`, `createRootPathChecker`).
    4. Shell-free bounded subprocess runner (`runProcess`, `childEnv`, `stripAnsi`, `toEnvelope`, `statusFor`, `RunOptions`, `RunResult`).
    5. Structured output parsers (`parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`).
    6. `specify` CLI version compatibility checker (`parseSemver`, `isVersionAtLeast`, `checkSpecifyVersion`).
    7. SDD / `specify` CLI workflow helpers (`SDD_COMMANDS`, `TaskItem`, `TasksSummary`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `extractAssistantText`, `buildInitHereArgs`, `buildIntegrationInstallArgs`, `COMMAND_NAME_RE`, `FEATURE_RE`, `SIMPLE_ID_RE`).
    8. `specify mcp` stdio JSON-RPC 2.0 bridge (`SpecifyMcpBridge`, `SpecifyMcpBridgeOptions`).
    9. High-level typed client facade (`SpecifyCli`, `SpecifyCliOptions`) modeled after `SbxCli` in `packages/sandbox-sdk`.
    10. CLI tree snapshot & dump tooling (`tools/cli-tree.json`, `tools/dump_cli.py`) plus deterministic tests (`validate.test.ts`, `drift.test.ts`, `runner.test.ts`, `parsers.test.ts`, `version.test.ts`, `mcp-bridge.test.ts`, `client.test.ts`, `sdd-helpers.test.ts`) and shared `test/fixtures/fake-specify.mjs`.
  - **Stays in `apps/speckit-rest`**:
    - Thin NestJS adapters: `ProcessRunnerService` (wraps `runProcess`/`childEnv`/`toEnvelope`/`statusFor`), `McpBridgeService` (wraps `SpecifyMcpBridge` with `OnApplicationShutdown`), `CommandExecutorService` (orchestrates NestJS auth scope checks, `KeyedMutex`, `JobStore`, and `buildArgs`/`runProcess`), `CommandsModule` (mounts the 93 dynamic Fastify routes from `COMMANDS`), `GroupsInitService` (uses `buildInitHereArgs`/`buildIntegrationInstallArgs` + `runProcess`), `SddFilesService`/`SddCommandsService`/`SddSessionsService`, `OpenApi` generator, and backward-compatible re-exports in `apps/speckit-rest/src/index.ts`.
    - Localhost HTTP security perimeter, `@nestjs/config`, `@nestjs/throttler`, Zod HTTP DTOs, audit logger, `ProjectRegistry`, `GroupRegistry`, `JobStore`, `VerifyService`, `FoldersService`, `WorkspacesService`.
- **Rationale**: Clean separation between **CLI domain/execution** (`packages/specify-cli`) and **HTTP/Studio orchestration** (`apps/speckit-rest`), matching the proven `packages/sandbox-sdk` ↔ `apps/speckit-rest` / `apps/speckit-acp` architecture.
- **Alternatives considered**:
  - Moving `ProjectRegistry` or `JobStore` into `packages/specify-cli`: Rejected — those are Studio server state/persistence services with `0600` state files, SSE subscriptions, and Group bridges, not `specify` CLI wrappers.
  - Leaving `tools/cli-tree.json` and `drift.test.ts` in `apps/speckit-rest`: Rejected — `cli-tree.json` directly validates `COMMANDS` (`cli-registry.ts`); keeping them together in `packages/specify-cli` prevents cross-package drift and fulfills FR-010 and US3.

## 5. `cli-registry.ts` Modularity & File-Size Compliance

- **Decision**: Split the 93-command registry cleanly by command group inside `packages/specify-cli/src/registry/` (e.g., `registry/core.ts`, `registry/extensions.ts`, `registry/presets-bundles.ts`, `registry/integrations.ts`, `registry/workflows.ts`, `registry/index.ts`) so each file stays well under ~300 lines per Constitution Principle V, while exporting the exact same unified `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, and `findCommand` from `src/index.ts` in identical order.
- **Rationale**: The existing `cli-registry.ts` is ~400+ lines in a single file. Grouping by CLI subcommand domain makes the registry easier to maintain when upstream `specify` changes and aligns with Constitution Principle V (~300 lines/file target).
- **Alternatives considered**:
  - Copying `cli-registry.ts` verbatim as one monolithic file: Rejected — easy opportunity during extraction to improve maintainability without changing a single runtime value or route order.

## 6. Workspace Build Order, Root Scripts & Backward Compatibility

- **Decision**:
  - Add `"@speckit-studio/specify-cli": "workspace:*"` to `apps/speckit-rest/package.json` `dependencies`.
  - Update root `package.json`:
    - `dev`: add `--filter @speckit-studio/specify-cli` to the pre-build chain alongside `@speckit-studio/client` and `@speckit-studio/sandbox-sdk`.
    - `dump-cli`: point to `pnpm --filter @speckit-studio/specify-cli dump-cli`.
    - `test:live`: point to `pnpm --filter @speckit-studio/specify-cli test:live`.
  - Keep `apps/speckit-rest/src/index.ts` re-exporting `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, `parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`, `isVersionAtLeast`, `checkSpecifyVersion`, `SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `CommandSpec`, `ParamSpec`, and `Envelope` from `@speckit-studio/specify-cli`.
  - Remove `apps/speckit-rest/tools/` and `apps/speckit-rest/test/drift.test.ts` + `apps/speckit-rest/test/validate.test.ts` ONLY AFTER their exact assertions (plus expanded coverage) are green in `packages/specify-cli/test/` — and keep a thin integration assertion in `apps/speckit-rest/test/nest-bootstrap.test.ts` proving `SpecifyCliError` maps to the exact HTTP `400`/`403` envelope through `ApiExceptionFilter`.
- **Rationale**: `pnpm -r --workspace-concurrency=1 build` respects workspace dependency graphs automatically when `@speckit-studio/specify-cli` is listed in `apps/speckit-rest/package.json`. Re-exports in `apps/speckit-rest/src/index.ts` guarantee zero breakage for any external or internal consumer.

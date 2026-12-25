# Contract: `apps/speckit-rest` Integration & Zero-Regression Parity

**Feature**: `010-specify-cli-package` | **Consumer**: `apps/speckit-rest`

## 1. Error Envelope Mapping (`apps/speckit-rest/src/common/errors.ts`)

`formatErrorResponse(err: unknown)` MUST handle `SpecifyCliError` identically to `ApiError`:

| `SpecifyCliError.code` | `statusHint` | HTTP Status | JSON Body |
|---|---|---|---|
| `invalid_request` | `400` | `400` | `{ ok: false, error: { code: "invalid_request", message, details? } }` |
| `path_not_allowed` | `403` | `403` | `{ ok: false, error: { code: "path_not_allowed", message } }` |
| `trust_disabled` | `403` | `403` | `{ ok: false, error: { code: "trust_disabled", message } }` |
| `mcp_disconnected` | `502` | `502` | `{ ok: false, error: { code: "mcp_disconnected", message } }` |
| `mcp_write_failed` | `502` | `502` | `{ ok: false, error: { code: "mcp_write_failed", message } }` |
| `mcp_timeout` | `504` | `504` | `{ ok: false, error: { code: "mcp_timeout", message } }` |

## 2. Files Removed from `apps/speckit-rest` (Eliminating Duplication)

- `apps/speckit-rest/src/common/parsers.ts` → imported from `@speckit-studio/specify-cli`
- `apps/speckit-rest/src/common/specify-version.ts` → imported from `@speckit-studio/specify-cli`
- `apps/speckit-rest/src/modules/commands/cli-registry.ts` → imported from `@speckit-studio/specify-cli`
- `apps/speckit-rest/src/modules/commands/arg-builder.ts` → imported from `@speckit-studio/specify-cli`
- `apps/speckit-rest/tools/cli-tree.json` & `apps/speckit-rest/tools/dump_cli.py` → moved to `packages/specify-cli/tools/`
- `apps/speckit-rest/test/drift.test.ts` & `apps/speckit-rest/test/validate.test.ts` → moved to `packages/specify-cli/test/` (with every single assertion preserved verbatim or expanded)

## 3. Thin NestJS Adapters Retained in `apps/speckit-rest`

- `apps/speckit-rest/src/common/runner.ts`: Keeps only the thin `@Injectable() ProcessRunnerService` delegating to `@speckit-studio/specify-cli` (`runProcess`, `childEnv`, `toEnvelope`, `statusFor`) and re-exporting them if needed internally.
- `apps/speckit-rest/src/modules/mcp/mcp-bridge.service.ts`: Thin `@Injectable()` implementing `OnApplicationShutdown`, instantiating and delegating `send()` / `close()` to `SpecifyMcpBridge`.
- `apps/speckit-rest/src/modules/commands/command-executor.service.ts`: Calls `buildArgs(spec, input, { isPathAllowed: (p) => this.projects.isInsideRoots(p), baseDir, allowTrust: this.config.allowTrust })` and `runProcess` / `toEnvelope` / `statusFor` from `@speckit-studio/specify-cli`.
- `apps/speckit-rest/src/modules/groups/groups-init.service.ts`: Calls `buildInitHereArgs`, `buildIntegrationInstallArgs`, `runProcess`, and `childEnv` from `@speckit-studio/specify-cli`.
- `apps/speckit-rest/src/modules/sdd/sdd-parsers.ts`: Re-exports `SDD_COMMANDS`, `FEATURE_RE`, `COMMAND_NAME_RE`, `SIMPLE_ID_RE`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `extractAssistantText`, `TaskItem`, `TasksSummary` from `@speckit-studio/specify-cli`; keeps only REST-local filesystem/body helpers.
- `apps/speckit-rest/src/common/types.ts`: Keeps REST auth types (`TokenScope`, `ScopedToken`, `AuthContext`) and re-exports CLI types (`Risk`, `ParamType`, `ParamSpec`, `Scope`, `CommandSpec`, `Envelope`) from `@speckit-studio/specify-cli`.

## 4. Public Export Parity (`apps/speckit-rest/src/index.ts`)

Every symbol previously exported by `apps/speckit-rest/src/index.ts` remains exported with identical type signatures:
- `parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`
- `isVersionAtLeast`, `checkSpecifyVersion`
- `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`
- `CommandSpec`, `ParamSpec`, `Envelope`
- `SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`

# Implementation Plan: Extract Specify CLI Wrapper Package

**Branch**: `010-specify-cli-package` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-specify-cli-package/spec.md`

## Summary

Introduce a standalone, zero-dependency ESM TypeScript workspace package `packages/specify-cli` (`@speckit-studio/specify-cli`) that extracts every `specify` CLI wrapping responsibility out of `apps/speckit-rest`—the 93-command declarative registry, strict parameter validator & safe `argv` builder, shell-free bounded subprocess runner & envelopes, Rich table/key-value output parsers, `specify` SemVer compatibility checker, SDD workflow/task/init helpers, `specify mcp` stdio JSON-RPC 2.0 bridge, a cohesive `SpecifyCli` facade, and the CLI tree snapshot + drift tooling. Rewire `apps/speckit-rest` to consume `@speckit-studio/specify-cli` via thin NestJS adapters while maintaining 100% HTTP `/v1/*` parity, structured error envelopes, security controls, and backward-compatible public re-exports.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict native ESM, `NodeNext`), Node.js `>= 20.19`  
**Primary Dependencies**: Zero external runtime dependencies in `packages/specify-cli` (Node.js built-ins only: `node:child_process`, `node:fs`, `node:path`). Consumed by `apps/speckit-rest` (`NestJS v12`, `Fastify 5`, `Zod v4`).  
**Storage**: N/A (stateless library + in-memory `SpecifyMcpBridge` child-process handle; `tools/cli-tree.json` static snapshot on disk)  
**Testing**: Vitest 5 (`vitest run`) using deterministic local `fake-specify.mjs` fixture + offline `tools/cli-tree.json` drift test + opt-in live `SPECIFY_PYTHON` drift test  
**Target Platform**: macOS, Linux, and Windows (POSIX process-group kill & Windows `taskkill` tree termination preserved)  
**Project Type**: Shared monorepo library package (`packages/specify-cli`) + refactoring of existing NestJS REST service consumer (`apps/speckit-rest`)  
**Performance Goals**: Offline CLI drift detection completes in `< 2s`; zero added latency on subprocess spawning or HTTP request handling  
**Constraints**: Pure native ESM (`"type": "module"`, explicit `.js` relative imports), zero runtime dependencies in `packages/specify-cli`, `shell: false` everywhere, strict path confinement & `SPECKIT_REST_*` env scrubbing, zero breaking changes to `/v1/*` HTTP contracts or `speckit-rest` exports  
**Scale/Scope**: 93 wrapped `specify` CLI commands, 9 core SDD commands, 10 source modules in `packages/specify-cli/src/` (~300 lines/file target), 7–8 test suites in `packages/specify-cli/test/`, and clean adapter rewiring across ~10 files in `apps/speckit-rest`

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified after Phase 1 design.*

| Principle | Status | Verification & Notes |
|---|---|---|
| **I. Spec-First & Contract-Driven Development** | **PASS** | `spec.md` ratified with 16/16 quality checklist pass; public library API (`contracts/public-api.md`) and REST integration/error mapping (`contracts/rest-integration.md`) defined before coding. `SpecifyCliError` preserves structured `{ ok: false, error: { code, message, details? } }` envelopes. |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | **PASS** | `shell: false`, discrete `argv` (`--flag=value`, positionals after `--`), `isPathAllowed` symlink-aware path confinement, `allowTrust` gating (`trust_disabled`), bounded output/timeouts, and `SPECKIT_REST_*` env scrubbing are preserved intact inside `packages/specify-cli`. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | **PASS** | Every assertion from `apps/speckit-rest/test/validate.test.ts` and `drift.test.ts` moves verbatim into `packages/specify-cli/test/` plus dedicated unit/integration suites (`runner.test.ts`, `parsers.test.ts`, `version.test.ts`, `sdd.test.ts`, `mcp-bridge.test.ts`, `client.test.ts`) using deterministic `fake-specify.mjs`. All remaining `apps/speckit-rest` and `apps/speckit-mcp` tests remain untouched and green. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | **PASS** | No database or state-file schema changes. `confirm`, `confirmUnless`, `confirmWhen`, and `risk: "danger"` metadata remain strictly preserved in `CommandSpec` and enforced by `CommandExecutorService`. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | **PASS (with note)** | Extracting `packages/specify-cli` was explicitly requested by the user and mirrors the existing `packages/sandbox-sdk` (`sbx` CLI wrapper) architecture. Splitting the 93-command registry into `src/registry/*.ts` keeps every file well under the ~300-line guideline. |
| **VI. Observability, Auditability & Bounded Execution** | **PASS** | `runProcess` enforces explicit `timeoutMs`, `maxOutputBytes` truncation reporting, `AbortSignal` cancellation, and full process-group cleanup (`killTree`); `SpecifyMcpBridge` enforces request timeouts and `close()` cleanup; REST audit logging remains intact. |

**Post-Design Re-Check**: All 6 gates PASS cleanly after Phase 1 contract design. No unjustified violations exist.

## Project Structure

### Documentation (this feature)

```text
specs/010-specify-cli-package/
├── spec.md
├── checklists/
│   └── requirements.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    ├── public-api.md
    └── rest-integration.md
```

### Source Code (repository root)

```text
packages/
├── client/                          # Existing HTTP client SDK (@speckit-studio/client)
├── sandbox-sdk/                     # Existing Docker Sandboxes CLI wrapper (@speckit-studio/sandbox-sdk)
└── specify-cli/                     # NEW standalone specify CLI wrapper (@speckit-studio/specify-cli)
    ├── LICENSE -> ../../LICENSE
    ├── README.md
    ├── package.json                 # Zero runtime deps, pure ESM, exports dist/index.js
    ├── tsconfig.json                # Extends ../../tsconfig.base.json
    ├── tsconfig.build.json
    ├── tools/
    │   ├── cli-tree.json            # Moved from apps/speckit-rest/tools/
    │   └── dump_cli.py              # Moved from apps/speckit-rest/tools/
    ├── src/
    │   ├── index.ts                 # Barrel re-export of public API
    │   ├── types.ts                 # Risk, ParamType, ParamSpec, Scope, CommandSpec, Envelope
    │   ├── errors.ts                # SpecifyCliError, SpecifyCliErrorCode
    │   ├── registry/
    │   │   ├── index.ts             # Composes COMMANDS, EXCLUDED_COMMANDS, EXCLUDED_OPTIONS, findCommand
    │   │   ├── core.ts              # init, check, version, self, status, etc.
    │   │   ├── extensions.ts        # extension * commands
    │   │   ├── presets-bundles.ts   # preset * & bundle * commands
    │   │   ├── integrations.ts      # integration * commands
    │   │   └── workflows.ts         # workflow * & workflow step * commands
    │   ├── arg-builder.ts           # buildArgs, toBool, RESERVED_KEYS, BuildContext, createRootPathChecker
    │   ├── parsers.ts               # parseRichTable, parseKeyValueBlocks, parseTextOutput
    │   ├── runner.ts                # runProcess, childEnv, stripAnsi, toEnvelope, statusFor
    │   ├── version.ts               # parseSemver, isVersionAtLeast, checkSpecifyVersion
    │   ├── sdd.ts                   # SDD_COMMANDS, parseTasksMarkdown, buildTransientWorkflowYaml, init/install arg builders
    │   ├── mcp-bridge.ts            # SpecifyMcpBridge (stdio JSON-RPC 2.0 client)
    │   └── client.ts                # SpecifyCli high-level facade
    └── test/
        ├── fixtures/
        │   └── fake-specify.mjs     # Deterministic local fake specify CLI fixture
        ├── drift.test.ts            # Moved from apps/speckit-rest/test/drift.test.ts
        ├── validate.test.ts         # Moved from apps/speckit-rest/test/validate.test.ts (using SpecifyCliError + createRootPathChecker)
        ├── runner.test.ts           # Subprocess runner, timeouts, abort, truncation, env scrubbing, envelopes
        ├── parsers.test.ts          # Rich table & key-value block parsing
        ├── version.test.ts          # SemVer parsing & checkSpecifyVersion
        ├── sdd.test.ts              # Tasks markdown parsing, workflow YAML, init/install arg builders
        ├── mcp-bridge.test.ts       # JSON-RPC 2.0 requests, notifications, timeouts, disconnect & close
        └── client.test.ts           # SpecifyCli facade end-to-end against fake-specify.mjs

apps/speckit-rest/                   # Refactored consumer (depends on @speckit-studio/specify-cli: workspace:*)
├── package.json                     # Add @speckit-studio/specify-cli; remove tools/dump_cli.py from files & scripts
├── src/
│   ├── index.ts                     # Re-exports backward-compatible CLI symbols from @speckit-studio/specify-cli
│   ├── common/
│   │   ├── errors.ts                # Maps SpecifyCliError -> canonical HTTP envelope
│   │   ├── runner.ts                # Thin @Injectable() ProcessRunnerService delegating to @speckit-studio/specify-cli
│   │   └── types.ts                 # REST auth types + re-exports CLI types from @speckit-studio/specify-cli
│   └── modules/
│       ├── commands/                # Deletes cli-registry.ts & arg-builder.ts; consumes @speckit-studio/specify-cli
│       ├── groups/groups-init.service.ts  # Uses buildInitHereArgs / buildIntegrationInstallArgs / runProcess
│       ├── mcp/mcp-bridge.service.ts      # Thin NestJS OnApplicationShutdown wrapper around SpecifyMcpBridge
│       ├── meta/                    # Imports COMMANDS / EXCLUDED_* from @speckit-studio/specify-cli
│       └── sdd/                     # Re-exports SDD_COMMANDS/parseTasksMarkdown/buildTransientWorkflowYaml from @speckit-studio/specify-cli
└── test/                            # Keeps all HTTP/REST integration tests (adds SpecifyCliError HTTP envelope assertion)

package.json                         # Root scripts updated: dev pre-build, dump-cli, test:live
docs/                                # Update architecture & development docs referencing packages/specify-cli
```

**Structure Decision**: Sibling shared package `packages/specify-cli` (`@speckit-studio/specify-cli`) matching `packages/sandbox-sdk` and `packages/client`, consumed by `apps/speckit-rest` via pnpm workspace protocol (`workspace:*`).

## Complexity Tracking

No Constitution violations requiring exceptions. Extracting a dedicated workspace package for the `specify` CLI wrapper directly reflects the explicit user requirement and parallels the existing `packages/sandbox-sdk` package boundary.

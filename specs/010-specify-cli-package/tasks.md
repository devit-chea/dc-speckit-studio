---

description: "Actionable, dependency-ordered task list for extracting @speckit-studio/specify-cli"
---

# Tasks: Extract Specify CLI Wrapper Package (`@speckit-studio/specify-cli`)

**Input**: Design documents from `/specs/010-specify-cli-package/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/public-api.md`, `contracts/rest-integration.md`, `quickstart.md`

**Tests**: Required by Constitution Principle III (Test-First Verification) and Spec `FR-010` / `SC-001` / `SC-003`. Every story includes deterministic test tasks executed against local fixtures.

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) to enable independent implementation and verification.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) for story phases only
- Every task includes exact repository-relative file paths

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the `packages/specify-cli` workspace package skeleton matching `packages/sandbox-sdk` and `packages/client`.

- [X] T001 Create `packages/specify-cli/package.json` (`@speckit-studio/specify-cli`, pure ESM `"type": "module"`, zero runtime dependencies, `main`/`types`/`exports` pointing to `dist/index.js` and `dist/index.d.ts`, `build`/`typecheck`/`test`/`dump-cli`/`test:live` scripts) per `contracts/public-api.md`
- [X] T002 [P] Create `packages/specify-cli/tsconfig.json` and `packages/specify-cli/tsconfig.build.json` extending `../../tsconfig.base.json` with `NodeNext` ESM output to `dist/`
- [X] T003 [P] Create `packages/specify-cli/vitest.config.ts` and symlink `packages/specify-cli/LICENSE` -> `../../LICENSE`
- [X] T004 [P] Copy deterministic fake CLI fixture from `apps/speckit-rest/test/fixtures/fake-specify.mjs` into `packages/specify-cli/test/fixtures/fake-specify.mjs` so `packages/specify-cli` tests run standalone with zero dependency on `apps/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core types and structured error model shared across every module in `packages/specify-cli`.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 [P] Create core CLI domain types (`Risk`, `ParamType`, `Scope`, `ParamSpec`, `CommandSpec`, `Envelope`) in `packages/specify-cli/src/types.ts` implementing canonical field definitions from `data-model.md` (`CommandSpec.id`, `CommandSpec.cli`, `CommandSpec.method`, `CommandSpec.route`, `CommandSpec.scope`, `CommandSpec.risk`, `CommandSpec.json`, `CommandSpec.long`, `CommandSpec.confirm`, `CommandSpec.confirmUnless`, `CommandSpec.confirmWhen`, `CommandSpec.fixedArgs`, `ParamSpec.name`, `ParamSpec.flag`, `ParamSpec.type`, `ParamSpec.required`, `ParamSpec.multiple`, `ParamSpec.trust`, `Envelope.format`)
- [X] T006 [P] Create `SpecifyCliError` and `SpecifyCliErrorCode` in `packages/specify-cli/src/errors.ts` implementing canonical fields from `data-model.md` (`SpecifyCliError.code`, `SpecifyCliError.statusHint`, `SpecifyCliError.message`, `SpecifyCliError.details`)

**Checkpoint**: Foundation ready — User Story 1 implementation and tests can begin.

---

## Phase 3: User Story 1 - Reusable Specify CLI Wrapper Package (Priority: P1) 🎯 MVP

**Goal**: Deliver a complete, standalone, zero-dependency `@speckit-studio/specify-cli` package containing the 93-command registry, argument validator/builder, shell-free subprocess runner, output parsers, version checker, SDD helpers, `specify mcp` stdio bridge, and `SpecifyCli` facade.

**Independent Test**: Run `pnpm --filter @speckit-studio/specify-cli build && pnpm --filter @speckit-studio/specify-cli typecheck && pnpm --filter @speckit-studio/specify-cli test` standalone without building or starting `apps/speckit-rest`.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they fail before implementation (red-green-refactor).**

- [X] T007 [P] [US1] Port and adapt all 15 argument-validation tests into `packages/specify-cli/test/validate.test.ts` (asserting `SpecifyCliError` codes/statusHints and using `createRootPathChecker` without `ProjectRegistry`)
- [X] T008 [P] [US1] Write subprocess runner, env scrubbing, truncation, timeout, abort cancellation, and envelope unit tests in `packages/specify-cli/test/runner.test.ts`
- [X] T009 [P] [US1] Write Rich table, key-value blocks, and `parseTextOutput` unit tests in `packages/specify-cli/test/parsers.test.ts`
- [X] T010 [P] [US1] Write SemVer comparison and `checkSpecifyVersion` tests (against `fake-specify.mjs` and missing binary) in `packages/specify-cli/test/version.test.ts`
- [X] T011 [P] [US1] Write SDD helper tests (`SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `extractAssistantText`, `buildInitHereArgs`, `buildIntegrationInstallArgs`) in `packages/specify-cli/test/sdd.test.ts`
- [X] T012 [P] [US1] Write `SpecifyMcpBridge` tests (JSON-RPC 2.0 request/response, notification, invalid payload, duplicate id, timeout, process exit disconnect, and `close()`) in `packages/specify-cli/test/mcp-bridge.test.ts`
- [X] T013 [P] [US1] Write `SpecifyCli` facade end-to-end tests (`checkVersion`, `exec`, `runRaw`, `initHere`, `installIntegration`, `createMcpBridge`) against `fake-specify.mjs` in `packages/specify-cli/test/client.test.ts`

### Implementation for User Story 1

- [X] T014 [P] [US1] Extract core/global `specify` command specs (`init`, `check`, `version`, `self`, `status`, etc.) into `packages/specify-cli/src/registry/core.ts` adhering to `data-model.md` (`CommandSpec.id`, `CommandSpec.cli`, `CommandSpec.method`, `CommandSpec.route`, `CommandSpec.scope`, `CommandSpec.risk`, `CommandSpec.json`)
- [X] T015 [P] [US1] Extract `extension *` command specs into `packages/specify-cli/src/registry/extensions.ts`
- [X] T016 [P] [US1] Extract `preset *` and `bundle *` command specs into `packages/specify-cli/src/registry/presets-bundles.ts`
- [X] T017 [P] [US1] Extract `integration *` command specs into `packages/specify-cli/src/registry/integrations.ts`
- [X] T018 [P] [US1] Extract `workflow *` and `workflow step *` command specs into `packages/specify-cli/src/registry/workflows.ts`
- [X] T019 [US1] Compose `COMMANDS` (exact 93-command canonical order), `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, and `findCommand` in `packages/specify-cli/src/registry/index.ts` (depends on T014–T018)
- [X] T020 [P] [US1] Implement `parseRichTable`, `parseKeyValueBlocks`, and `parseTextOutput` in `packages/specify-cli/src/parsers.ts`
- [X] T021 [P] [US1] Implement `buildArgs`, `toBool`, `RESERVED_KEYS`, `BuildContext` (`isPathAllowed`), and symlink-safe `createRootPathChecker` in `packages/specify-cli/src/arg-builder.ts` enforcing all constraints from `data-model.md` (`ParamSpec.name`, `ParamSpec.flag`, `ParamSpec.type`, `ParamSpec.required`, `ParamSpec.multiple`, `ParamSpec.trust`, `SpecifyCliError.code`, `SpecifyCliError.statusHint`)
- [X] T022 [US1] Implement `stripAnsi`, configurable `childEnv`, shell-free `runProcess`, `toEnvelope`, and `statusFor` in `packages/specify-cli/src/runner.ts` enforcing `data-model.md` (`RunOptions.timeoutMs`, `RunOptions.maxOutputBytes`, `RunResult.truncated`, `Envelope.format`) (depends on T020)
- [X] T023 [P] [US1] Implement `parseSemver`, `isVersionAtLeast`, and `checkSpecifyVersion` in `packages/specify-cli/src/version.ts` (depends on T022)
- [X] T024 [P] [US1] Implement `SDD_COMMANDS`, `FEATURE_RE`, `COMMAND_NAME_RE`, `SIMPLE_ID_RE`, `TaskItem`, `TasksSummary`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `extractAssistantText`, `buildInitHereArgs`, and `buildIntegrationInstallArgs` in `packages/specify-cli/src/sdd.ts` adhering to `data-model.md` (`TaskItem.line`, `TaskItem.done`, `TasksSummary.total`)
- [X] T025 [P] [US1] Implement `SpecifyMcpBridge` (`send`, `close`, lazy `specify mcp` spawn, timeout & disconnect cleanup) in `packages/specify-cli/src/mcp-bridge.ts` (depends on T022)
- [X] T026 [US1] Implement high-level `SpecifyCli` facade class in `packages/specify-cli/src/client.ts` per `contracts/public-api.md` (depends on T019, T021, T022, T023, T024, T025)
- [X] T027 [US1] Create barrel exports in `packages/specify-cli/src/index.ts` exposing every symbol documented in `contracts/public-api.md` (depends on T019–T026)
- [X] T028 [US1] Run `pnpm install && pnpm --filter @speckit-studio/specify-cli build && pnpm --filter @speckit-studio/specify-cli typecheck && pnpm --filter @speckit-studio/specify-cli test` and confirm all US1 tests pass standalone

**Checkpoint**: `@speckit-studio/specify-cli` is complete, built, typechecked, and green standalone (MVP).

---

## Phase 4: User Story 2 - Seamless REST Server Consumption with Zero API Regression (Priority: P1)

**Goal**: Rewire `apps/speckit-rest` to consume `@speckit-studio/specify-cli` for every `specify` CLI wrapper concern, remove duplicated code, map `SpecifyCliError` directly to canonical HTTP envelopes, and preserve 100% HTTP `/v1/*` and public export parity.

**Independent Test**: Run `pnpm --filter speckit-rest build && pnpm --filter speckit-rest test && pnpm --filter speckit-mcp test` and confirm 100% of existing REST and MCP tests pass with zero weakened assertions.

### Tests for User Story 2 ⚠️

- [X] T029 [US2] Add HTTP error-envelope test in `apps/speckit-rest/test/nest-bootstrap.test.ts` verifying `SpecifyCliError` (`invalid_request` 400, `trust_disabled` 403, `path_not_allowed` 403) maps cleanly through `ApiExceptionFilter` and backward-compatible CLI re-exports resolve from `apps/speckit-rest/src/index.ts`

### Implementation for User Story 2

- [X] T030 [US2] Add `"@speckit-studio/specify-cli": "workspace:*"` to `apps/speckit-rest/package.json` dependencies and run `pnpm install`
- [X] T031 [P] [US2] Update `apps/speckit-rest/src/common/errors.ts` (`formatErrorResponse`) to map `SpecifyCliError` directly to `{ ok: false, error: { code, message, details? } }` with HTTP status `err.statusHint` per `contracts/rest-integration.md`
- [X] T032 [P] [US2] Update `apps/speckit-rest/src/common/types.ts` to keep REST auth types (`TokenScope`, `ScopedToken`, `AuthContext`) and re-export `Risk`, `ParamType`, `ParamSpec`, `Scope`, `CommandSpec`, `Envelope` from `@speckit-studio/specify-cli`
- [X] T033 [P] [US2] Simplify `apps/speckit-rest/src/common/runner.ts` into a thin `@Injectable() ProcessRunnerService` wrapping and re-exporting `runProcess`, `childEnv`, `stripAnsi`, `toEnvelope`, `statusFor`, `RunOptions`, `RunResult` from `@speckit-studio/specify-cli`
- [X] T034 [P] [US2] Simplify `apps/speckit-rest/src/modules/mcp/mcp-bridge.service.ts` into a thin NestJS `OnApplicationShutdown` wrapper delegating `send()` and `close()` to `SpecifyMcpBridge` from `@speckit-studio/specify-cli`
- [X] T035 [P] [US2] Update `apps/speckit-rest/src/modules/commands/command-executor.service.ts` and `apps/speckit-rest/src/modules/commands/commands.module.ts` to import `COMMANDS`, `buildArgs`, `toBool`, `runProcess`, `childEnv`, `toEnvelope`, `statusFor` from `@speckit-studio/specify-cli` (passing `isPathAllowed: (p) => this.projects.isInsideRoots(p)`)
- [X] T036 [P] [US2] Update `apps/speckit-rest/src/modules/groups/groups-init.service.ts` to use `buildInitHereArgs`, `buildIntegrationInstallArgs`, `runProcess`, and `childEnv` from `@speckit-studio/specify-cli`
- [X] T037 [P] [US2] Update `apps/speckit-rest/src/modules/sdd/sdd-parsers.ts` (and `sdd-commands.service.ts`, `sdd-files.service.ts`, `sdd-sessions.service.ts`) to re-export/import `SDD_COMMANDS`, `FEATURE_RE`, `COMMAND_NAME_RE`, `SIMPLE_ID_RE`, `TaskItem`, `TasksSummary`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`, `extractAssistantText`, and `toBool` from `@speckit-studio/specify-cli`
- [X] T038 [P] [US2] Update `apps/speckit-rest/src/modules/meta/meta.controller.ts`, `apps/speckit-rest/src/modules/meta/openapi.ts`, `apps/speckit-rest/src/modules/meta/openapi-paths.ts`, `apps/speckit-rest/src/app.module.ts`, and `apps/speckit-rest/src/modules/verify/verify.service.ts` to import `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, `checkSpecifyVersion`, and `toBool` from `@speckit-studio/specify-cli`
- [X] T039 [US2] Update `apps/speckit-rest/src/index.ts` to re-export all backward-compatible CLI symbols (`parseRichTable`, `parseKeyValueBlocks`, `parseTextOutput`, `isVersionAtLeast`, `checkSpecifyVersion`, `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS`, `CommandSpec`, `ParamSpec`, `Envelope`, `SDD_COMMANDS`, `parseTasksMarkdown`, `buildTransientWorkflowYaml`) from `@speckit-studio/specify-cli` and update `apps/speckit-rest/test/advanced.test.ts` import paths (depends on T031–T038)
- [X] T040 [US2] Delete duplicated files from `apps/speckit-rest`: `apps/speckit-rest/src/common/parsers.ts`, `apps/speckit-rest/src/common/specify-version.ts`, `apps/speckit-rest/src/modules/commands/cli-registry.ts`, `apps/speckit-rest/src/modules/commands/arg-builder.ts`, and `apps/speckit-rest/test/validate.test.ts` (covered verbatim in `packages/specify-cli/test/validate.test.ts`) (depends on T039)
- [X] T041 [US2] Run `pnpm --filter speckit-rest build && pnpm --filter speckit-rest typecheck && pnpm --filter speckit-rest test && pnpm --filter speckit-mcp test` to verify zero HTTP or MCP regressions

**Checkpoint**: User Stories 1 and 2 are both green — zero duplication in `apps/speckit-rest` and zero API/test regressions.

---

## Phase 5: User Story 3 - Self-Contained CLI Drift Detection and Package Verification (Priority: P2)

**Goal**: Move CLI tree snapshot, dump script, and drift detection tests into `packages/specify-cli`, and wire workspace root scripts so snapshot updates and live drift checks target `@speckit-studio/specify-cli`.

**Independent Test**: Run `pnpm --filter @speckit-studio/specify-cli test` and confirm `test/drift.test.ts` verifies all 93 commands against `packages/specify-cli/tools/cli-tree.json` in `< 2s` offline, and root `pnpm dump-cli` / `pnpm test:live` resolve cleanly.

### Implementation & Tests for User Story 3

- [X] T042 [P] [US3] Move `apps/speckit-rest/tools/cli-tree.json` and `apps/speckit-rest/tools/dump_cli.py` to `packages/specify-cli/tools/cli-tree.json` and `packages/specify-cli/tools/dump_cli.py`
- [X] T043 [P] [US3] Move `apps/speckit-rest/test/drift.test.ts` to `packages/specify-cli/test/drift.test.ts` importing `COMMANDS`, `EXCLUDED_COMMANDS`, `EXCLUDED_OPTIONS` from `../src/index.js` and reading `../tools/cli-tree.json` + `../tools/dump_cli.py` (preserving all 4 test cases including opt-in live `SPECIFY_PYTHON` test)
- [X] T044 [US3] Remove obsolete `tools/dump_cli.py` from `apps/speckit-rest/package.json` (`files`, `dump-cli`, `test:live` scripts) and delete empty `apps/speckit-rest/tools/` directory (depends on T042, T043)
- [X] T045 [US3] Update monorepo root `package.json` scripts: add `--filter @speckit-studio/specify-cli` to `dev` pre-build chain, and point `dump-cli` and `test:live` to `pnpm --filter @speckit-studio/specify-cli ...` (depends on T042, T043)
- [X] T046 [US3] Run `pnpm --filter @speckit-studio/specify-cli test` and verify `test/drift.test.ts` passes offline in `< 2s`

**Checkpoint**: All 3 user stories are complete and independently verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, ESM/zero-dependency verification, and full monorepo `quickstart.md` validation.

- [X] T047 [P] Create `packages/specify-cli/README.md` documenting purpose, exports, `SpecifyCli` usage, security guarantees (`shell: false`, path confinement, env scrubbing), and CLI drift refresh commands
- [X] T048 [P] Update `apps/speckit-rest/README.md`, `docs/development.md`, and root `README.md` (if referencing `tools/cli-tree.json` or `speckit-rest` CLI wrapper internals) to document `packages/specify-cli` (`@speckit-studio/specify-cli`)
- [X] T049 Run full `specs/010-specify-cli-package/quickstart.md` verification: clean `packages/specify-cli/dist` & `apps/speckit-rest/dist`, run `pnpm build && pnpm typecheck && pnpm test`, verify zero CJS artifacts in `packages/specify-cli/dist/` and `apps/speckit-rest/dist/`, and verify zero runtime dependencies in `packages/specify-cli/package.json`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1; blocks all user stories.
- **Phase 3 (US1 - P1 MVP)**: Depends on Phase 2; delivers complete standalone `@speckit-studio/specify-cli`.
- **Phase 4 (US2 - P1)**: Depends on US1 (`T028`) because `apps/speckit-rest` consumes the built `@speckit-studio/specify-cli` workspace package.
- **Phase 5 (US3 - P2)**: Depends on US1 (`T019`, `T027`); can run in parallel with US2 or immediately after US2.
- **Phase 6 (Polish)**: Depends on US1, US2, and US3 completion.

### Parallel Opportunities

- **Phase 1**: `T002`, `T003`, `T004` run in parallel after `T001`.
- **Phase 2**: `T005` and `T006` run in parallel.
- **Phase 3 (US1)**:
  - All 7 test files (`T007`–`T013`) can be authored in parallel.
  - All 5 registry modules (`T014`–`T018`), `parsers.ts` (`T020`), `arg-builder.ts` (`T021`), and `sdd.ts` (`T024`) can be authored in parallel.
  - `version.ts` (`T023`) and `mcp-bridge.ts` (`T025`) can be authored in parallel once `runner.ts` (`T022`) is ready.
- **Phase 4 (US2)**: Adapter updates `T031`–`T038` touch disjoint files in `apps/speckit-rest/src/` and can be executed in parallel once `T030` installs the workspace dependency.
- **Phase 5 (US3)**: `T042` and `T043` run in parallel.
- **Phase 6**: `T047` and `T048` run in parallel before final verification `T049`.

---

## Parallel Example: User Story 1

```bash
# Write all US1 test suites in parallel (TDD red step):
T007 packages/specify-cli/test/validate.test.ts
T008 packages/specify-cli/test/runner.test.ts
T009 packages/specify-cli/test/parsers.test.ts
T010 packages/specify-cli/test/version.test.ts
T011 packages/specify-cli/test/sdd.test.ts
T012 packages/specify-cli/test/mcp-bridge.test.ts
T013 packages/specify-cli/test/client.test.ts

# Split the 93-command registry into modular files in parallel:
T014 packages/specify-cli/src/registry/core.ts
T015 packages/specify-cli/src/registry/extensions.ts
T016 packages/specify-cli/src/registry/presets-bundles.ts
T017 packages/specify-cli/src/registry/integrations.ts
T018 packages/specify-cli/src/registry/workflows.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (User Story 1) and validate `packages/specify-cli` standalone (`build`, `typecheck`, `test`).
3. At this checkpoint, `@speckit-studio/specify-cli` is already a usable, fully tested standalone workspace package.

### Full Incremental Delivery

4. Complete Phase 4 (User Story 2) — switch `apps/speckit-rest` over to `@speckit-studio/specify-cli`, remove duplicated files, and verify 100% REST & MCP test parity.
5. Complete Phase 5 (User Story 3) — move CLI tree snapshot, dump utility, and drift tests to `packages/specify-cli` and update root workspace scripts.
6. Complete Phase 6 (Polish) — update READMEs/docs and run full monorepo `quickstart.md` verification.

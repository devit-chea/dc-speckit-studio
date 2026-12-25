---

description: "Actionable, dependency-ordered task list for Domain-Scoped ERD Code View"
---

# Tasks: Domain-Scoped ERD Code View

**Input**: Design documents from `/specs/024-erd-code-domain-scope/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/erd-export-contract.md`, `quickstart.md`

**Tests**: Required by Constitution Principle III (Test-First Verification — write tests to fail before implementation, red-green-refactor).

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) to enable independent implementation and verification of each slice.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) — used only in user story phases
- Exact repository-relative file paths are included in every task

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm the existing ERD backend and web test suites pass cleanly before making changes.

- [X] T001 Run baseline ERD backend and web tests (`pnpm --filter speckit-erd test` and `pnpm --filter speckit-web test -- src/components/erd/__tests__`) to verify a clean starting state across `apps/speckit-erd/test/` and `apps/speckit-web/src/components/erd/__tests__/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core projection utilities and async diagram-load ordering guard required by all user stories.

**⚠️ CRITICAL**: Complete this phase before beginning any user story implementation.

### Foundational Tests (Write FIRST — ensure FAIL before implementation)

- [X] T002 [P] Write failing unit tests for backend schema projection (`projectSchemaDocument`) and filename slug sanitization (`sanitizeScopeSlug`) covering single-domain, multi-domain, custom, empty, `all`-mode, cross-domain FK omission, and enum type-reference matching (including array `[]` and `namespace.enum` forms) in `apps/speckit-erd/test/erd-scoped-export.test.ts`
- [X] T003 [P] Write failing unit tests for client projection and scope helpers (`projectSchemaForDiagram`, `sanitizeScopeSlug`, `formatScopedExportFilename`, `describeCodeScope`) in `apps/speckit-web/src/components/erd/__tests__/erd-code-view.test.tsx`

### Foundational Implementation

- [X] T004 [P] Create pure backend schema projection and sanitized filename slug module (`projectSchemaDocument`, `sanitizeScopeSlug`) implementing `SchemaScopeFilter.diagram`, `SchemaScopeFilter.domainId`, `ScopedSchemaProjection.tables`, `ScopedSchemaProjection.relationships`, `ScopedSchemaProjection.enums`, `ScopedSchemaProjection.domains`, and `ScopedSchemaProjection.namespaces` per `specs/024-erd-code-domain-scope/data-model.md` in `apps/speckit-erd/src/modules/erd/codecs/schema-projection.ts`
- [X] T005 [P] Add matching client-side projection, slug, filename, and scope description helpers (`projectSchemaForDiagram`, `sanitizeScopeSlug`, `formatScopedExportFilename`, `describeCodeScope`) implementing `ScopedSchemaProjection.tables`, `ScopedSchemaProjection.relationships`, `ScopedSchemaProjection.enums`, `ScopedSchemaProjection.domains`, and `ScopedSchemaProjection.namespaces` per `specs/024-erd-code-domain-scope/data-model.md` in `apps/speckit-web/src/components/erd/erd-code-utils.ts`
- [X] T006 [P] Add a monotonic sequence guard (`loadDiagramSeqRef`) in `loadDiagram` so rapid header-top diagram switches never allow a stale response to overwrite the latest selected diagram in `apps/speckit-web/src/components/erd/use-erd-workspace.ts`

**Checkpoint**: Foundational projection helpers and diagram-switch sequence guard are green; user story implementation can proceed.

---

## Phase 3: User Story 1 - Domain-Scoped Code Rendering Following the Header-Top Selector (Priority: P1) 🎯 MVP

**Goal**: Make Code view default to and live-update with the active header-top domain/sub-diagram across all 5 formats (SQL DDL, DBML, JSON, Markdown, Draw.io XML), with an explicit optional toggle to view Full Project and accurate empty-domain handling.

**Independent Test**: Open a multi-domain ERD project (`Identity` + `Billing` + `All Domains`), select `Billing` in the header-top selector, open Code view, and verify all 5 formats render only `Billing` tables, intra-`Billing` FKs, and enums referenced by `Billing` columns; switch the header-top selector to `Identity`, an empty domain, and `All Domains` while staying in Code view and verify immediate accurate updates; verify temporary `"Full Project"` toggle resets when picking another domain in the header-top selector.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T009–T012.**

- [X] T007 [P] [US1] Add HTTP integration tests for `GET /v1/erd/projects/:projectId/export` covering `diagramId` and `domainId` scoping across all 5 formats (`sql`, `dbml`, `markdown`, `json`, `drawio`), empty diagram non-fallback (including Draw.io XML with 0 table cells), `all`-mode full export, and `404` for nonexistent `diagramId` in `apps/speckit-erd/test/erd-scoped-export.test.ts`
- [X] T008 [P] [US1] Add component tests for `ErdCodeView` covering default `"diagram"` scope rendering, live re-render when `activeDiagram` changes (resetting any temporary `"Full Project"` override), `all`-mode full schema, empty subset domain empty state (0 tables, no full-project leak), stale async export rejection, and read-only scoped viewing in `apps/speckit-web/src/components/erd/__tests__/erd-code-view.test.tsx`

### Implementation for User Story 1

- [X] T009 [P] [US1] Fix `exportToDrawioXml` so an explicitly supplied empty `diagram` (`diagram.nodes.length === 0`) renders 0 table shapes instead of falling back to `schema.tables` in `apps/speckit-erd/src/modules/erd/codecs/drawio-exporter.ts`
- [X] T010 [US1] Update `ErdSchemaService.getSchema` and `ErdSchemaService.exportSchema` to resolve `diagramId`/`domainId` via `projectSchemaDocument` across all 5 formats (`sql`, `dbml`, `markdown`, `json`, `drawio`) and return scoped filenames per `specs/024-erd-code-domain-scope/contracts/erd-export-contract.md` in `apps/speckit-erd/src/modules/erd/erd-schema.service.ts` (depends on T004, T009)
- [X] T011 [P] [US1] Update OpenAPI entry for `/v1/erd/projects/{projectId}/export` from `post` to `get` and document `format`, `domainId`, and `diagramId` query parameters and scoped response contract in `apps/speckit-erd/src/modules/meta/openapi.ts`
- [X] T012 [US1] Update `ErdCodeView` to initialize `CodeViewScopeState.scope` to `"diagram"`, reset scope/symbol/search state when `activeDiagram?.id` changes, compute `CodeViewScopeState.effectiveScope` and `CodeViewScopeState.isScopedToSubset`, render zero-flash `projectSchemaForDiagram` preview, validate `diagramId` and `diagramUpdatedAt` on `CodeViewScopeState.serverOutput` (all fields per `specs/024-erd-code-domain-scope/data-model.md`), render the subset scope toggle (`<diagram.name>` vs `Full Project`), and show an explicit empty-domain `<EmptyState>` (with optional `"View Full Project"` action) when a subset has 0 tables in `apps/speckit-web/src/components/erd/erd-code-view.tsx` (depends on T005, T006, T010)

**Checkpoint**: User Story 1 (MVP) is complete and independently verifiable across backend API and Code view UI.

---

## Phase 4: User Story 2 - Synchronized Code Outline, Search, Copy, and Download (Priority: P1)

**Goal**: Ensure Symbol Outline, Find-in-file search, breadcrumb scope indicator, Copy, and Download operate strictly on the currently rendered domain-scoped code with domain-identifying filenames.

**Independent Test**: Select a single domain in the header-top selector, open Code view, verify the breadcrumb displays the active domain/view name and table count, verify Symbol Outline lists only that domain's tables/enums/relationships and jumps to the right line/table on click, verify Find-in-file searches only the scoped code and recalculates on domain switch, and verify Copy and Download emit exact scoped code with a `<project>-<scope>.<ext>` filename.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T015.**

- [X] T013 [P] [US2] Add export filename contract tests verifying scoped filenames (`${projectId}-${scopeSlug}.<ext>`) vs full-project filenames (`${projectId}.<ext>`) and sanitized fallback slugs for non-ASCII/punctuation diagram names across all 5 formats in `apps/speckit-erd/test/erd-scoped-export.test.ts`
- [X] T014 [P] [US2] Add `ErdCodeView` tests verifying Symbol Outline counts/entries reflect only `scopedSchema`, Find-in-file recalculates against scoped code when switching diagrams, breadcrumb displays active scope badge (`describeCodeScope`), and Copy/Download emit scoped code and scoped filename in `apps/speckit-web/src/components/erd/__tests__/erd-code-view.test.tsx`

### Implementation for User Story 2

- [X] T015 [US2] Synchronize `ErdCodeView` Symbol Outline (`extractCodeSymbols` against `scopedSchema`), Find-in-file active-match reset on `activeDiagram?.id` and `effectiveScope` changes, breadcrumb scope `<Badge>` via `describeCodeScope`, and scoped Copy/Download filename fallback via `formatScopedExportFilename` in `apps/speckit-web/src/components/erd/erd-code-view.tsx` (depends on T012)

**Checkpoint**: User Stories 1 and 2 are complete and independently testable.

---

## Phase 5: User Story 3 - Seamless View Switching & Safe Editing Under Domain Scope (Priority: P2)

**Goal**: Preserve the header-top domain selection when switching between Diagram view and Code view, restrict partial-scope Code Edit mode to safe non-destructive merge semantics (preventing accidental deletion of unselected domains), and prompt before discarding unsaved code edits on header-top domain switch.

**Independent Test**: Select a single domain in Diagram view, switch to Code view and back to Diagram view confirming selection persists; enter Code Edit mode while scoped to a subset domain and verify `Replace Schema` is unavailable (`Merge Changes` enforced with `"Switch to Full Project"` escape hatch) and applying a merge leaves unselected domains intact; make an unsaved edit in Code Edit mode and change the header-top or catalog diagram selector, confirming a confirmation dialog guards against discarding unsaved edits.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T018–T019.**

- [X] T016 [P] [US3] Add `ErdCodeView` tests verifying partial-scope Edit mode enforces `CodeViewScopeState.effectiveApplyMode = "merge"` (blocking `"replace"` and showing `"Switch to Full Project"` option), Full Project Edit mode retains `"replace"` option, and `onDirtyChange` fires accurately when edits are made or discarded in `apps/speckit-web/src/components/erd/__tests__/erd-code-view.test.tsx`
- [X] T017 [P] [US3] Add workspace navigation tests verifying Canvas ↔ Code view switching preserves the active header-top diagram and that switching diagrams via `ErdTopBar` or `ErdCatalogRail` while `isCodeDirty` is true opens the unsaved-edits confirmation dialog before switching in `apps/speckit-web/src/components/erd/__tests__/erd-navigation.test.tsx`

### Implementation for User Story 3

- [X] T018 [US3] Update `ErdCodeView` Edit mode to compute `CodeViewScopeState.effectiveApplyMode` from `CodeViewScopeState.isScopedToSubset` (per `specs/024-erd-code-domain-scope/data-model.md`), force `"merge"` at both UI and `previewErdImport`/`applyErdImport` call sites while scoped to a subset, render a clear scoped-merge indicator with a `"Switch to Full Project"` button, and add optional `onDirtyChange?: (isDirty: boolean) => void` notification (per `specs/024-erd-code-domain-scope/contracts/erd-export-contract.md`) in `apps/speckit-web/src/components/erd/erd-code-view.tsx` (depends on T012)
- [X] T019 [US3] Track `isCodeDirty` and `CodeViewScopeState.pendingDiagramSwitchId` (per `specs/024-erd-code-domain-scope/data-model.md`) in `ErdProjectWorkspace` to guard `ErdTopBar` and `ErdCatalogRail` diagram switches with an Astryx `<Dialog>` ("Keep Editing" / "Discard & Switch") when unsaved Code edits exist in `apps/speckit-web/src/components/erd/erd-page.tsx` (depends on T018)

**Checkpoint**: All three user stories (US1, US2, US3) are complete and independently verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Verify cross-component consistency and run the full repository verification ladder.

- [X] T020 [P] Verify `ErdExportDialog` diagram-scoped export preview and download align cleanly with the updated scoped `GET /export?diagramId=...` endpoint (adding a focused assertion if needed) in `apps/speckit-web/src/components/erd/erd-dialogs.tsx`
- [X] T021 Run the full workspace verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`) and execute the validation checks documented in `specs/024-erd-code-domain-scope/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user story phases (`US1`, `US2`, `US3`).
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2 completion.
- **Phase 4 (US2 — P1)**: Depends on US1 (`T012`) for `ErdCodeView` state wiring; backend filename tests (`T013`) can run in parallel once `T010` completes.
- **Phase 5 (US3 — P2)**: Depends on US1 (`T012`) for `CodeViewScopeState.isScopedToSubset`; independent of US2 (`T015`).
- **Phase 6 (Polish)**: Depends on all desired user stories (`US1`–`US3`) being complete.

### User Story Dependencies

- **US1 (P1)**: Depends only on Phase 2 Foundational. Delivers full MVP parity between Diagram view and Code view across all 5 formats.
- **US2 (P1)**: Builds on US1's scoped `ErdCodeView` (`T012`) to lock in outline, search, breadcrumb badge, and copy/download parity.
- **US3 (P2)**: Builds on US1's `isScopedToSubset` (`T012`) to harden partial-scope Edit mode and add the unsaved-edits diagram-switch dialog in `erd-page.tsx`.

### Parallel Opportunities

- **Phase 2**: `T002` + `T003` (failing tests in parallel), then `T004` + `T005` + `T006` (three distinct files in parallel).
- **Phase 3 (US1)**: `T007` + `T008` (backend + frontend failing tests in parallel); `T009` + `T011` (Draw.io fix + OpenAPI update in parallel).
- **Phase 4 (US2)**: `T013` + `T014` (backend + frontend failing tests in parallel).
- **Phase 5 (US3)**: `T016` + `T017` (Code view + navigation failing tests in parallel).

---

## Parallel Example: User Story 1

```bash
# Write failing US1 tests in parallel:
Task T007: Backend export integration tests in apps/speckit-erd/test/erd-scoped-export.test.ts
Task T008: Frontend ErdCodeView domain-scope tests in apps/speckit-web/src/components/erd/__tests__/erd-code-view.test.tsx

# Implement independent backend fixes in parallel:
Task T009: Fix empty-diagram non-fallback in apps/speckit-erd/src/modules/erd/codecs/drawio-exporter.ts
Task T011: Update OpenAPI export contract in apps/speckit-erd/src/modules/meta/openapi.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete **Phase 1 (Setup)** and **Phase 2 (Foundational)** (`T001`–`T006`).
2. Complete **Phase 3 (US1)** (`T007`–`T012`).
3. **STOP & VALIDATE**: Run backend (`speckit-erd`) and web (`erd-code-view`) tests to verify header-top domain parity across all 5 formats.

### Incremental Delivery

1. **MVP**: Phase 1 + Phase 2 + Phase 3 (US1) → Code view renders by selected header-top domain across all formats.
2. **Increment 2**: Phase 4 (US2) → Outline, Find-in-file, scope badge, Copy, and Download are 100% synchronized with scoped code.
3. **Increment 3**: Phase 5 (US3) → Safe merge-only editing under subset scope and unsaved-edit switch confirmation guard.
4. **Final Gate**: Phase 6 (Polish) → `ErdExportDialog` check + full `pnpm typecheck && pnpm build && pnpm test`.

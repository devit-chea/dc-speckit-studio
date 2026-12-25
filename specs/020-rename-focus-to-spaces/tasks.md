# Tasks: Rename Focus to Spaces

**Input**: Design documents from `/specs/020-rename-focus-to-spaces/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/ui-and-routes.md`, `quickstart.md`

**Tests**: Required by Spec Kit Studio Constitution Principle III (Test-First Verification, red-green-refactor). Write and run failing tests before implementation in each story phase.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`, `US4`)
- Exact repository-relative file paths included in every task

---

## Phase 1: Setup (Baseline Verification)

**Purpose**: Confirm a clean green baseline before moving files or modifying behavior.

- [X] T001 Verify baseline web tests and typecheck pass in `apps/speckit-web` (`pnpm --filter speckit-web test && pnpm --filter speckit-web typecheck`)

---

## Phase 2: Foundational (Spaces Module & Component Rename)

**Purpose**: Establish the renamed `spaces/` component directory and internal module names that all user story phases build upon.

**⚠️ CRITICAL**: Complete this phase before starting User Story phases so all paths and imports target the final module layout.

- [X] T002 Move `apps/speckit-web/src/components/focus/` to `apps/speckit-web/src/components/spaces/` and rename focus-named files (`focus-docs.ts` → `spaces-docs.ts`, `focus-assistant.tsx` → `spaces-assistant.tsx`, `focus-top-bar.tsx` → `spaces-top-bar.tsx`, `use-focus-workspace.ts` → `use-spaces-workspace.ts`, `shared-feature-focus-page.tsx` → `shared-feature-spaces-page.tsx`, `shared-focus-sidebar.tsx` → `shared-spaces-sidebar.tsx`, `shared-focus-top-bar.tsx` → `shared-spaces-top-bar.tsx`, `__tests__/shared-feature-focus-page.test.tsx` → `__tests__/shared-feature-spaces-page.test.tsx`) and `apps/speckit-web/src/components/project-focus-page.tsx` → `apps/speckit-web/src/components/project-spaces-page.tsx`
- [X] T003 Update exported component/hook symbol names and internal relative imports across `apps/speckit-web/src/components/spaces/` (`spaces-docs.ts`, `spaces-assistant.tsx`, `spaces-top-bar.tsx`, `use-spaces-workspace.ts`, `document-canvas.tsx`, `document-navigator.tsx`, `use-open-documents.ts`, `shared-spaces-sidebar.tsx`, `shared-spaces-top-bar.tsx`, `shared-feature-spaces-page.tsx`) and `apps/speckit-web/src/components/project-spaces-page.tsx` (preserving `ASSISTANT_PANEL.autoSaveId = "focus-assistant-panel"` with an explanatory comment per `research.md` §4)

**Checkpoint**: Spaces module layout is in place — user story work can now proceed.

---

## Phase 3: User Story 1 - Consistent "Spaces" Terminology Across All Entry Points and Workspace Chrome (Priority: P1) 🎯 MVP

**Goal**: Replace every user-facing label, menu item, button, helper message, browser tab title, and accessible landmark for the document workspace (and its shared read-only view) from "Focus" / "Focus Workspace" to **Spaces** / **Shared spaces**.

**Independent Test**: Render and inspect `SpacesTopBar`, `SharedFeatureSpacesPage`, `ProjectNavItem`, `GroupNavItem`, `Groups` panels, `CommandPalette`, `SpecsEditorPanel`, `WorkspaceDetail`, and `App` tab titles to verify every visible and accessible label uses "Spaces" with zero leftover "Focus Workspace" or "Focus mode" copy.

### Tests for User Story 1 ⚠️

> **NOTE: Write/update these tests FIRST and verify they FAIL before updating the UI copy**

- [X] T004 [P] [US1] Update tests in `apps/speckit-web/src/components/spaces/__tests__/feature-share-dialog.test.tsx` and `apps/speckit-web/src/components/spaces/__tests__/shared-feature-spaces-page.test.tsx` to import `SpacesTopBar` / `SharedFeatureSpacesPage` and assert `"Spaces toolbar"`, `"Spaces workspace"`, `"Feature in Spaces"`, `"Shared spaces toolbar"`, and `"Shared spaces workspace"` labels
- [X] T005 [P] [US1] Update tests in `apps/speckit-web/src/components/shell/project-nav-item.test.tsx`, `apps/speckit-web/src/components/shell/collapsible-nav-tree-section.test.tsx`, and `apps/speckit-web/src/components/groups/groups-ui.test.tsx` to pass `onOpenSpaces` / `onOpenMemberSpaces` props and assert `"Open in Spaces"` menu labels and `"Spaces"` group helper text

### Implementation for User Story 1

- [X] T006 [P] [US1] Update visible and accessible workspace chrome labels (`"Spaces toolbar"`, `"Spaces workspace"`, `"Feature in Spaces"`, `"Spaces: <id>"`, `"Shared spaces toolbar"`, `"Shared spaces workspace"`) in `apps/speckit-web/src/components/spaces/spaces-top-bar.tsx`, `apps/speckit-web/src/components/spaces/shared-spaces-top-bar.tsx`, and `apps/speckit-web/src/components/project-spaces-page.tsx` per `contracts/ui-and-routes.md` §2
- [X] T007 [P] [US1] Rename `onOpenFocus` callbacks to `onOpenSpaces` / `onOpenGroupSpaces` / `onOpenMemberSpaces` and update menu labels (`"Open in Spaces"`) and helper guidance (`"Spaces"`) in `apps/speckit-web/src/components/shell/project-nav-item.tsx`, `apps/speckit-web/src/components/shell/app-side-nav.tsx`, `apps/speckit-web/src/components/groups/group-nav-item.tsx`, `apps/speckit-web/src/components/groups/group-page.tsx`, `apps/speckit-web/src/components/groups/group-members-panel.tsx`, and `apps/speckit-web/src/components/groups/create-group-dialog.tsx`
- [X] T008 [P] [US1] Update launch buttons, command palette item (`id: "nav:spaces"`, `"Open Spaces"`), and `CommandPaletteProps.page` (per `data-model.md` `CommandPaletteProps.page`) in `apps/speckit-web/src/components/command-palette.tsx`, `apps/speckit-web/src/components/specs-editor-panel.tsx`, `apps/speckit-web/src/components/workspaces/workspace-detail.tsx`, `apps/speckit-web/src/components/workspaces/workspaces-page.tsx`, and `apps/speckit-web/src/components/project-page.tsx`
- [X] T009 [US1] Wire `ProjectSpacesPage`, `SharedFeatureSpacesPage`, `onOpenSpaces` / `onOpenGroupSpaces` props, and updated browser tab titles (`<project> · Spaces — Spec Kit Studio` and `<group> · Spaces — Spec Kit Studio`) in `apps/speckit-web/src/app.tsx` (depends on T006, T007, T008)

**Checkpoint**: User Story 1 is independently functional and all US1 unit tests pass.

---

## Phase 4: User Story 2 - Updated Navigation Addresses with Seamless Legacy Bookmark Compatibility (Priority: P2)

**Goal**: Move canonical project and group document workspace URLs to `#/projects/<id>/spaces` and `#/groups/<id>/spaces` while keeping legacy `#/.../focus` bookmarks working seamlessly and normalizing them in place via `history.replaceState` without Back-button loops or auth regressions.

**Independent Test**: Run `routes.test.ts`, `use-session-url-sync.test.tsx`, and `shared-feature-spaces-page.test.tsx` to verify canonical `/spaces` round-trips, legacy `/focus` parsing with full document queries, `resolveCanonicalHash` normalization, unchanged `/share/<token>` links, and auth bypass confinement.

### Tests for User Story 2 ⚠️

> **NOTE: Write/update these tests FIRST and verify they FAIL before updating routing**

- [X] T010 [P] [US2] Add unit tests in `apps/speckit-web/src/routes.test.ts` for `buildSpacesHash`, `buildGroupSpacesHash`, canonical `#/projects/<id>/spaces` & `#/groups/<id>/spaces` parsing, legacy `#/projects/<id>/focus` & `#/groups/<id>/focus` parsing with full `WorkspaceDoc` queries, `resolveCanonicalHash` normalization output (`null` for canonical routes, canonical `#/.../spaces` for legacy `/focus`), and unchanged `#/share/<token>` routes
- [X] T011 [P] [US2] Update `apps/speckit-web/src/components/shell/use-session-url-sync.test.tsx` and `apps/speckit-web/src/components/spaces/__tests__/shared-feature-spaces-page.test.tsx` to verify session URL sync ignores both `#/projects/alpha/spaces` and legacy `#/projects/alpha/focus`, and `shouldBypassWorkspaceAuth` returns `false` for `spaces` and `group-spaces` routes

### Implementation for User Story 2

- [X] T012 [US2] Update `AppRoute` (`AppRoute.page`, `AppRoute.projectId`, `AppRoute.groupId`, `AppRoute.doc`, and unchanged `AppRoute.page === "share"` & `WorkspaceDoc.kind` query handling per `data-model.md`), replace `buildFocusHash` / `buildGroupFocusHash` with `buildSpacesHash` / `buildGroupSpacesHash`, accept both `spaces` and legacy `focus` segments in `parseHashRoute`, and implement `resolveCanonicalHash` in `apps/speckit-web/src/routes.ts`
- [X] T013 [US2] Update route handling (`page: "spaces"` / `"group-spaces"`), `resolveActiveSidebarProjectId`, `buildSpacesHash` / `buildGroupSpacesHash` calls, and in-place legacy `/focus` hash normalization via `window.history.replaceState(null, "", canonical)` on mount and `hashchange` in `apps/speckit-web/src/app.tsx` and update doc comment in `apps/speckit-web/src/components/shell/use-session-url-sync.ts` (depends on T012)

**Checkpoint**: User Stories 1 and 2 both work independently; canonical `/spaces` routes and legacy `/focus` normalization pass all tests.

---

## Phase 5: User Story 3 - Keyboard Shortcuts and Settings Documentation Reflect "Spaces" (Priority: P2)

**Goal**: Change the keyboard shortcut to open Spaces from `F` to `S` (retiring `F`), protect against editable inputs/modifiers/uninitialized groups/share routes, and update Settings → Keyboard shortcuts labels and search metadata to **Spaces**.

**Independent Test**: Run `spaces-shortcut.test.ts` and `settings-dialog.test.tsx` to verify plain `S` launches Spaces, retired `F` is a no-op, input/modifier/uninitialized-group/share guardrails hold, and Settings renders updated `S` / `⌘B` / `⌘.` Spaces copy.

### Tests for User Story 3 ⚠️

> **NOTE: Write/update these tests FIRST and verify they FAIL before updating shortcut logic and Settings UI**

- [X] T014 [P] [US3] Create unit tests in `apps/speckit-web/src/spaces-shortcut.test.ts` testing `resolveSpacesShortcutHash` for plain `S` on `detail` and initialized `group` routes, retired `F` no-op, modifier keys (`metaKey`/`ctrlKey`/`altKey`), editable targets (`INPUT`/`TEXTAREA`/`SELECT`/`contentEditable`), uninitialized groups, and `share` routes
- [X] T015 [P] [US3] Update `apps/speckit-web/src/components/settings/settings-dialog.test.tsx` to assert `"Open Spaces for this project"`, `S` shortcut key, `"Show or hide documents in Spaces"`, `"Zen mode in Spaces"`, and absence of `"Zen mode in Focus"`

### Implementation for User Story 3

- [X] T016 [P] [US3] Update Settings Shortcuts registry description (`"Command palette, agent controls, and Spaces keys"`) in `apps/speckit-web/src/components/settings/settings-registry.ts` and shortcut rows (`S` — `"Open Spaces for this project"`, `⌘B` — `"Show or hide documents in Spaces"`, `⌘.` — `"Zen mode in Spaces"`) in `apps/speckit-web/src/components/settings/shortcuts-panel.tsx` per `contracts/ui-and-routes.md` §2–§3
- [X] T017 [US3] Implement and export `resolveSpacesShortcutHash` (referencing `AppRoute.page` and `AppRoute.groupId` per `data-model.md`) and replace the plain `F` keydown handler with `S` in `apps/speckit-web/src/app.tsx`

**Checkpoint**: User Stories 1, 2, and 3 all pass independently.

---

## Phase 6: User Story 4 - User Documentation Updated to "Spaces" (Priority: P3)

**Goal**: Align all user-facing guides and web app documentation with the **Spaces** name, `/spaces` routes, and `S` shortcut while preserving unrelated ERD Focus Mode documentation.

**Independent Test**: Inspect `usage.md`, `docs/web-dashboard.md`, and `apps/speckit-web/README.md` to confirm all document workspace sections, paths, and shortcut tables say "Spaces" / `/spaces` / `S`, while ERD `1-/2-hop Focus Mode` remains intact.

- [X] T018 [P] [US4] Update `usage.md` to replace `Focus Markdown workspace`, `### Focus Workspace`, `Focus Workspace` copy, and the `F` shortcut row with **Spaces** and `S` per `contracts/ui-and-routes.md` §4
- [X] T019 [P] [US4] Update `docs/web-dashboard.md` to replace `Focus Workspace`, `#/projects/:projectId/focus`, and the `F` shortcut row with **Spaces**, `#/projects/:projectId/spaces`, and `S`, preserving the ERD Schema Designer `1-/2-hop Focus Mode` reference untouched per `contracts/ui-and-routes.md` §4
- [X] T020 [P] [US4] Update `apps/speckit-web/README.md` to replace `Focus workspace (F)` with `Spaces (S)` and `src/components/focus/` with `src/components/spaces/` per `contracts/ui-and-routes.md` §4

**Checkpoint**: All four user stories are complete and aligned with the specification.

---

## Phase 7: Polish & Cross-Cutting Verification

**Purpose**: Final scope-boundary audit and full workspace verification ladder.

- [X] T021 Run the terminology and scope-boundary grep audit from `specs/020-rename-focus-to-spaces/quickstart.md` §2 across `apps/speckit-web/src`, `apps/speckit-web/README.md`, `docs/web-dashboard.md`, and `usage.md` to confirm zero leftover Focus Workspace copy and zero unintended changes to ERD Focus Mode (`apps/speckit-web/src/components/erd/**`), CSS `:focus-visible` (`apps/speckit-web/src/styles.css`), natural-language prompts (`apps/speckit-web/src/components/workspaces/workspace-stages.ts`), or `specs/018-focus-feature-share/`
- [X] T022 Run full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm --filter @speckit-studio/specify-cli test`) per `specs/020-rename-focus-to-spaces/quickstart.md` §1 and confirm every check passes cleanly

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — run first to establish green baseline (`T001`).
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T002` → `T003`). BLOCKS all user stories because it establishes the `components/spaces/` file paths.
- **Phase 3 (US1 - P1)**: Depends on Phase 2. Delivers the core MVP terminology rename across all UI entry points and chrome.
- **Phase 4 (US2 - P2)**: Depends on Phase 2 (and coordinates `app.tsx` edits cleanly after `T009` if running sequentially).
- **Phase 5 (US3 - P2)**: Depends on Phase 2 (and coordinates `app.tsx` edits cleanly after `T013` if running sequentially).
- **Phase 6 (US4 - P3)**: Independent Markdown documentation files — can run in parallel with any phase after Phase 1.
- **Phase 7 (Polish)**: Depends on Phases 3–6 being complete.

### Within Each User Story

- Test tasks (`T004–T005`, `T010–T011`, `T014–T015`) MUST be written/updated first and verified to FAIL before their corresponding implementation tasks.
- Independent component/file tasks marked `[P]` can run in parallel; shared integration edits in `apps/speckit-web/src/app.tsx` (`T009`, `T013`, `T017`) run sequentially.

### Parallel Examples

```bash
# Phase 3 (US1) — run tests in parallel, then independent component updates in parallel:
T004 + T005  # Update Spaces/Shared/Shell/Groups tests in parallel
T006 + T007 + T008  # Update Spaces chrome, Sidebar/Groups, and Palette/Specs/Workspaces in parallel
T009  # Wire into app.tsx

# Phase 4 (US2) — run route/sync tests in parallel:
T010 + T011  # Route & session-sync/auth tests in parallel
T012 -> T013  # Implement routes.ts, then integrate replaceState normalization in app.tsx

# Phase 5 (US3) — run shortcut & settings tests in parallel:
T014 + T015  # Shortcut unit tests & Settings dialog tests in parallel
T016 + T017  # Settings registry/panel & app.tsx shortcut helper in parallel

# Phase 6 (US4) — all three doc files in parallel:
T018 + T019 + T020  # usage.md, docs/web-dashboard.md, apps/speckit-web/README.md
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Phase 1 (Baseline) + Phase 2 (Rename `components/focus/` → `components/spaces/`).
2. Complete Phase 3 (US1) — all visible labels, chrome, titles, and accessible landmarks updated to **Spaces**.
3. Validate US1 independently with `pnpm --filter speckit-web test`.

### Incremental Delivery

1. Phase 1 + Phase 2 → Clean module layout ready.
2. Phase 3 (US1) → Unified **Spaces** UI & accessible labels (MVP).
3. Phase 4 (US2) → Canonical `/spaces` URLs + seamless legacy `/focus` bookmark normalization.
4. Phase 5 (US3) → `S` launch shortcut (retiring `F`) + Settings Shortcuts panel update.
5. Phase 6 (US4) → Documentation alignment (`usage.md`, `docs/web-dashboard.md`, `apps/speckit-web/README.md`).
6. Phase 7 (Polish) → Scope-boundary grep audit + full `pnpm typecheck`, `pnpm build`, `pnpm test`, and CLI drift verification.

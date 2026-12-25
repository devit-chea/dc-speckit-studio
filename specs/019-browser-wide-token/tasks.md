---

description: "Actionable, dependency-ordered implementation tasks for Browser-Wide Token Persistence in Spec Kit Web"
---

# Tasks: Browser-Wide Token Persistence in Spec Kit Web

**Input**: Design documents from `/specs/019-browser-wide-token/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/browser-token-storage.md`, `quickstart.md`

**Tests**: Required by Constitution Principle III (Test-First Verification, red-green-refactor). Every user story phase writes failing deterministic Vitest tests before implementing production code.

**Organization**: Tasks are grouped by user story (`US1`, `US2`, `US3`) so each story is an independently testable increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`, `US2`, `US3`)
- Exact repository-relative file paths are included in every task description

## Path Conventions

- Frontend workspace app: `apps/speckit-web/src/`
- App documentation: `apps/speckit-web/README.md`
- Project documentation: `docs/web-dashboard.md`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm clean baseline before modifying token persistence

- [X] T001 Verify baseline `speckit-web` tests and typecheck pass (`pnpm --filter speckit-web test && pnpm --filter speckit-web typecheck`) using `apps/speckit-web/package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish shared client storage types and constants required by all user stories

**⚠️ CRITICAL**: Complete before starting User Story 1, 2, or 3

- [X] T002 Create `apps/speckit-web/src/token-storage.ts` exporting `TOKEN_STORAGE_KEY` and TypeScript interfaces (`TokenStorageLike`, `TokenStorageAdapters`, `TokenSaveResult`, `TokenStorageEventLike`, `TokenWindowLike`) per `contracts/browser-token-storage.md` and `data-model.md` (`TokenSaveResult.ok`, `TokenSaveResult.token`, `TokenSaveResult.persistedAcrossTabs`, `TokenSaveResult.warning`)

**Checkpoint**: Foundation module and types exist — user story work can begin.

---

## Phase 3: User Story 1 - Reuse Saved Token Across Browser Tabs and Sessions (Priority: P1) 🎯 MVP

**Goal**: Persist the normalized workspace bearer token in browser-wide `localStorage` so new tabs, new windows, reloads, and browser restarts automatically reuse the same token, with seamless one-time migration from legacy `sessionStorage` and graceful fallback when `localStorage` is blocked.

**Independent Test**: Run `pnpm --filter speckit-web test` verifying `loadSavedToken` and `saveToken` unit tests (browser-wide storage, whitespace trimming, empty-save guard, legacy `sessionStorage` migration, error fallback) and `App` initial refresh render hydration from `localStorage`.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T005–T007**

- [X] T003 [P] [US1] Write failing unit tests for `loadSavedToken` and `saveToken` (saving trimmed token to `localStorage`, rejecting empty/whitespace-only input without overwriting an existing token, one-time migration from legacy `sessionStorage` to `localStorage` with cleanup, `localStorage` precedence when both exist, and graceful fallback warning when `localStorage` throws while asserting `TokenSaveResult.warning` never contains the raw token string per FR-011) in `apps/speckit-web/src/token-storage.test.ts`
- [X] T004 [P] [US1] Add failing initial-render test asserting `App` hydrates a browser-wide saved token from `localStorage` (not only `sessionStorage`) on first paint and keeps `#/share/*` routes isolated from workspace token hydration in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 1

- [X] T005 [US1] Implement `loadSavedToken` and `saveToken` (with safe `try/catch` storage wrappers, whitespace trimming, legacy `sessionStorage` migration/cleanup, and degraded-storage fallback) in `apps/speckit-web/src/token-storage.ts` per `contracts/browser-token-storage.md` and `data-model.md` (`Saved Workspace Credential.localStorage["speckit_studio_token"]`, `Saved Workspace Credential.sessionStorage["speckit_studio_token"]`, `TokenSaveResult.ok`, `TokenSaveResult.token`, `TokenSaveResult.persistedAcrossTabs`, `TokenSaveResult.warning`)
- [X] T006 [US1] Replace direct `sessionStorage` token helpers in `apps/speckit-web/src/api.ts` by re-exporting `TOKEN_STORAGE_KEY`, `loadSavedToken`, `saveToken`, and `type TokenSaveResult` from `./token-storage`
- [X] T007 [US1] Update `saveConnection` and add `tokenStorageWarning` state in `apps/speckit-web/src/app.tsx` per `data-model.md` (`Workspace Tab Connection State.token`, `Workspace Tab Connection State.tokenStorageWarning`, `Workspace Tab Connection State.isShareRoute`) so empty tokens are rejected and degraded-storage warnings are tracked without crashing

**Checkpoint**: User Story 1 (MVP) is complete and independently testable — saving a token once works across all new tabs, windows, and restarts, with automatic legacy migration.

---

## Phase 4: User Story 2 - Synchronize Token Updates and Clearing Across Open Tabs (Priority: P2)

**Goal**: Automatically propagate bearer token updates and clears to all other open Spec Kit Web workspace tabs via the native `window` `"storage"` event without manual reloads, while preserving unsaved form edits in Connection settings and keeping `#/share/*` views isolated.

**Independent Test**: Run `pnpm --filter speckit-web test` verifying `subscribeToTokenChanges` unit tests, `App` cross-tab sync behavior (`"" -> token`, `token1 -> token2`, `token -> ""`, and `#/share/*` bypass), and `ConnectionPanel` unsaved-draft preservation on external token updates.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T011–T013**

- [X] T008 [P] [US2] Write failing unit tests for `subscribeToTokenChanges` (`localStorage` value update with trimming, key removal `newValue: null`, full clear `key: null`, ignoring unrelated keys and `sessionStorage` `storageArea` events, and unsubscribe cleanup) in `apps/speckit-web/src/token-storage.test.ts`
- [X] T009 [P] [US2] Write failing unit tests for cross-tab draft reconciliation (syncing clean `tokenDraft` when external `token` changes while preserving dirty user edits until Save/Reset/reopen) in `apps/speckit-web/src/components/settings/settings-dialog.test.tsx`
- [X] T010 [P] [US2] Write failing unit tests for `App`'s pure cross-tab token sync helper (`resolveCrossTabTokenSync`: dismissing auto-opened missing-token Settings on `"" -> token`, preserving open Settings on `token1 -> token2`, disconnecting on `token -> ""`, and bypassing sync when `shouldBypassWorkspaceAuth(route)` is `true` for `#/share/*`) in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 2

- [X] T011 [US2] Implement `subscribeToTokenChanges` in `apps/speckit-web/src/token-storage.ts` and re-export it from `apps/speckit-web/src/api.ts` per `contracts/browser-token-storage.md`
- [X] T012 [US2] Export pure `resolveCrossTabTokenSync` and subscribe `App` to `subscribeToTokenChanges` in `apps/speckit-web/src/app.tsx` (skipped when `Workspace Tab Connection State.isShareRoute` in `data-model.md` is `true`), updating `Workspace Tab Connection State.token` and `Workspace Tab Connection State.tokenStorageWarning` in `data-model.md`, dismissing auto-opened missing-token Settings when transitioning `"" -> non-empty`, and clearing `connectionError` on sync transitions
- [X] T013 [US2] Export and wire a small pure draft-reconciliation helper (plus committed-token ref tracking) in `apps/speckit-web/src/components/settings/connection-panel.tsx` so external cross-tab `token` updates refresh `tokenDraft` only when untouched and preserve unsaved user edits

**Checkpoint**: User Stories 1 and 2 both work independently — multi-tab updates and clears synchronize automatically with zero stale tabs and intact `#/share/*` isolation.

---

## Phase 5: User Story 3 - Clear Saved Token and Understand Storage Scope (Priority: P3)

**Goal**: Provide an explicit, accessible `Clear token` control in Connection settings that wipes the saved token across browser storage and disconnects all open tabs, and update Connection settings copy and search metadata so users clearly understand browser-wide persistence and shared-computer precautions.

**Independent Test**: Run `pnpm --filter speckit-web test` verifying `clearSavedToken` removes both `localStorage` and `sessionStorage` keys safely, Connection settings renders accurate browser-wide copy, `Clear token` is enabled when a token is saved and disabled when empty, and `tokenStorageWarning` displays in the status region.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T016–T020**

- [X] T014 [P] [US3] Write failing unit tests for `clearSavedToken` (removing `speckit_studio_token` from both `localStorage` and `sessionStorage`, and not throwing when storage APIs fail) in `apps/speckit-web/src/token-storage.test.ts`
- [X] T015 [P] [US3] Write failing UI/SSR tests in `apps/speckit-web/src/components/settings/settings-dialog.test.tsx` asserting updated browser-wide persistence and shared-computer description copy (no stale `sessionStorage` text), `Clear token` button enabled when `token` is non-empty and disabled when `token` is empty, `tokenStorageWarning` rendering in the `role="status"` region, and no raw token leakage in status/warning copy (FR-011)

### Implementation for User Story 3

- [X] T016 [US3] Implement `clearSavedToken` in `apps/speckit-web/src/token-storage.ts` and re-export it from `apps/speckit-web/src/api.ts` per `contracts/browser-token-storage.md` and `data-model.md` (`Saved Workspace Credential.localStorage["speckit_studio_token"]`, `Saved Workspace Credential.sessionStorage["speckit_studio_token"]`)
- [X] T017 [P] [US3] Forward optional `onClearToken` and `tokenStorageWarning` props in `apps/speckit-web/src/components/settings/settings-dialog.tsx` per `contracts/browser-token-storage.md`
- [X] T018 [P] [US3] Update the `Bearer token` search entry description in `apps/speckit-web/src/components/settings/settings-registry.ts` to reflect browser-wide persistence
- [X] T019 [US3] Add `clearConnectionToken` callback in `apps/speckit-web/src/app.tsx` calling `clearSavedToken()`, clearing `Workspace Tab Connection State.token`, `Workspace Tab Connection State.tokenStorageWarning` (`data-model.md`), and `connectionError`, and passing `onClearToken` and `tokenStorageWarning` to `SettingsDialog`
- [X] T020 [US3] Update `apps/speckit-web/src/components/settings/connection-panel.tsx` per `contracts/browser-token-storage.md` to show accurate browser-wide persistence & shared-computer guidance copy, render an Astryx `SettingsRow` with `<Button label="Clear token" variant="destructive" size="sm" isDisabled={!token.trim()} />` inside the Authentication card, confirm clearing in `role="status"`, and render `tokenStorageWarning` when present

**Checkpoint**: All three user stories are complete and independently verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation alignment and full workspace verification ladder

- [X] T021 [P] Update token storage documentation in `apps/speckit-web/README.md` to replace `sessionStorage` tab-close wording with browser-wide `localStorage` persistence and clearing via Settings → Connection (FR-009)
- [X] T022 [P] Update dashboard connection guidance in `docs/web-dashboard.md` to document browser-wide bearer token persistence across tabs/restarts and how to clear it on shared computers (FR-009)
- [X] T023 Run the full verification ladder from `specs/019-browser-wide-token/quickstart.md` (`pnpm --filter speckit-web test`, `pnpm --filter speckit-web typecheck`, `pnpm --filter speckit-web build`, `pnpm --filter speckit-web astryx doctor --built dist`, and workspace `pnpm typecheck && pnpm build && pnpm test`) and confirm zero errors or regressions

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — run immediately (`T001`).
- **Foundational (Phase 2)**: Depends on Setup (`T002`) — blocks all user story phases.
- **User Story 1 (Phase 3 — P1)**: Depends on Foundational (`T002`). Delivers the MVP.
- **User Story 2 (Phase 4 — P2)**: Depends on Foundational (`T002`) and builds cleanly on `T005`–`T007` in `token-storage.ts` and `app.tsx`.
- **User Story 3 (Phase 5 — P3)**: Depends on Foundational (`T002`) and builds on `T005`–`T007` and `T013` in `token-storage.ts`, `app.tsx`, and `connection-panel.tsx`.
- **Polish (Phase 6)**: Depends on completion of User Stories 1–3 (`T021`–`T023`).

### User Story Dependencies

- **US1 (P1)**: Independent MVP — delivers browser-wide persistence, trimming, legacy `sessionStorage` migration, and storage-error fallback.
- **US2 (P2)**: Adds live cross-tab synchronization and unsaved-draft preservation on top of US1's `localStorage` storage.
- **US3 (P3)**: Adds explicit `Clear token` action and accurate browser-wide storage/security guidance on top of US1/US2.

### Within Each User Story

1. Write failing Vitest tests first (`[P]` tasks in the Tests subsection) and confirm they fail.
2. Implement storage primitives (`token-storage.ts`) before wiring `api.ts`, `app.tsx`, `settings-dialog.tsx`, and `connection-panel.tsx`.
3. Re-run `pnpm --filter speckit-web test` to verify green before advancing to the next story.

### Parallel Opportunities

- **US1 Tests**: `T003` (`token-storage.test.ts`) and `T004` (`use-agent-chat.test.tsx`) can run in parallel.
- **US2 Tests**: `T008` (`token-storage.test.ts`), `T009` (`settings-dialog.test.tsx`), and `T010` (`use-agent-chat.test.tsx`) can run in parallel.
- **US3 Tests**: `T014` (`token-storage.test.ts`) and `T015` (`settings-dialog.test.tsx`) can run in parallel.
- **US3 Implementation**: `T017` (`settings-dialog.tsx`) and `T018` (`settings-registry.ts`) can run in parallel with `T016` (`token-storage.ts`).
- **Polish Docs**: `T021` (`apps/speckit-web/README.md`) and `T022` (`docs/web-dashboard.md`) can run in parallel.

---

## Parallel Example: User Story 2

```bash
# Run all US2 red-first test authoring tasks in parallel (disjoint files):
Task T008: apps/speckit-web/src/token-storage.test.ts
Task T009: apps/speckit-web/src/components/settings/settings-dialog.test.tsx
Task T010: apps/speckit-web/src/components/agent/use-agent-chat.test.tsx
```

## Parallel Example: User Story 3

```bash
# Run US3 red-first tests in parallel:
Task T014: apps/speckit-web/src/token-storage.test.ts
Task T015: apps/speckit-web/src/components/settings/settings-dialog.test.tsx

# Run disjoint US3 implementation files in parallel:
Task T016: apps/speckit-web/src/token-storage.ts
Task T017: apps/speckit-web/src/components/settings/settings-dialog.tsx
Task T018: apps/speckit-web/src/components/settings/settings-registry.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (`T001`) and Phase 2 (`T002`).
2. Complete Phase 3 (`T003`–`T007`) using red-green-refactor.
3. **STOP and VALIDATE**: Confirm `pnpm --filter speckit-web test` passes and new tabs automatically reuse the saved token.

### Incremental Delivery

1. **Setup + Foundational (`T001`–`T002`)** → shared token storage contract types ready.
2. **User Story 1 (`T003`–`T007`)** → browser-wide `localStorage` persistence + legacy migration + fallback (MVP).
3. **User Story 2 (`T008`–`T013`)** → live cross-tab `storage` event sync + unsaved-draft preservation + `#/share/*` isolation.
4. **User Story 3 (`T014`–`T020`)** → explicit `Clear token` control + accurate storage scope & shared-computer guidance.
5. **Polish (`T021`–`T023`)** → README/docs updates + full Vitest, TypeScript, Vite build, and Astryx doctor verification.

---

## Notes

- `[P]` tasks touch disjoint files and have no incomplete task dependencies.
- `[US1]` / `[US2]` / `[US3]` labels trace directly to `specs/019-browser-wide-token/spec.md`.
- Every constrained field in `specs/019-browser-wide-token/data-model.md` is explicitly cited in its implementing task.
- Preserve Astryx UI rules (`apps/speckit-web/AGENTS.md`): no raw `<div>` elements or hardcoded styles, and verify `pnpm --filter speckit-web astryx doctor --built dist` before finishing.

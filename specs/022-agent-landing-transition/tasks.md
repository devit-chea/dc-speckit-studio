---

description: "Actionable, dependency-ordered task list for Deferred Project Session Spin-Up & Smooth Landing Transition"
---

# Tasks: Deferred Project Session Spin-Up & Smooth Landing Transition

**Input**: Design documents from `/specs/022-agent-landing-transition/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/landing-transition-contract.md](./contracts/landing-transition-contract.md), [quickstart.md](./quickstart.md)

**Tests**: Required by Spec Kit Studio Constitution Principle III (Test-First Verification — red-green-refactor). Each user story begins with deterministic Vitest tests written to fail before implementation.

**Organization**: Tasks are grouped by user story in priority order (`US1` → `US2` → `US3` → `US4`) so each story is an independently testable increment.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — used only in User Story phases
- Exact repository-relative file paths are included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm baseline test and typecheck health in `apps/speckit-web` before starting TDD cycles.

- [X] T001 Verify baseline workspace typecheck and web tests pass (`pnpm --filter speckit-web typecheck && pnpm --filter speckit-web test`) in `apps/speckit-web/package.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core pure state helpers and deferred session activation primitives required across all user stories.

**⚠️ CRITICAL**: Complete this phase before beginning user story phases.

- [X] T002 [P] Write failing unit tests for landing phase resolution, workspace availability checks, commit hash formatting, drawer status copy, and mount-preserving surface keys in `apps/speckit-web/src/components/agent/landing-transition.test.ts`
- [X] T003 [P] Implement pure landing transition helpers (`formatWorkspaceTargetKey`, `resolveLandingPhase`, `isStagedWorkspaceAvailable`, `resolveLandingCommitHash`, `resolveLandingDrawerStatusText`, `resolveAgentSurfaceKey`) enforcing canonical types and constraints from `data-model.md` (`StagedWorkspaceTarget.kind`, `StagedWorkspaceTarget.id`, `LandingSpinUpPhase`, `LandingTransitionCommit.target`, `LandingTransitionCommit.sessionId`, `AgentSurfaceIdentity.surfaceKey`, `AgentSurfaceIdentity.transitionedTargetKey`) in `apps/speckit-web/src/components/agent/landing-transition.ts`
- [X] T004 Add `deferActivation?: boolean` option to `startSession` and add `activateSession(sessionId, { announce?: boolean })` helper in `apps/speckit-web/src/components/agent/use-gateway-sessions.ts` so deferred landing spin-up does not broadcast active session URL rewrites before initial prompt acceptance

**Checkpoint**: Pure landing-transition logic passes unit tests and `useGatewaySessions` supports atomic deferred session activation.

---

## Phase 3: User Story 1 - Stage Project Selection on Agent Landing Without Auto-Jumping (Priority: P1) 🎯 MVP

**Goal**: Selecting or switching a project or project group in the Agent landing composer (`#/`) stages that workspace locally without changing the URL, opening the right-hand sidebar, or starting a session, while preserving typed drafts and updating workspace-contextual cues.

**Independent Test**: Open `#/`, verify submit is disabled and no right sidebar is shown, select Project A (verify URL stays `#/`, no session created, selector shows Project A, ready cue appears), type a draft, switch to Project B and then a Project Group (verify draft preserved, contextual cues and sandbox availability update, still on `#/` with no session created).

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T007–T010.**

- [X] T005 [P] [US1] Add/update controlled selection, readiness text, and disabled-during-spin-up rendering tests for `ComposerProjectDrawer` in `apps/speckit-web/src/components/agent/composer-project-drawer.test.tsx`
- [X] T006 [P] [US1] Add tests verifying `#/` staged workspace selection keeps the right sidebar hidden, starts zero sessions, disables submit only when unstaged, preserves draft and compatible staged images across workspace switches, and updates group vs. project sandbox state in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 1

- [X] T007 [P] [US1] Update `ComposerProjectDrawer` to accept controlled `selectedTarget` (citing `data-model.md` `StagedWorkspaceTarget.kind` and `StagedWorkspaceTarget.id`), `isDisabled`, `statusText`, and accessible `role="status"` / `aria-live="polite"` during spin-up in `apps/speckit-web/src/components/agent/composer-project-drawer.tsx`
- [X] T008 [US1] Update `useAgentChat` to accept `isLandingMode` and `stagedWorkspace` (citing `data-model.md` `StagedWorkspaceTarget.kind` and `StagedWorkspaceTarget.id`), preserving `draft` and compatible `stagedImages` when switching the staged workspace before session creation while refreshing workspace sandbox settings and harness option probes in `apps/speckit-web/src/components/agent/use-agent-chat.ts`
- [X] T009 [US1] Update `AgentChatPage` to pass controlled staged workspace state to `ComposerProjectDrawer`, gate submission on `stagedWorkspace === null` (instead of immediately navigating), display staged workspace name/suggestions/mentions on `AgentLanding`, and keep the right-hand sidebar hidden while `isLandingMode` is true in `apps/speckit-web/src/components/agent/agent-chat-page.tsx`
- [X] T010 [US1] Update `App` to manage local `stagedWorkspace` state on `#/`, preload `useProjectSddStatus` for the staged project or initialized group, and support group-only workspaces when `projects.length === 0 && groups.length > 0` without mutating the hash URL or `activeSidebarProjectId` in `apps/speckit-web/src/app.tsx`

**Checkpoint**: User Story 1 is independently functional and tested — selecting/switching workspaces on `#/` never auto-jumps or opens the right sidebar.

---

## Phase 4: User Story 2 - Full Agent Spin-Up on First Message Submission (Priority: P1)

**Goal**: Submitting the first message on `#/` shows immediate accessible spin-up feedback with the user's prompt, blocks duplicate submissions, waits for full session creation and first-prompt delivery before transitioning to the opened session, cleans up and recovers cleanly on failure with draft/attachments intact, and cancels transition if the user navigates away mid-spin-up.

**Independent Test**: Stage a project on `#/`, submit a first message, confirm immediate optimistic user bubble + accessible spin-up status + duplicate-submit lock, verify transition fires only after both `createSession` and `prompt` resolve, and verify simulated `createSession` failure, `prompt` failure, removed-workspace failure, and mid-spin-up route navigation all recover cleanly without stranding the user in an open sidebar view.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T012–T014.**

- [X] T011 [P] [US2] Add deferred spin-up lifecycle tests covering optimistic prompt + accessible status, duplicate-submit guard, atomic `createSession` + `prompt` commit, unused session cleanup + draft/attachment preservation on `prompt` or `createSession` failure, unavailable workspace rejection, and navigation-away cancellation in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 2

- [X] T012 [US2] Implement full deferred spin-up orchestration enforcing `data-model.md` `LandingSpinUpPhase`, `LandingTransitionCommit.target`, and `LandingTransitionCommit.sessionId` (availability check via `validateBeforeSpinUp`, `isLandingSpinningUp` lock, `spinUpEpochRef` cancellation, `startSession({ deferActivation: true })` + `gateway.prompt(...)`, best-effort `deleteSession` cleanup on prompt failure, and `activateSession(id, { announce: false })` + `onLandingSessionReady`) in `apps/speckit-web/src/components/agent/use-agent-chat.ts`
- [X] T013 [US2] Wire `isLandingSpinningUp`, `validateBeforeSpinUp`, `onLandingSessionReady`, and accessible spin-up status announcements (`role="status"` / `aria-live="polite"`) in `apps/speckit-web/src/components/agent/agent-chat-page.tsx` and `apps/speckit-web/src/components/agent/conversation-view.tsx`
- [X] T014 [US2] Wire `onLandingSessionReady` in `apps/speckit-web/src/app.tsx` to navigate via `navigateHash(resolveLandingCommitHash(...))`, update active project/group route state, clear `stagedWorkspace`, and immediately call `refreshAgentSessions()` so the left navigation sidebar highlights the opened workspace and session

**Checkpoint**: User Stories 1 and 2 work end-to-end — staged workspace selection + atomic full spin-up + failure recovery + cancellation are all verified.

---

## Phase 5: User Story 3 - Smooth Transition from Agent Landing to Project Session Open View with Right Sidebar (Priority: P2)

**Goal**: Once full agent spin-up completes, the view transitions smoothly from `#/` into the open project/group session view with zero component remount, zero flash of empty landing state, and a smooth glide-open of the right-hand workspace sidebar (`SpecCanvas`) that respects `prefers-reduced-motion`.

**Independent Test**: Submit a first message from `#/` and confirm `AgentChatPage` keeps its mounted instance across `#/` → `#/projects/<id>/sessions/<sid>` (and `#/groups/<id>/sessions/<sid>`), `<LayoutPanel>` stays mounted at `0px` on `#/` without right-edge chrome and glides open to expanded state when `isLandingMode` flips to `false`, `<SpecCanvas>` enters with `.sk-spec-canvas-enter`, and reduced-motion disables motion animations cleanly.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T016–T018.**

- [X] T015 [P] [US3] Add tests verifying always-mounted collapsed `<LayoutPanel>` with hidden right-edge chrome while `isLandingMode` is true, smooth expansion with `isCanvasOpen` reset to `true` and `.sk-spec-canvas-enter` mounting when `isLandingMode` becomes `false`, and unified mount key preservation across `#/` → project and `#/` → group transitions in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 3

- [X] T016 [US3] Unify the `<AgentChatPage>` render slot across `#/`, project `agent`, and group `agent`/`members` routes using `resolveAgentSurfaceKey` (citing `data-model.md` `AgentSurfaceIdentity.surfaceKey` and `AgentSurfaceIdentity.transitionedTargetKey`) in `apps/speckit-web/src/app.tsx` while keeping non-agent sections (`specs`, `workspaces`) in `apps/speckit-web/src/components/project-page.tsx` and `apps/speckit-web/src/components/groups/group-page.tsx`
- [X] T017 [US3] Keep `<LayoutPanel label="Spec, Agent & Skills panel" resizable={canvasResize} padding={0} isScrollable={false}>` mounted in `AgentChatPage`'s `end` slot with `isCollapsed: isLandingMode || !isCanvasOpen`, hide `ResizeHandle` and `PanelRightOpen` button while `isLandingMode` is true, guard `onCollapseChange` during landing mode, reset `isCanvasOpen` to `true` when transitioning out of landing mode, and wrap `<SpecCanvas>` in `.sk-spec-canvas-enter` in `apps/speckit-web/src/components/agent/agent-chat-page.tsx`
- [X] T018 [P] [US3] Add token-based `.sk-spec-canvas-enter` entrance animation (`--duration-medium`, `--ease-entrance`) with `@media (prefers-reduced-motion: reduce)` disable rule in `apps/speckit-web/src/styles.css`

**Checkpoint**: Transition from Agent landing to project/group session open view is mount-continuous, flash-free, animated via Astryx tokens, and reduced-motion compliant.

---

## Phase 6: User Story 4 - Preserve Direct Sidebar Navigation and Deep-Link Session Opening (Priority: P3)

**Goal**: Clicking a project, group, or existing session in the left navigation sidebar, jumping via command palette, or opening a direct session URL continues to open that workspace view immediately with its right-hand sidebar, and navigating back to `#/` cleanly resets landing state with no Back-button loop.

**Independent Test**: Verify direct sidebar clicks, command palette jumps, and direct `#/projects/<id>/sessions/<sid>` / `#/groups/<id>/sessions/<sid>` loads render the right-hand sidebar immediately with no landing project picker, and verify `hashchange` back to `#/` clears `stagedWorkspace` and `transitionedTargetKey`.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing T020.**

- [X] T019 [P] [US4] Add regression tests confirming direct project/group/session routes render the right-hand workspace sidebar immediately without `ComposerProjectDrawer` and that returning to `#/` resets staged workspace and surface transition state cleanly in `apps/speckit-web/src/components/agent/use-agent-chat.test.tsx`

### Implementation for User Story 4

- [X] T020 [US4] Ensure explicit navigation actions (`selectProject`, `selectGroup`, `openSession`, `startNewChat`, command palette navigation, and `hashchange` back to `#/`) clear stale `stagedWorkspace` / `transitionedTargetKey` and rotate `landingEpoch` appropriately in `apps/speckit-web/src/app.tsx`

**Checkpoint**: All 4 user stories are independently verified with zero regressions to direct navigation or deep links.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Remove superseded immediate-jump prop plumbing and run the full verification ladder + quickstart validation.

- [X] T021 Remove unused immediate-jump landing props (`pendingLandingDraft`, `onSelectProjectFromComposer`, `onSelectGroupFromComposer`) from `apps/speckit-web/src/app.tsx`, `apps/speckit-web/src/components/project-page.tsx`, `apps/speckit-web/src/components/groups/group-page.tsx`, and `apps/speckit-web/src/components/agent/agent-chat-page.tsx`
- [X] T022 Run full workspace verification (`pnpm typecheck`, `pnpm build`, `pnpm test`, and `packages/specify-cli/test/drift.test.ts`) and execute visual/interactive validation scenarios from `specs/022-agent-landing-transition/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — starts immediately.
- **Foundational (Phase 2)**: Depends on Phase 1 — BLOCKS all user stories (`T002`/`T003` and `T004` establish the pure helpers and deferred session activation primitive).
- **User Story 1 (Phase 3 — P1 🎯 MVP)**: Depends on Phase 2 (`T003`). Delivers deferred staging on `#/`.
- **User Story 2 (Phase 4 — P1)**: Depends on Phase 2 (`T003`, `T004`) and integrates on top of US1's staged workspace state (`T008`–`T010`).
- **User Story 3 (Phase 5 — P2)**: Depends on US1 & US2 (`T009`, `T010`, `T014`) to unify the mount slot and smoothly reveal `<LayoutPanel>` on spin-up commit.
- **User Story 4 (Phase 6 — P3)**: Depends on US3 (`T016`) to verify direct navigation vs. landing transition key rotation.
- **Polish (Phase 7)**: Depends on all user stories (`T001`–`T020`).

### Within Each User Story

- Write tests FIRST and observe failure (red) before implementing (green).
- Pure helpers / leaf components (`ComposerProjectDrawer`, CSS tokens) before hooks (`useAgentChat`) before page/app orchestration (`AgentChatPage`, `App`).

### Parallel Opportunities

- **Phase 2**: `T002` + `T003` (new files) can be prepared alongside `T004` (`use-gateway-sessions.ts`).
- **US1**: `T005` (`composer-project-drawer.test.tsx`) and `T006` (`use-agent-chat.test.tsx`) can run in parallel; `T007` (`composer-project-drawer.tsx`) can run in parallel with `T008` (`use-agent-chat.ts`).
- **US3**: `T018` (`styles.css`) can run in parallel with `T016` (`app.tsx`) and `T017` (`agent-chat-page.tsx`).

---

## Parallel Example: User Story 1

```bash
# Step 1 (Red — parallel test authoring):
Task T005: "Add/update controlled selection, readiness text, and disabled-during-spin-up tests in apps/speckit-web/src/components/agent/composer-project-drawer.test.tsx"
Task T006: "Add staged workspace retention and no-auto-jump tests in apps/speckit-web/src/components/agent/use-agent-chat.test.tsx"

# Step 2 (Green — parallel leaf component + hook updates):
Task T007: "Update ComposerProjectDrawer controlled selectedTarget/statusText/isDisabled in apps/speckit-web/src/components/agent/composer-project-drawer.tsx"
Task T008: "Update useAgentChat pre-submit draft & image retention in apps/speckit-web/src/components/agent/use-agent-chat.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2)

1. Complete Phase 1 (Setup) + Phase 2 (Foundational).
2. Complete Phase 3 (US1): Users can stage and switch projects/groups on `#/` without auto-jumping.
3. Complete Phase 4 (US2): Submitting the first message performs full agent spin-up with immediate feedback, error recovery, and atomic session activation.
4. **Validate checkpoint**: Run `pnpm --filter speckit-web test` to confirm core deferred-open + full spin-up semantics work end-to-end.

### Full Polish Delivery (User Story 3 + User Story 4 + Polish)

5. Complete Phase 5 (US3): Unify `<AgentChatPage>` mount slot and keep `<LayoutPanel>` mounted at `0px` so the right sidebar smoothly glides open (respecting `prefers-reduced-motion`).
6. Complete Phase 6 (US4): Confirm direct sidebar/palette/URL navigation and Back-button behavior have zero regressions.
7. Complete Phase 7 (Polish): Clean up superseded props, run full workspace verification (`pnpm typecheck && pnpm build && pnpm test`), and validate visually per `quickstart.md`.

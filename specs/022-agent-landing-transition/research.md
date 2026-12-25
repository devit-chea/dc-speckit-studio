# Phase 0 Research: Deferred Project Session Spin-Up & Smooth Landing Transition

**Feature**: `022-agent-landing-transition`  
**Date**: 2026-12-07

## Research Findings & Decisions

### 1. Why Project Selection Currently Auto-Jumps and Breaks Transition Continuity

- **Current behavior inspected in `apps/speckit-web/src/app.tsx` & `apps/speckit-web/src/components/agent/agent-chat-page.tsx`**:
  - On `#/`, `route` is `{ page: "detail", projectId: null, section: "agent" }` and `activeSidebarProjectId` is `null`.
  - Selecting a project or group in `ComposerProjectDrawer` calls `selectProjectFromComposer` / `selectGroupFromComposer`, which immediately calls `selectProject(id, "agent")` / `selectGroup(groupId, "agent")`, changing `window.location.hash` to `#/projects/<id>` or `#/groups/<id>` before any message is submitted.
  - Because `App` keys `<ProjectPage key={selectedProjectId}>` and swaps to `<GroupPage key={activeGroup.id}>` for groups, changing targets unmounts and remounts `AgentChatPage`, discarding local React hook state (including staged attachments and panel resize state).
  - Additionally, `AgentChatPage` currently sets `end={isAwaitingProject ? undefined : (...)}`, so `<LayoutPanel>` is not mounted while on `#/`, making it impossible for Astryx's `useResizable` controller to animate the sidebar width from `0` to expanded size.

- **Decision**:
  - Stage the workspace selection (`{ kind: "project", id }` or `{ kind: "group", id }`) locally in `App` state while on `#/` (`isLandingMode = true`) without calling `navigateHash`, without changing `route`, and without activating a session.
  - Render `<AgentChatPage>` at a unified, transition-preserving React tree position for landing (`#/`), project `agent`, and group `agent`/`members` routes, using a stable surface key (`agentSurfaceKey`) that remains unchanged across a landing-to-session transition and only rotates on explicit sidebar/command-palette/URL switches between different workspaces.
- **Rationale**: Keeping the exact same `AgentChatPage` instance mounted across `#/` -> `#/projects/<id>/sessions/<sid>` and `#/` -> `#/groups/<id>/sessions/<sid>` eliminates transcript flicker, avoids SSE reconnect lag, preserves `ConversationView` state, and allows `<LayoutPanel>` to animate smoothly from collapsed (`0px`) to expanded width.
- **Alternatives considered**:
  - *Keep separate `<ProjectPage>` / `<GroupPage>` trees and use CSS keyframe mount animations*: Rejected because remounting destroys live `useAgentSession` state, briefly shows the `"Loading conversation…"` spinner or empty landing state, and cannot animate a true continuous reflow of the existing conversation column.
  - *Keep `selectProjectFromComposer` navigating to `#/projects/<id>` while hiding the sidebar until submit*: Rejected because the spec explicitly requires staying on `#/` without jumping to open the project until the user submits the first message and agent spin-up finishes.

---

### 2. Full Agent Spin-Up Sequencing Before Transition Commit

- **Current behavior inspected in `apps/speckit-web/src/components/agent/use-agent-chat.ts` & `use-gateway-sessions.ts` & `use-session-url-sync.ts`**:
  - Currently `chats.startSession(...)` calls `setActiveSessionId(session.id)` immediately upon `POST /sessions`, which broadcasts `announceActiveSession(...)`.
  - `useSessionUrlSync` immediately intercepts that broadcast and calls `replaceState` to rewrite the URL BEFORE `gateway.prompt(...)` completes. If `gateway.prompt(...)` subsequently fails, the URL and UI have already transitioned into a broken/empty project session.
- **Decision**:
  - Add an optional `deferActivation?: boolean` mode to `startSession` (and an `activateSession(sessionId, { announce?: boolean })` helper on `useGatewaySessions`) used during deferred landing spin-up.
  - When submitting from `#/` (`isLandingMode`):
    1. Validate the staged workspace still exists in `availableProjects` / `availableGroups`.
    2. Immediately enter `spinning_up` phase and set `pendingFirstTurn` so `ConversationView` renders the user's message and an accessible connecting/starting status bubble within one frame (<16 ms), while keeping the right sidebar collapsed and URL on `#/`.
    3. Await `gateway.createSession(...)` for `stagedWorkspace.id` (without broadcasting `announceActiveSession` yet).
    4. Await `gateway.prompt(session.id, wireText, payloadImages, { autoTitle })`.
    5. If `gateway.prompt` throws, perform best-effort `gateway.deleteSession(session.id).catch(() => {})` to avoid leaving an orphaned 0-turn session, clear `pendingFirstTurn`, revert phase to `workspace_staged`, display the error banner, and keep `draft`, `stagedImages`, and `stagedWorkspace` untouched.
    6. Before committing, verify a spin-up cancellation token / `isLandingModeRef` confirms the user did not navigate away while spin-up was in flight.
    7. Commit: clear `draft` and `stagedImages`, activate session locally (`activateSession(session.id, { announce: false })`), and invoke `onLandingSessionReady(stagedWorkspace, session.id)` so `App` navigates via `navigateHash` to `#/projects/<id>/sessions/<sid>` (or `#/groups/<id>/sessions/<sid>`), refreshes sidebar sessions, and flips `isLandingMode` to `false` on the same mounted `AgentChatPage`.
- **Rationale**: Guarantees atomic spin-up semantics (FR-006, FR-007, FR-010, FR-011): zero premature sidebar opens, zero orphaned empty sessions on prompt failure, zero navigation hijacks if the user clicked away mid-spin-up, and clean Back-button return to `#/`.
- **Alternatives considered**:
  - *Transition immediately on submit before `POST /sessions` resolves*: Rejected because the user specifically requested waiting for full agent spin-up before transitioning, and because spin-up failures would strand the user in an open project view with a broken right sidebar.
  - *Use `replaceState` instead of `navigateHash` for the landing-to-session URL update*: Rejected because pushing `#/projects/<id>/sessions/<sid>` (or `#/groups/<id>/sessions/<sid>`) lets the browser Back button return naturally to `#/` without a redirect loop, while refreshing the page reloads the live session directly.

---

### 3. Smooth Right-Sidebar Reveal & Reduced-Motion Compliance

- **Current behavior inspected in `@astryxdesign/core/Layout` (`LayoutPanel`), `@astryxdesign/core/Resizable` (`useResizable`), and `apps/speckit-web/src/styles.css`**:
  - Astryx's `LayoutPanel` paired with `useResizable({ collapsible: true, isCollapsed })` natively sizes a collapsed panel to `0` and animates width expansion/collapse with Astryx motion tokens (`--duration-medium`, `--ease-standard`) while managing focus containment and respecting `@media (prefers-reduced-motion: reduce)`.
  - `apps/speckit-web/src/styles.css` already follows `@layer app` with Astryx motion tokens (`--duration-medium`, `--ease-entrance`) and explicit `@media (prefers-reduced-motion: reduce)` overrides (see `.astryx-side-nav-item[data-size="sm"]` and `.sk-working-ring`).
- **Decision**:
  - Keep `<LayoutPanel resizable={canvasResize} padding={0} isScrollable={false}>` mounted in `AgentChatPage`'s `end` slot even while `isLandingMode` is `true`, controlled via `isCollapsed: isLandingMode || !isCanvasOpen`.
  - Hide `ResizeHandle` and the collapsed `PanelRightOpen` reopen button while `isLandingMode` is `true` so the Agent landing view has zero right-edge chrome.
  - Guard `onCollapseChange` so landing-mode forced collapse never mutates `isCanvasOpen` or persists a collapsed state into `localStorage`.
  - When `isLandingMode` flips from `true` to `false`, reset `isCanvasOpen` to `true` (ensuring the right sidebar opens expanded by default on transition) and mount `<SpecCanvas>` inside an `.sk-spec-canvas-enter` container that subtly fades/slides in using `--duration-medium` and `--ease-entrance` (suppressed under `@media (prefers-reduced-motion: reduce)`), synchronized with `LayoutPanel`'s native width glide.
  - Preload `useProjectSddStatus(client, effectiveProjectId)` as soon as a workspace is staged on `#/` so `SpecCanvas` renders populated Specs/Agent/Skills/Members content immediately upon gliding open (no blank loading flash).
- **Rationale**: Uses Astryx's built-in layout transition system rather than fighting it with custom JS animations or hardcoded pixel timings; zero new dependencies; guaranteed WCAG AA / reduced-motion parity.
- **Alternatives considered**:
  - *Third-party animation library (e.g., framer-motion)*: Rejected — unnecessary bundle weight and dependency risk (Constitution Principle V) when Astryx `LayoutPanel` + CSS motion tokens handle the exact transition natively.
  - *Always mount `<SpecCanvas>` even when `isLandingMode && !stagedWorkspace`*: Rejected — avoids unnecessary background REST probes for specs/skills/MCP tools before the user has even chosen a workspace or committed to opening a session.

---

### 4. Preserving Drafts, Attachments, and Contextual Cues Across Pre-Submit Workspace Switches

- **Current behavior inspected in `apps/speckit-web/src/components/agent/use-agent-chat.ts`**:
  - Line 156: `useEffect` clears `stagedImages` whenever `projectId` changes.
  - Line 141 of `agent-chat-page.tsx`: `ComposerProjectDrawer` currently passes `value={undefined}` (uncontrolled placeholder) and immediately navigates on `onChange`.
- **Decision**:
  - Update `ComposerProjectDrawer` to accept a controlled `selectedTarget: ProjectPickerTarget | null`, optional `isDisabled?: boolean` (true during `spinning_up`), and `statusMessage?: string` (defaulting to `"Choose a project to start chatting"` when unset, `"Ready — send a message to start"` when staged, and `"Starting <agentLabel>…"` while spinning up).
  - In `useAgentChat`, accept `preserveDraftOnWorkspaceSwitch?: boolean` (true while `isLandingMode` is true and no session is started): when `projectId` changes due to switching the staged workspace on `#/`, preserve `draft` and `stagedImages` (existing vision-capability checks already validate compatibility with the chosen agent), while refreshing `projectSandbox` settings, `useHarnessOptionsProbe`, `sddStatus`, `suggestions`, and `@mentions` for the newly staged workspace!
- **Rationale**: Directly fulfills FR-002, FR-004, and SC-002 with minimal, targeted changes to existing hooks.

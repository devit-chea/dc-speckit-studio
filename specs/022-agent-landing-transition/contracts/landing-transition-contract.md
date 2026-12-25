# UI & State Contracts: Deferred Project Session Spin-Up & Smooth Landing Transition

**Feature**: `022-agent-landing-transition`  
**Date**: 2026-12-07

No backend REST (`apps/speckit-rest`), ACP gateway (`apps/speckit-acp`), or `@speckit-studio/client` wire contracts change. This document specifies the internal client-side module, component, hook, and CSS motion contracts in `apps/speckit-web`.

---

## 1. Pure Landing Transition Module (`apps/speckit-web/src/components/agent/landing-transition.ts`)

```ts
export type StagedWorkspaceTarget = { kind: "project"; id: string } | { kind: "group"; id: string };

export type LandingSpinUpPhase =
  | "awaiting_workspace"
  | "workspace_staged"
  | "spinning_up"
  | "session_open";

export function formatWorkspaceTargetKey(target: StagedWorkspaceTarget): string;

export function resolveLandingPhase(input: {
  isLandingMode: boolean;
  stagedWorkspace: StagedWorkspaceTarget | null;
  isSpinningUp: boolean;
}): LandingSpinUpPhase;

export function isStagedWorkspaceAvailable(
  target: StagedWorkspaceTarget | null,
  projects: readonly { id: string }[],
  groups: readonly { id: string }[],
): boolean;

export function resolveLandingCommitHash(target: StagedWorkspaceTarget, sessionId: string): string;
// Returns buildDetailHash(target.id, "agent", sessionId) for projects,
// or buildGroupHash(target.id, "agent", sessionId) for groups.

export function resolveLandingDrawerStatusText(input: {
  phase: LandingSpinUpPhase;
  workspaceLabel: string | null;
  agentLabel: string;
}): string;
// awaiting_workspace -> "Choose a project to start chatting"
// workspace_staged   -> "Ready to start in <workspaceLabel>" (or concise ready cue)
// spinning_up        -> "Starting <agentLabel>…"

export function resolveAgentSurfaceKey(input: {
  isLandingRoute: boolean;
  activeTargetKey: string | null;
  landingEpoch: number;
  transitionedTargetKey: string | null;
}): string;
// Preserves `landing-${landingEpoch}` across `#/` -> committed project/group session so AgentChatPage never remounts.
```

---

## 2. `ComposerProjectDrawer` Component Contract (`apps/speckit-web/src/components/agent/composer-project-drawer.tsx`)

```ts
export interface ComposerProjectDrawerProps {
  projects: readonly ProjectInfo[];
  groups?: readonly GroupInfo[];
  /** Currently staged workspace on `#/`, or null when none is selected yet. */
  selectedTarget?: ProjectPickerTarget | null;
  /** Locks selection while the agent is spinning up the first session. */
  isDisabled?: boolean;
  /** Contextual helper/status text shown beside the selector (announced politely when spinning up). */
  statusText?: string;
  /** True when agent spin-up is active (marks status region live for assistive technologies). */
  isSpinningUp?: boolean;
  onSelectProject: (projectId: string) => void;
  onSelectGroup?: (groupId: string) => void;
}
```

**Behavioral Guarantees**:
- Renders `Selector` in controlled mode with `value={selectedTarget ? formatWorkspaceTargetKey(selectedTarget) : undefined}` so the selected project or group stays visibly displayed after picking.
- Passes `isDisabled={isDisabled}` to `Selector` so users cannot change targets mid-spin-up.
- Displays `statusText` (defaulting to `"Choose a project to start chatting"`), using `role="status"` + `aria-live="polite"` when `isSpinningUp` is true so screen readers hear spin-up progress without relying on color alone.

---

## 3. `useGatewaySessions` & `useAgentChat` Hook Contracts

### `useGatewaySessions` (`apps/speckit-web/src/components/agent/use-gateway-sessions.ts`)
- `startSession(options)`: accepts optional `deferActivation?: boolean`.
  - When `deferActivation` is `true`, creates the session via `gateway.createSession(...)`, prepends it to local `sessions`, clears `gatewayError`, and returns the `SessionSummary` **without** calling `setActiveSessionId` or `announceActiveSession`.
- `activateSession(sessionId: string, opts?: { announce?: boolean })`:
  - Writes `activeSessionId` to local hook state and `localStorage` pointer (`writeActiveSessionId` + `markSeen`), and broadcasts `announceActiveSession` only when `opts?.announce !== false`.

### `useAgentChat` (`apps/speckit-web/src/components/agent/use-agent-chat.ts`)
New optional properties on `UseAgentChatOptions`:
```ts
/** True while rendered on `#/` in deferred landing mode (wait for full spin-up before activating session). */
isLandingMode?: boolean;
/** Staged workspace target on `#/`, or null when none is selected yet. */
stagedWorkspace?: StagedWorkspaceTarget | null;
/** Optional availability guard run immediately before deferred spin-up. */
validateBeforeSpinUp?: () => string | null;
/** Invoked only after both session creation and first prompt delivery succeed on `#/`. */
onLandingSessionReady?: (target: StagedWorkspaceTarget, sessionId: string) => void;
```

**Behavioral Guarantees**:
- When `isLandingMode` is `true`:
  - Switching `projectId` while `activeSessionId === null` and `!isLandingSpinningUp` preserves `draft` and compatible `stagedImages` (does not clear `stagedImages` on staged workspace switch).
  - Submitting with `stagedWorkspace === null` is a no-op (never creates a session for a fallback project).
  - Submitting with `stagedWorkspace !== null`:
    1. Prevents concurrent duplicate submits via `isSubmitting` ref + `isLandingSpinningUp` state.
    2. Calls `validateBeforeSpinUp?.()`; if an error string is returned, sets `submitError` and aborts cleanly with draft & images intact.
    3. Captures an invocation epoch token (`spinUpEpochRef`) and immediately sets `pendingFirstTurn` and `isLandingSpinningUp = true`.
    4. Runs `startSession({ ..., deferActivation: true })` then `gateway.prompt(session.id, wireText, payloadImages, { autoTitle })`.
    5. On `createSession` failure or `prompt` failure: cleans up unused 0-turn session (`gateway.deleteSession(session.id).catch(() => {})`), clears `pendingFirstTurn`, sets `isLandingSpinningUp = false`, surfaces `submitError` / `gatewayError`, and preserves `draft`, `stagedImages`, and `stagedWorkspace`.
    6. On success: verifies `isLandingModeRef.current && spinUpEpochRef.current === epoch`; if user navigated away during spin-up, does NOT invoke `onLandingSessionReady` (avoiding navigation hijack). Otherwise clears `draft`/`stagedImages`, calls `chats.activateSession(session.id, { announce: false })`, sets `isLandingSpinningUp = false`, and invokes `onLandingSessionReady(stagedWorkspace, session.id)`.

---

## 4. `AgentChatPage` & `App` Integration Contracts

### `AgentChatPage` (`apps/speckit-web/src/components/agent/agent-chat-page.tsx`)
- Replaces `needsProjectSelection` / `onSelectProjectFromComposer` / `onSelectGroupFromComposer` immediate-jump semantics with:
  - `isLandingMode?: boolean` (true on `#/`)
  - `stagedWorkspace?: StagedWorkspaceTarget | null`
  - `onStageWorkspace?: (target: StagedWorkspaceTarget) => void`
  - `onLandingSessionReady?: (target: StagedWorkspaceTarget, sessionId: string) => void`
- Keeps `<LayoutPanel label="Spec, Agent & Skills panel" resizable={canvasResize} padding={0} isScrollable={false}>` mounted in the `end` slot whenever `AgentChatPage` is mounted:
  - `isCollapsed: isLandingMode || !isCanvasOpen`
  - `onCollapseChange: (isCollapsed) => { if (!isLandingMode) setIsCanvasOpen(!isCollapsed); }`
  - When `isLandingMode` transitions `true` -> `false`, resets `isCanvasOpen` to `true` so the right sidebar smoothly glides open from `0px` to its expanded width (`360px` or saved size).
  - `ResizeHandle` and collapsed `PanelRightOpen` button render only when `!isLandingMode`.
  - `<SpecCanvas>` mounts only when `!isLandingMode`, wrapped in `.sk-spec-canvas-enter` for a synchronized token-based fade-in (`--duration-medium`, `--ease-entrance`, disabled under `@media (prefers-reduced-motion: reduce)`).

### `App` (`apps/speckit-web/src/app.tsx`)
- Renders unified `<AgentChatPage key={agentSurfaceKey} ... />` for:
  - `#/` (`isLandingMode = true`),
  - `#/projects/:id` / `#/projects/:id/sessions/:sid` (`section === "agent"`),
  - `#/groups/:id` / `#/groups/:id/members` / `#/groups/:id/sessions/:sid` (`section === "agent" || section === "members"`).
- Keeps `<ProjectPage>` for project `specs`/`workspaces` sections and `<GroupPage>` for group `specs`/`workspaces` sections (and uninitialized group empty states).
- On `onLandingSessionReady(target, sessionId)`:
  - Records `transitionedTargetKey = formatWorkspaceTargetKey(target)` so `agentSurfaceKey` stays unchanged (zero remount!).
  - Clears `stagedWorkspace`.
  - Updates `selectedProjectId` (if `target.kind === "project"`).
  - Calls `navigateHash(resolveLandingCommitHash(target, sessionId))` and updates `route`.
  - Calls `void refreshAgentSessions()` so the new session appears immediately in the left navigation sidebar.
- On navigating back to `#/` (via Back button or clicking Agent home), clears `stagedWorkspace` and `transitionedTargetKey` and increments `landingEpoch` cleanly.

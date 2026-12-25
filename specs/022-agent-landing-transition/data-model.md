# Data Model: Deferred Project Session Spin-Up & Smooth Landing Transition

**Feature**: `022-agent-landing-transition`  
**Date**: 2026-12-07

This feature introduces no backend database tables, migrations, or persisted server state. All new entities are transient client-side UI state models in `apps/speckit-web`.

## Entities

### 1. `StagedWorkspaceTarget` (reuses `ProjectPickerTarget`)

Represents the project or project group selected in the Agent landing composer (`#/`) prior to first-message submission.

| Field | Type | Constraints / Validation |
|---|---|---|
| `kind` | `"project" \| "group"` | Required discriminator matching the composer selector option prefix (`project:` or `group:`). |
| `id` | `string` | Non-empty workspace identifier; validated against `availableProjects` (for `"project"`) or `availableGroups` (for `"group"`) before spin-up. |

**Serialization Helper**:
- Encoded picker value: `${target.kind}:${target.id}` (e.g., `project:speckit-studio`, `group:platform`), or `undefined` when `null`.
- Decoded via `parseProjectPickerValue(raw)`.

---

### 2. `LandingSpinUpPhase`

Ordered state machine governing the Agent landing lifecycle on `#/`.

| State | Meaning | Submit Enabled | Right Sidebar | Composer Workspace Drawer |
|---|---|---|---|---|
| `awaiting_workspace` | On `#/`, `stagedWorkspace === null` | No (`isSubmitDisabled = true`) | Hidden (collapsed `0px`, no chrome) | Visible, enabled, placeholder `"Select a project…"` |
| `workspace_staged` | On `#/`, `stagedWorkspace !== null`, idle | Yes (when draft or valid images present) | Hidden (collapsed `0px`, no chrome) | Visible, enabled, displays staged workspace + readiness cue |
| `spinning_up` | First message submitted; creating session + delivering initial prompt | No (locked against duplicate submits) | Hidden (collapsed `0px`, no chrome) | Visible, disabled/locked, shows `"Starting <agent>…"` |
| `session_open` | Spin-up succeeded; route updated to project/group session; same `AgentChatPage` stays mounted | Normal active-session rules | Gliding open -> expanded (`SpecCanvas` mounted + fade-in) | Dismissed (`undefined`) |

**Transitions**:
```text
awaiting_workspace ──(select workspace)──────────► workspace_staged
workspace_staged   ──(switch workspace)──────────► workspace_staged (preserves draft & compatible images)
workspace_staged   ──(submit first message)──────► spinning_up (optimistic user turn + accessible status)
spinning_up        ──(session + prompt ok)───────► session_open (route updates, right sidebar glides open)
spinning_up        ──(workspace missing / error)─► workspace_staged (error banner, draft & images preserved)
spinning_up        ──(user navigates away)───────► cancelled (no route hijack on late completion)
session_open       ──(user navigates back to #/)─► awaiting_workspace (stagedWorkspace cleared)
```

---

### 3. `LandingTransitionCommit`

Payload delivered from `AgentChatPage` / `useAgentChat` to `App` upon successful full agent spin-up.

| Field | Type | Description |
|---|---|---|
| `target` | `StagedWorkspaceTarget` | The workspace (`project` or `group`) for which the session was created. |
| `sessionId` | `string` | Non-empty session ID returned by the ACP gateway after both session creation and initial prompt acceptance succeeded. |

---

### 4. `AgentSurfaceIdentity` (Unified Mount Key Policy)

Governs React component identity in `App.tsx` so `<AgentChatPage>` never remounts during a landing-to-session transition while still resetting cleanly on direct sidebar workspace switches.

| Field | Type | Description |
|---|---|---|
| `surfaceKey` | `string` | Stable React `key` for the unified `<AgentChatPage>` slot. |
| `transitionedTargetKey` | `string \| null` | Tracks the `project:<id>` or `group:<id>` that was opened via a landing transition so its `surfaceKey` stays identical to the landing surface key until the user navigates to a different workspace. |

**Invariant**:
- On `#/`: `surfaceKey = "landing-<epoch>"`.
- Immediately after `LandingTransitionCommit({ target, sessionId })`: `transitionedTargetKey = "${target.kind}:${target.id}"` and `surfaceKey` remains `"landing-<epoch>"` -> **0 remounts**.
- When user clicks a different project/group in sidebar or opens another route: `transitionedTargetKey` is cleared and `surfaceKey` resolves to `"${kind}:${id}"` (or increments `<epoch>` when returning to `#/`).

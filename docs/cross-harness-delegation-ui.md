# Cross-Harness Task Delegation: Workflow & UI Blueprint

This document captures the T3 Code–inspired cross-harness delegation workflow and the frontend UI blueprint for `apps/speckit-web` so it can be picked up cleanly in a follow-up session.

---

## 1. Current Backend & MCP Foundation (Already Implemented)

The backend, shared contracts, client SDK, and MCP tool layer are already in place on `feat/cross-harness-delegation` (PR #16):

| Layer | File(s) | Capabilities |
| :--- | :--- | :--- |
| **Contracts** (`@speckit-studio/contracts/acp`) | `packages/contracts/src/acp/delegation.ts` | `DelegateTaskInput`, `DelegatedTaskResult`, `DelegatedTaskCancelResult`, `OrchestratorCapabilitiesResult`, `DELEGATED_TASK_ROLES`, `DELEGATED_TASK_MODES`, `MAX_DELEGATE_WAIT_TIMEOUT_MS` (45s), `MAX_DELEGATION_DEPTH` (2). |
| **ACP Gateway** (`apps/speckit-acp`) | `src/delegation.ts`, `src/server.ts`, `src/session.ts`, `src/sessions.ts` | `DelegationManager` + routes `GET /v1/acp/delegations`, `POST /v1/acp/delegations`, `GET /v1/acp/delegations/:taskId`, `POST /v1/acp/delegations/:taskId/cancel`; injects `SPECKIT_ACP_URL` & `SPECKIT_ACP_PARENT_SESSION_ID` into `speckit-mcp`; emits parent session completion notices via `AgentSession.postNotice`. |
| **Client SDK** (`@speckit-studio/client`) | `packages/client/src/acp-client.ts` | Typed `AcpDelegationClient` (`capabilities`, `delegateTask`, `getTask`, `listTasks`, `cancelTask`). |
| **MCP Server** (`apps/speckit-mcp`) | `src/delegation-tools.ts`, `src/config.ts`, `src/cli.ts`, `src/server.ts` | Exposes `orchestrator_capabilities`, `delegate_task`, `task_status`, and `task_cancel` (respecting `--readonly`). |

---

## 2. Delegation Workflow Instructions (Agent-Facing Rules)

These guidelines mirror T3 Code's `orchestrationInstructions.ts` and can be surfaced via `speckit-mcp` server instructions or agent skills:

1. **Discover before delegating:** Call `orchestrator_capabilities` once per session before the first `delegate_task` call to inspect available `agentId` values, sandbox support, and launch options. Re-call only after an error or if the user asks to refresh harnesses.
2. **Use `delegate_task` for cross-harness work:**
   * Pass a **self-contained `task`** prompt — the child harness receives only `task` (plus optional `role` framing: `implementation`, `research`, `review`, `design`, `test`, `general`) and **never** inherits the parent's native transcript.
   * Reuse `clientRequestId` when retrying the same delegation; generate a new key for a new task.
   * Choose `mode: "async"` (default) for parallel/background work and `mode: "wait"` (up to 45s) only when the current turn strictly needs the result before continuing. A wait timeout returns `waitTimedOut: true` without cancelling the child.
3. **Track & cancel cleanly:**
   * Keep the returned `taskId`. Use `task_status` to read the settled `summary` once `workState === "result_available"`.
   * Use `task_cancel` to stop unneeded child runs; finished tasks retain their result.
4. **Prevent runaway nesting:**
   * Delegated children should complete the assigned task directly rather than delegating further unless explicitly asked (`MAX_DELEGATION_DEPTH = 2` is enforced server-side).

---

## 3. UI Blueprint for `apps/speckit-web` (Mirroring T3 Code)

T3 Code renders delegated tasks across **four coordinated UI surfaces** (`ThreadSubagentsPanel.tsx`, `sideChatPane.ts`, `TimelineV2EventRow.tsx`, and `SidebarThreadRow.tsx`). Here is how each maps directly onto `apps/speckit-web`:

### 3.1 Data Layer & Live Sync
* **Browser client helper:** Add a browser-safe delegation client (or reuse `AcpDelegationClient` via `@speckit-studio/client/browser`) calling the gateway's `/v1/acp/delegations` endpoints with the web dashboard's bearer token.
* **Hook `apps/speckit-web/src/acp/use-delegated-tasks.ts`:**
  * Fetches `GET /v1/acp/delegations?parentSessionId=<activeSessionId>` when a session opens or changes.
  * Refreshes immediately whenever the parent session SSE stream receives:
    * A `delegate_task` / `task_cancel` tool call update, or
    * A gateway `notice` event referencing a delegated task completion/failure.
  * Optionally exposes `cancelTask(taskId)` calling `POST /v1/acp/delegations/:taskId/cancel` with optimistic pending state.
  * Tracks `hasActiveDelegations` (`status === "queued" || status === "starting" || status === "running"`) to drive badge counts and subtle status indicators (avoid continuously repainting animations).

### 3.2 Delegated Tasks Panel (`apps/speckit-web/src/components/agent/delegated-tasks-panel.tsx`)
Mirrors T3 Code's `ThreadSubagentsPanel`:
* **Placement:** Collapsible right-panel tab/drawer beside the active agent chat (alongside existing Spec Canvas / Inspector panels) plus a compact header trigger pill showing active/total count (e.g. `2 active` / `3 delegated`).
* **Row layout per `DelegatedTaskResult`:**
  * **Leading:** Target harness logo via existing `HarnessLogo` (`apps/speckit-web/src/components/agent/harness-logo.tsx`) + status dot/spinner.
  * **Primary line:** Task `title` (middle-truncated) + `role` badge (when `role !== "general"`) + target `agentLabel`.
  * **Secondary line:** Compact preview of `summary` (when completed) or `error` (when failed), stripped of markdown syntax.
  * **Trailing:** Live elapsed timer (`createdAt` → `completedAt` or now) while active, or terminal status pill (`Completed`, `Failed`, `Cancelled`).
  * **Hover / focus actions:**
    * **Stop** (`Square` icon) when `workState === "working"` → calls `cancelTask(taskId)`.
    * **Open in main** (`ArrowUpRight` icon) → switches main chat view to `childSessionId`.
  * **Row click:** Opens `childSessionId` in the side-by-side pane (see §3.3).

### 3.3 Side-by-Side Child Inspection (Mirrors T3 Code's `sideChatPane.ts`)
* Add `sideSessionId: string | null` state to `agent-chat-page.tsx` (or a dedicated Zustand store alongside panel state).
* Clicking any delegated task row opens a compact read/inspect chat pane for `childSessionId` on the right side of the parent chat, reusing `ConversationView` + `useAgentSession(childSessionId)`.
* Include a header bar on the side pane showing:
  * Parent ← Child breadcrumb, target `HarnessLogo` + `agentLabel`, task status, **Open in main**, **Stop** (if running), and **Close** (`×`).
* Keeping the parent session mounted prevents losing scroll position or composer drafts while inspecting child harness progress.

### 3.4 Inline Timeline Card (`tool-call-presenter.ts` & `tool-call-group.tsx`)
* Detect MCP tool calls named `delegate_task`, `task_status`, `task_cancel`, and `orchestrator_capabilities` (including MCP-prefixed forms like `mcp__speckit__delegate_task`).
* Render `delegate_task` calls with a rich summary row:
  * Target harness badge (`agentId`), `role`, `title`, and current `status` / `workState`.
  * Direct **"Inspect child"** button that opens `childSessionId` in the side pane.
  * Expandable settled `summary` block once complete.

### 3.5 Sidebar Session Grouping (`session-list.tsx`)
* Add optional `parentSessionId?: string | null` to `SessionSummary` (persisted in `apps/speckit-acp/src/registry/schema.ts` in a small follow-up) so `session-list.tsx` can either:
  * Nest delegated child sessions indented under their parent session row (collapsible), or
  * Show a subtle "Delegated" badge so top-level session history stays uncluttered.

---

## 4. Recommended Implementation Order for Next Session

1. **Persist `parentSessionId` on `SessionRow` / `SessionSummary`** (optional enhancement in `apps/speckit-acp/src/registry/` + `@speckit-studio/contracts/acp`) so delegation lineage survives gateway restarts and enables sidebar nesting.
2. **Expose browser delegation client + `useDelegatedTasks` hook** in `packages/client/src/browser.ts` and `apps/speckit-web/src/acp/use-delegated-tasks.ts`.
3. **Build `DelegatedTasksPanel` + side-by-side pane** in `apps/speckit-web/src/components/agent/` and wire into `agent-chat-page.tsx`.
4. **Enhance `tool-call-presenter.ts`** to format `delegate_task` / `task_status` / `task_cancel` tool calls with click-to-inspect links.
5. **Add UI tests** (`delegated-tasks-panel.test.tsx`, `use-delegated-tasks.test.ts`, and presenter tests in `tool-call-presenter.test.ts`) and verify with `pnpm --filter speckit-web typecheck && pnpm --filter speckit-web test`.

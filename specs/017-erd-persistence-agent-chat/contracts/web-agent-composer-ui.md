# UI Contract: ERD Multi-Conversation Agent Composer, Sidebar Navigation & Settings

**Feature**: `017-erd-persistence-agent-chat`  
**Design System**: Astryx (`@astryxdesign/core`) + existing Studio agent primitives (`AgentComposer`, `ConversationView`, `ChatLayout`, `ChatScrollButton`, `AgentPlan`, `EndedSessionBanner`).

---

## 1. Studio Settings: Independent ERD Server URL (`ConnectionPanel`)

- Storage key: `localStorage["speckit_studio_erd_url"]` via `loadSavedErdUrl()` / `saveErdUrl()` in `apps/speckit-web/src/api.ts`.
- Default value: `""` (empty string → same-origin via Vite proxy `/v1/erd` → `http://127.0.0.1:8768`).
- `ConnectionPanel` (`apps/speckit-web/src/components/settings/connection-panel.tsx`) adds an **ERD Server URL** `TextInput` right below **Sandbox Server URL**:
  - Label: `"ERD Server URL"`
  - Placeholder: `"Same origin (proxied to http://127.0.0.1:8768)"`
  - Saved atomically alongside REST API URL, API key, ACP Gateway URL, and Sandbox URL via `onSaveConnection(url, token, acpUrl, sandboxUrl, erdUrl)`.
- `App` instantiates `erdClient = useMemo(() => (token ? createErdClient(erdUrl, token) : null), [erdUrl, token])` and passes it to `ErdPage` and `AppSideNav`.
- If `speckit-erd` is offline while `speckit-rest` is online, Studio's rest of the app continues working normally; the ERD page displays a clear structured error banner with a **Retry** button and link to Settings.

---

## 2. Left Sidebar Navigation (`AppSideNav` + `ErdProjectNavItem`)

Under the sidebar's **ERD Designer** section:
- **"All Schema Projects"** entry remains at the top.
- Each ERD project renders via a dedicated `ErdProjectNavItem` component (mirroring `ProjectNavItem` and `ProjectSessionNavItems`):
  - **Project row**: Database icon, `<name> (<tableCount>)`, active highlight when selected, and hover/trailing **New Chat** (`+` / `MessageSquarePlus`) `IconButton` (disabled in read-only mode).
  - **Nested conversation rows** (loaded via `GET /v1/erd/conversations` and refreshed whenever conversations change):
    - Displays up to the project's non-archived conversations sorted by `lastActivityAt DESC`.
    - Each row shows the conversation title, active highlight when `route.page === "erd" && route.projectId === project.id && activeConversationId === conv.id`, busy/live dot when the bound `gatewaySessionId` is active/busy in `speckit-acp`, and a row overflow menu:
      - **Rename** (inline/dialog rename → `PATCH /v1/erd/projects/:projectId/conversations/:id`)
      - **Archive** (`PATCH` `{ isArchived: true }`)
      - **Delete** (confirmation dialog → `DELETE ?confirm=true` + best-effort `gateway.deleteSession(gatewaySessionId)`).
    - Clicking a conversation navigates to `#/erd/<projectId>?inspector=agent&session=<conversationId>`.
    - Clicking **New Chat** navigates to `#/erd/<projectId>?inspector=agent&session=new` (opening the AI Agent tab ready for a fresh conversation).

---

## 3. ERD AI Agent Tab (`ErdAgentPanel` + `useErdConversations`)

Replaces the bare `<TextArea>` + plain text loop with Studio's full Agent Composer & Conversation View:

### 3.1 Layout Anatomy (top to bottom inside the resizable right inspector panel)

1. **Conversation Header Bar**:
   - `Selector` dropdown listing the project's persisted conversations (`"New Chat"` option + all saved `ErdConversationSummary` items).
   - **New Chat** `IconButton` (`Plus`), **Rename** `IconButton` (`Pencil`), and **Delete** `IconButton` (`Trash2`, confirmation dialog).
   - Compact status `Badge`: shows bound harness label (e.g., `OpenCode`) or `"Draft"` before first prompt, plus tooltip showing the saved `harnessSessionId` prefix for transparency.
2. **ERD Context & Starters Strip** (compact, collapsible):
   - `SegmentedControl`: `Selected Table` | `Sub-Diagram` | `Project Summary` + live scope summary badge.
   - Collapsible **Prompt Starters** chips (clicking fills `chat.setDraft(...)` so the user can review/edit before pressing Enter in `AgentComposer`).
3. **Pending Change Proposals Banner/Drawer** (when `proposals.filter(p => p.status === "pending").length > 0`):
   - Shows pending `ErdProposalReview` cards (filtering or tagging those originating from the active conversation) with Approve / Reject / selective operation checkboxes.
4. **Rich Conversation Transcript (`ChatLayout` + `ConversationView` + `ChatScrollButton`)**:
   - Uses Studio's exact `ConversationView` component:
     - Renders rich Markdown via `AgentMarkdown` (tables, headings, fenced code blocks, lists — fixing the raw Markdown dump in the screenshot).
     - Displays streaming tool calls via `ActivityTree`, live `AgentPlan`, permission prompts, and interactive `QuestionCard`s.
     - Displays `EndedSessionBanner` when a saved harness session cannot be resumed, offering one-click "Start Continuation".
   - **Interactive Entity Jump Bar** (below transcript / above composer when assistant replies contain `[[table:name]]` or `[[column:table.col]]` tokens):
     - Renders clickable `Jump: <table>` chips that select and focus the table on the ERD canvas & Detail inspector.
     - If an assistant reply contains a fenced ```` ```erd-proposal ```` JSON block (zero-MCP fallback), shows a **"Stage Proposal"** button.
5. **Studio `AgentComposer` (docked at bottom)**:
   - Reuses `<AgentComposer />` directly from `apps/speckit-web/src/components/agent/agent-composer.tsx`:
     - Harness selector, model/mode/config options, launch options, image attachment drawer (when vision-capable), Submit / Stop button, keyboard Enter-to-send, and read-only guard.
   - On submit:
     - Wraps the outgoing prompt payload with the structured `[ERD Context Scope: ... | Project: ... | Conversation: ... | Revision: ...]` header while keeping the user's visible draft clean.
     - On first turn of a draft conversation, persists the new `erd_conversations` row (`gatewaySessionId`, `harnessSessionId: session.agentSessionId`, `agentId`, `agentLabel`, `title`, `defaultScope`, `status: "ready"`).
     - On every turn completion (`onTurnFinished`), syncs updated `harnessSessionId`, `title`, and `lastActivityAt` to `apps/speckit-erd` AND refreshes pending Change Proposals.

### 3.2 Exact Harness Session Reload Sequence (Opening an ERD Project / Selecting a Conversation)

1. User opens `#/erd/<projectId>?inspector=agent&session=<conversationId>` (or opens `#/erd/<projectId>` and switches to the AI Agent tab, which selects the project's most recently active conversation if one exists).
2. `useErdConversations` reads the target `ErdConversationSummary` from `apps/speckit-erd`.
3. Resolution order:
   - If `conversation.gatewaySessionId` exists in `speckit-acp`'s session list for `erd:<projectId>` → select that session in `useAgentChat` (which attaches if live or calls `POST /v1/acp/sessions/:id/reopen` automatically).
   - Else if `conversation.harnessSessionId` and `conversation.agentId` exist (e.g., `speckit-acp` registry was wiped/reset) → call `gateway.createSession({ projectId: "erd:<projectId>", agentId: conversation.agentId, restoreAgentSessionId: conversation.harnessSessionId })`, then `PATCH /v1/erd/projects/:projectId/conversations/:id` with the new `gatewaySessionId`, and attach to the restored stream!
   - Else if `conversation.status === "draft"` → show empty composer ready to start a new harness session on first prompt.
   - If restoration fails (harness deleted its local session) → display `EndedSessionBanner` with a **Start Continuation** button that creates a fresh session in the same conversation or a new conversation without losing project state.

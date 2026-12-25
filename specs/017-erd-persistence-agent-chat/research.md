# Research & Architectural Decisions: ERD Relational Persistence & Multi-Conversation Agent Composer

**Feature**: `017-erd-persistence-agent-chat`  
**Date**: 2026-12-06

## R1. NestJS + Fastify + Drizzle + SQLite Stack in `apps/speckit-erd`

- **Decision**: Build `apps/speckit-erd` as a standalone NestJS 12 (`@nestjs/platform-fastify`, Fastify 5) ESM TypeScript application backed by `better-sqlite3` (`13.2.0`) and `drizzle-orm` (`0.45.4`) with `drizzle-kit` (`0.31.11`) migrations (paired with `.down.sql` rollback files).
- **Rationale**:
  - Matches `apps/speckit-rest` (NestJS 12 + Fastify 5 + Zod validation + `@scalar/fastify-api-reference` + structured `ApiExceptionFilter`) and `apps/speckit-acp` (`better-sqlite3` + `drizzle-orm` + WAL mode + `0700`/`0600` owner-only file permissions + `assertNotNewer` forward-version guard).
  - Requires **zero new third-party packages** outside versions already verified and pinned in the monorepo.
  - Supports `:memory:` SQLite databases for fast, deterministic Vitest integration tests without touching disk or network.
- **Alternatives considered**:
  - Keeping ERD inside `apps/speckit-rest` with SQLite: rejected because the user explicitly requested a dedicated NestJS app in `apps/speckit-erd` and independent service URL in Studio Settings.
  - PostgreSQL/external DB: rejected because Spec Kit Studio is a local-first tool with zero external DB setup and the user specifically requested Drizzle with SQLite.

## R2. Service Port, Proxy, and Authentication Boundary

- **Decision**:
  - Bind `apps/speckit-erd` to `127.0.0.1:8768` by default (`SPECKIT_ERD_HOST`, `SPECKIT_ERD_PORT`), following Studio's contiguous port allocation (`8765` rest, `8766` acp, `8767` sandbox, `8768` erd).
  - Add `/v1/erd` proxy rule in `apps/speckit-web/vite.config.ts` (before `/v1`) targeting `VITE_SPECKIT_ERD_URL || http://127.0.0.1:8768`, and add an **ERD Server URL** field in Studio Settings (`localStorage["speckit_studio_erd_url"]`, blank = same-origin Vite proxy) matching ACP Gateway and Sandbox.
  - Reuse Studio's flat API-key authentication (`Authorization: Bearer <key>`), SHA-256 constant-time comparison, and Origin/CSRF validation. Default key lookup reads `SPECKIT_ERD_API_KEY` / `SPECKIT_ERD_API_KEYS` / `SPECKIT_ERD_API_KEY_FILE`, falling back to `SPECKIT_REST_API_KEY` / `SPECKIT_REST_API_KEY_FILE` / `$XDG_STATE_HOME/speckit-rest/api-key` so local users keep a single Studio API key across all four services.
- **Rationale**:
  - Delivers true independent service deployment (Q3: B) with zero friction for local dev/preview users who already have a Studio API key.
  - Complies strictly with Constitution Principle II (loopback default, configurable bind host, Origin/CSRF check, fail-closed API-key auth).
- **Alternatives considered**:
  - Proxying `/v1/erd/*` through `speckit-rest`: rejected per user decision Q3: B.
  - Separate mandatory API key per service: rejected because Studio already uses a single shared API key across `speckit-rest`, `speckit-acp`, and `speckit-sandbox`.

## R3. Harness Agent Session ID Persistence & Deterministic Reload

- **Decision**:
  - Persist an `erd_conversations` table in `apps/speckit-erd` storing BOTH `gateway_session_id` (the `speckit-acp` session ID) AND `harness_session_id` (the underlying ACP agent's `agentSessionId`, e.g., opencode / Claude Code / agy conversation ID), plus `agent_id`, `agent_label`, `title`, `default_scope`, `status`, `is_archived`, and `last_activity_at`.
  - Expose additive optional `agentSessionId?: string | null` on `speckit-acp`'s `SessionSummary` (already stored in `agent_sessions.agent_session_id`) and support optional `restoreAgentSessionId?: string` on `POST /v1/acp/sessions` so that:
    1. Normal reopen path: When the user selects an ERD conversation, Studio checks `speckit-acp` by `gateway_session_id` and calls `POST /v1/acp/sessions/:id/reopen` (replaying/resuming the harness session).
    2. Disaster/cache-cleared recovery path: If `speckit-acp` returns `404` for `gateway_session_id` (e.g., `speckit-acp` SQLite was reset) but `erd_conversations.harness_session_id` + `agent_id` exist in `apps/speckit-erd`, Studio calls `POST /v1/acp/sessions` with `restoreAgentSessionId: conversation.harnessSessionId` so `speckit-acp` re-registers and invokes ACP `session/load` or `session/resume` directly against the exact saved harness session ID, then updates `erd_conversations.gateway_session_id`!
    3. Graceful fallback: If the harness itself reports the session no longer exists, Studio displays an inline `EndedSessionBanner` explaining the session cannot be resumed and provides a one-click "Start Continuation" action without losing the conversation record or schema.
- **Rationale**:
  - Directly fulfills the user's explicit requirement: *"each project must be save harness agent session id so when we open erd project we can load correct harness sessions"*.
  - Honors Constitution "No transcript hoarding": full message transcripts remain owned by the agent harness and streamed via ACP, while `apps/speckit-erd` durably owns the project-to-conversation-to-harness-session mapping.
- **Alternatives considered**:
  - Storing only `gateway_session_id` in `speckit-erd`: fragile if `speckit-acp` state is reset or moved; saving `harness_session_id` makes the ERD DB authoritative.
  - Duplicating raw message transcripts into SQLite: violates Constitution's "No transcript hoarding" rule and diverges from ACP live streaming.

## R4. Reusing Studio's `AgentComposer` & `ConversationView` in `ErdAgentPanel`

- **Decision**:
  - Refactor `ErdAgentPanel` to compose Studio's existing `ChatLayout`, `ConversationView`, `ChatScrollButton`, `AgentPlan`, `EndedSessionBanner`, and `AgentComposer` powered by `useAgentChat` (scoped to `projectId: "erd:" + projectId` with `isGroup: true` so Docker Sandbox is disabled for non-git ERD workspaces).
  - Add an ERD prompt-transform hook/callback (or prefix wrapper in `useAgentChat` / `ErdAgentPanel`) so the user sees their clean prompt in `AgentComposer` while the dispatched turn carries the ERD Context Scope header (`Selected Table` / `Sub-Diagram` / `Project Summary`, project ID, revision) and entity-citation/proposal instructions.
  - Layer ERD-specific affordances cleanly without duplicating chat primitives:
    1. **Conversation header bar** at the top of the AI Agent tab: Conversation selector dropdown (`Selector`), "New Chat" button, Rename/Delete buttons, and active harness session status badge.
    2. **ERD Scope & Starters bar**: Compact `SegmentedControl` (`Selected Table`, `Sub-Diagram`, `Project Summary`) + collapsible prompt starter chips that populate `chat.setDraft(...)` or submit directly.
    3. **Entity Jump & Fenced Proposal bar**: Scans assistant replies in `chat.live.transcript.items` for `[[table:name]]` / `[[column:table.col]]` tokens (rendering clickable jump buttons to focus the table on canvas/inspector) and for fallback ```` ```erd-proposal ```` JSON blocks.
    4. **Pending Proposals drawer/list**: Auto-refreshes via `onTurnFinished` and displays `ErdProposalReview` cards linked to the current conversation.
  - Sync `useErdConversations` bidirectionally with `apps/speckit-erd`: when `useAgentChat` creates a new session or updates a session's `agentSessionId` / `title` / `lastActivityAt`, persist/upsert the `erd_conversations` row in `apps/speckit-erd`.
- **Rationale**:
  - Eliminates the raw Markdown dump and bare `<textarea>` shown in the user's screenshot.
  - Reuses 100% of Astryx-styled, accessible, tested `AgentComposer` & `ConversationView` components (harness picker, model/mode/config options, image attachments, stop/cancel, Markdown tables/code blocks, activity tree, permission requests, questions).
- **Alternatives considered**:
  - Re-implementing Markdown rendering and harness selectors inside `ErdAgentPanel`: violates Constitution Principle V (no duplicate UI components) and creates drift from `AgentChatPage`.

## R5. Sidebar Navigation for ERD Project Conversations (Q1: A)

- **Decision**:
  - Create `ErdProjectNavItem` in `apps/speckit-web/src/components/erd/erd-project-nav-item.tsx` mirroring `ProjectNavItem` (`apps/speckit-web/src/components/shell/project-nav-item.tsx`).
  - Under the sidebar's **ERD Designer** section, each ERD project renders an expandable row with:
    - Project selection click → opens `#/erd/<projectId>`
    - "+" New Chat icon button → opens `#/erd/<projectId>?inspector=agent` in fresh unstarted conversation mode
    - Nested list of that ERD project's persisted `ErdConversationSummary[]` (sorted newest-first, matching `ProjectSessionNavItems` style with active highlight, busy indicator, and context menu for Rename / Archive / Delete).
    - Clicking a nested conversation navigates to `#/erd/<projectId>?inspector=agent&session=<conversationId>`, automatically focusing the AI Agent tab and loading that exact conversation's saved harness session.
- **Rationale**:
  - Directly satisfies Q1: A and matches the exact mental model users already have for Spec Kit projects and Project Groups in the Studio sidebar.

## R6. Retiring Legacy JSON ERD Persistence in `apps/speckit-rest` (Q2: B)

- **Decision**:
  - Remove `apps/speckit-rest/src/modules/erd/` and its `ErdModule` wiring from `apps/speckit-rest/src/app.module.ts`, `openapi.ts`, and `projects.controller.ts` (`includeErd` lookup moves to `speckit-acp` querying `apps/speckit-erd` directly).
  - Keep pure domain logic (codecs for DBML/SQL/Markdown/JSON/`.drawio`, validator diagnostics, blast-radius calculator, schema op engine) cleanly moved into `apps/speckit-erd/src/modules/erd/` backed by Drizzle SQLite repositories.
- **Rationale**:
  - User explicitly confirmed Q2: B ("no need to care of previous json I don't need it"). Removing the old JSON module prevents split-brain persistence and dead code (SWE 2.0 §4.1).

## R7. Relational Normalization vs. Performance for 1,000+ Tables

- **Decision**:
  - Store all canonical schema entities in normalized relational SQLite tables (`erd_projects`, `erd_namespaces`, `erd_domains`, `erd_enums`, `erd_tables`, `erd_columns`, `erd_indexes`, `erd_constraints`, `erd_relationships`) and all sub-diagram layouts in normalized tables (`erd_diagrams`, `erd_diagram_nodes`, `erd_diagram_frames`, `erd_diagram_notes`), plus `erd_snapshots`, `erd_proposals`, and `erd_conversations`.
  - Use SQLite `better-sqlite3` synchronous transactions (`db.transaction(...)`) for atomic multi-op commits with optimistic concurrency (`UPDATE erd_projects SET revision = revision + 1 WHERE id = ? AND revision = ?`).
  - Use targeted composite SQLite indexes on `(project_id, name)`, `(table_id, sort_order)`, `(project_id, domain_id)`, `(project_id, source_table_id)`, `(project_id, target_table_id)`, `(diagram_id, table_id)`, and `(project_id, is_archived, last_activity_at)` so searching 1,000+ tables or loading 1-hop/2-hop neighborhoods executes in single-digit milliseconds via indexed SQL queries rather than full-document scans.
  - Keep lightweight derived agent scratch files (`catalog-summary.json`, `domains/*.json`) synchronized under `<SPECKIT_ERD_STATE_DIR>/workspaces/<projectId>/` on project mutations so ACP harnesses can inspect workspace files if MCP is disabled, while SQLite remains the sole source of truth.
- **Rationale**:
  - Satisfies Constitution Principle IV (single-column `id` PKs, `created_at`/`updated_at`, explicit column selects, parameterized Drizzle queries, reversible `.down.sql` migrations) and SC-007 (<500ms search on 1,000+ tables).

# Feature Specification: ERD Relational Persistence & Multi-Conversation Agent Composer

**Feature Branch**: `017-erd-persistence-agent-chat`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "AI agent should be using our agent composer and each project of erd should be can have mutiple chat conversation and and erd should be fully persistency in database. you can create nestjs server app in apps/speckit-erd and using drizzle with sqlite, each project must be save harness agent session id so when we open erd project we can load correct harness sessions."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Full-Featured Agent Composer & Rich Conversation Experience in ERD Workspace (Priority: P1)

As a database architect working inside an ERD schema project, I want the ERD AI Agent tab to use Studio's full-featured Agent Composer and rich conversation view—instead of a plain text box and unformatted raw text—so I can pick my preferred agent harness, model, and mode, attach reference images or diagrams, stop an in-flight run, read properly formatted Markdown tables and code blocks, see live tool activity and agent questions, and click directly from cited entities to the canvas or inspector.

**Why this priority**: The current ERD AI tab renders raw Markdown symbols as plain text and lacks harness/model selection, stop controls, image attachments, and rich streaming feedback, which degrades the core AI-assisted schema design loop.

**Independent Test**: Open any ERD project, switch to the AI Agent tab, choose an available harness/model in the Agent Composer, submit a schema design prompt (with an ERD context scope selected), observe formatted Markdown tables/headings, live tool activity, clickable entity jump buttons, and an actionable Change Proposal review card, and cancel an in-flight turn using the Stop button.

**Acceptance Scenarios**:

1. **Given** an open ERD project with an active AI harness available, **When** the user opens the AI Agent tab, **Then** the workspace presents Studio's standard Agent Composer (harness picker, model/mode/config options, image attachment support, submit/stop controls) alongside the ERD context scope selector (`Selected Table`, `Sub-Diagram`, `Project Summary`) and ERD prompt starters.
2. **Given** the user submits a prompt asking the agent to design or audit entities, **When** the agent responds with Markdown headings, tables, code blocks, and `[[table:name]]` / `[[column:table.col]]` entity citations, **Then** the conversation view renders formatted rich Markdown (never raw pipe tables or `#`/`**` syntax), displays live tool/activity status, and provides clickable jump actions for every valid cited table.
3. **Given** the agent stages a Change Proposal during a turn, **When** the turn completes, **Then** the pending proposal automatically appears for human review and approval without requiring a manual page refresh.
4. **Given** an agent turn is actively streaming, **When** the user clicks Stop in the Agent Composer, **Then** the active run cancels cleanly and the composer returns to a ready state.
5. **Given** a read-only environment or offline agent gateway, **When** the user opens the AI Agent tab, **Then** the composer is disabled or displays a clear offline/retry status banner while still allowing inspection of existing saved conversations.

---

### User Story 2 - Multiple Persisted Chat Conversations & Harness Session Restoration per ERD Project (Priority: P1)

As a database architect designing a large multi-domain schema over days or weeks, I want each ERD project to support multiple separate chat conversations (for example, "Authentication Design", "Billing & Ledger", and "Index Audit"), with every conversation's harness agent session identifier durably saved against that ERD project, so that whenever I reopen the ERD project or switch conversations—even after refreshing the browser or restarting services—Studio loads the exact harness sessions belonging to that project and resumes context accurately.

**Why this priority**: Production schema design spans many distinct topics and multi-day iterations. Ephemeral single-chat state loses architectural rationale, prevents separating domain discussions, and fails to reconnect to the correct underlying harness session on reload.

**Independent Test**: Create two distinct chat conversations inside ERD Project A ("Auth" and "Billing") and one conversation inside ERD Project B. Send prompts in each, reload the browser and restart the ERD service, reopen Project A, verify only Project A's two conversations appear with their saved harness session identifiers intact, select "Auth", verify the original harness session reloads/reopens with its prior context, and confirm Project B's conversation never leaks into Project A.

**Acceptance Scenarios**:

1. **Given** an open ERD project, **When** the user starts a new conversation and sends a first prompt, **Then** the system creates a persisted conversation record linked to that ERD project, saves both the gateway session identifier and the underlying harness agent session identifier (when provided by the harness), and assigns a clear title (auto-titled or derived from the prompt).
2. **Given** an ERD project with multiple saved conversations, **When** the user creates another conversation or switches between existing conversations, **Then** each conversation maintains an independent transcript, harness session binding, and context scope without cross-contaminating other conversations.
3. **Given** an ERD project with saved conversations, **When** the user navigates away, refreshes the browser, or restarts Studio services and reopens that ERD project, **Then** the system loads the project's persisted conversation list from the database and reattaches or reopens the exact saved harness session when a conversation is selected.
4. **Given** a saved ERD conversation, **When** the user renames, archives, or deletes the conversation (with confirmation for destructive deletion), **Then** the update persists durably in the ERD database and reflects immediately in the conversation list.
5. **Given** a saved harness session whose underlying runtime can no longer be replayed (e.g., harness cleared local state or expired), **When** the user selects that conversation, **Then** the workspace clearly informs the user of the ended/unresumable session state and lets them inspect saved metadata or start a fresh continuation without crashing or losing the project's schema.
6. **Given** multiple ERD projects and regular Spec Kit code repositories exist in Studio, **When** the user opens ERD Project A, **Then** only conversations belonging to ERD Project A are shown; conversations from other ERD projects or code repositories never appear.
7. **Given** the user wants to browse an ERD project's conversations, **When** viewing Studio, **Then** conversations are accessible **both** nested under each ERD project in the left Studio sidebar (mirroring Spec Kit project sessions, including a "New Chat" action and active selection highlight) **and** inside the ERD workspace's AI Agent tab (via a conversation switcher header and "New Chat" control).

---

### User Story 3 - Dedicated Database-Backed ERD Persistence Service (Priority: P1)

As a Studio user and operator, I want all ERD schema design data—projects, namespaces, domains, enums, tables, columns, indexes, constraints, relationships, sub-diagrams, canvas node/frame/note layouts, snapshots, change proposals, and project chat session links—stored durably in a dedicated relational database service rather than loose JSON files, so large schemas (up to 1,000+ tables) remain consistent under concurrent edits, survive restarts cleanly, and support fast indexed queries and rollback-safe schema migrations.

**Why this priority**: File-based JSON snapshots rewrite entire documents on every edit, risk partial corruption or contention under concurrent human and AI activity, and cannot cleanly index per-project conversations, harness session mappings, or large catalogs.

**Independent Test**: Create an ERD project, author domains, tables, columns, indexes, relationships, sub-diagrams, sticky notes, snapshots, change proposals, and multiple agent conversations; restart the dedicated ERD service; verify every entity, canvas coordinate, snapshot, proposal status, and saved harness session identifier reloads identically with zero data loss and full revision conflict protection.

**Acceptance Scenarios**:

1. **Given** a newly initialized ERD service, **When** a user creates an ERD project and adds namespaces, domains, enums, tables, columns, indexes, constraints, and relationships, **Then** all records persist transactionally in the relational database with stable identifiers and creation/update timestamps.
2. **Given** a user edits canvas coordinates, domain frames, sticky notes, viewport, or sub-diagrams, **When** the page is refreshed or the ERD service restarts, **Then** all visual layout state restores identically.
3. **Given** two concurrent edits (for example, a human edit and an AI proposal apply) target the same ERD project revision, **When** the second write arrives with a stale revision number, **Then** the service rejects the stale write with an explicit conflict error and preserves atomic consistency across all affected records.
4. **Given** a user duplicates or deletes an ERD project (with explicit confirmation on delete), **When** the operation finishes, **Then** duplication clones the schema and sub-diagrams cleanly into a new isolated project (without sharing mutable session links), and deletion cascades cleanly to remove all child schema entities, diagrams, proposals, snapshots, and conversation links for that project.
5. **Given** an ERD project with 1,000+ tables, **When** the user searches tables/columns, switches sub-diagrams, or lists conversations, **Then** indexed queries return filtered results promptly without loading unrelated projects into memory.
6. **Given** the dedicated ERD service starts against a clean data directory, **When** no database exists yet, **Then** it initializes a fresh relational database automatically via versioned migrations with zero legacy JSON migration required.
7. **Given** Studio's web client and AI tooling connect to the dedicated ERD service, **When** a user configures Studio connections, **Then** Studio provides an independent ERD Server URL setting in Studio Settings (alongside the REST API, ACP Gateway, and Sandbox URLs, with a sensible local loopback default) and connects directly to the dedicated ERD service without proxying through the main Studio REST API.

---

### User Story 4 - Seamless AI Tooling & Human-Gated Proposal Loop on Database-Backed Storage (Priority: P2)

As a database architect collaborating with an AI agent across multiple conversations, I want the AI agent's schema inspection and proposal tools to read directly from the dedicated relational ERD store and record which conversation/session proposed each change, so every proposal stays auditable, conflict-checked, and safely reviewable before modifying canonical schema tables.

**Why this priority**: Linking proposals to their originating conversation and backing all AI read/propose operations with the relational database closes the loop between multi-conversation chat and trustworthy human-gated schema evolution.

**Independent Test**: In Conversation 1 of an ERD project, ask the agent to inspect a table neighborhood and stage a Change Proposal; verify the proposal is stored in the ERD database referencing Conversation 1's session ID, review and apply it, undo if needed, and verify Conversation 2 immediately sees the updated schema revision.

**Acceptance Scenarios**:

1. **Given** an AI agent connected to an ERD project, **When** it searches the schema, inspects a table neighborhood, lists diagnostics, or stages a Change Proposal, **Then** all operations execute against the dedicated ERD database service scoped strictly to that ERD project.
2. **Given** an AI agent stages a Change Proposal from Conversation A, **When** the proposal is stored and shown in the review UI, **Then** the proposal records its originating conversation/session reference, base revision, operation list, and validation/blast-radius summary, and never mutates canonical tables until a human explicitly approves it.
3. **Given** a user approves a proposal in Conversation A, **When** the user switches to Conversation B in the same project, **Then** Conversation B's context reflects the newly committed schema revision.

---

### Edge Cases

- **Unreachable or restarting ERD service**: If the dedicated ERD service is temporarily unavailable, the UI displays a clear structured error with retry rather than silently showing an empty project list or discarding unsaved composer input.
- **Harness session unavailable or deleted externally**: If a persisted conversation references a harness session ID that the agent gateway no longer knows (e.g., gateway state was wiped), selecting that conversation does not crash; it surfaces a clear banner explaining the session cannot be resumed and offers a one-click "Start New Continuation" action while preserving conversation metadata.
- **Orphaned or failed first turn**: If a user creates a new conversation and the harness fails before producing a harness session ID, the failed state is clearly displayed and does not leave unremovable broken entries in the project's conversation list.
- **Concurrent editing of the same conversation across tabs**: If the same ERD project is open in two browser tabs, conversation list refreshes reflect newly created, renamed, or deleted conversations without duplicating session records.
- **Project deletion with active agent run**: Deleting an ERD project while an AI conversation is active cancels or detaches any associated live session cleanly and removes all database records for that project without affecting any other ERD project.
- **Large schemas and long conversations**: Projects with 1,000+ tables and 20+ conversations must paginate or bound list responses so opening a project remains responsive.
- **Unauthorized or cross-origin requests**: Unauthenticated requests to the ERD service or requests attempting to access a conversation belonging to a different ERD project must fail closed with explicit error codes (`401`/`403`/`404`).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide a dedicated ERD backend service with full relational database persistence for all ERD project data: projects, namespaces, domains, enums, tables, columns, indexes, constraints, relationships, sub-diagrams, canvas nodes, domain frames, sticky notes, snapshots, change proposals, and project chat conversations.
- **FR-002**: Every persisted relational entity MUST have a stable single-column primary key (`id`) and lifecycle timestamps (`created_at`, `updated_at`), and database schema changes MUST be managed via append-only, reversible migrations.
- **FR-003**: All schema mutations, proposal applications, snapshot restorations, and project duplications MUST execute transactionally with optimistic revision concurrency checks, returning a structured conflict error on stale revisions without partial writes.
- **FR-004**: The ERD AI Agent panel MUST reuse Studio's standard Agent Composer (including harness selection, model/mode/configuration options, image attachments when supported by the selected harness, submit/stop controls, and keyboard shortcuts) rather than a bespoke plain text area.
- **FR-005**: The ERD AI Agent panel MUST render conversations using Studio's rich conversation presentation (formatted Markdown including tables, headings, lists, and code blocks; streaming tool/activity indicators; agent plans; permission requests; interactive questions; and scroll-to-latest navigation) while retaining clickable entity jump actions for valid `[[table:name]]` and `[[column:table.col]]` references and inline/pending Change Proposal review.
- **FR-006**: Each ERD project MUST support creating, listing, switching between, renaming, archiving, and deleting multiple independent chat conversations.
- **FR-007**: Each ERD project conversation MUST durably persist its linkage to the ERD project along with its gateway session identifier, harness identifier, underlying harness agent session identifier (when reported by the harness), display title, optional context scope defaults, status, and last-activity timestamp.
- **FR-008**: When a user opens an ERD project (including after a browser reload or service restart), the system MUST load the project's saved conversations from the ERD database and reattach or reopen the exact saved harness session when the user opens or resumes a conversation.
- **FR-009**: ERD project conversations MUST be strictly isolated per ERD project: listing, loading, sending prompts, or staging proposals in one ERD project MUST NEVER read or mutate conversations or schemas belonging to another ERD project or any Spec Kit code repository.
- **FR-010**: The ERD workspace MUST preserve ERD-specific AI ergonomics alongside the Agent Composer: context scope selection (`Selected Table`, `Sub-Diagram`, `Project Summary`), quick ERD prompt starters, automatic Change Proposal refresh on turn completion, and fallback parsing for fenced proposal blocks when structured schema tools are unavailable.
- **FR-011**: Change Proposals persisted in the ERD database MUST optionally record the originating ERD conversation/session identifier and MUST remain human-gated (never mutating canonical schema tables until explicitly reviewed and approved).
- **FR-012**: All ERD service endpoints MUST fail closed behind Studio's API-key authentication boundary, validate and size-bound all untrusted payloads, enforce origin checks for browser-facing calls, and return structured error envelopes (`{ error: { code, message, details? } }`).
- **FR-013**: Read-only mode MUST prevent creating/deleting conversations, sending prompts, or mutating ERD records while still permitting users to view persisted schemas, diagrams, proposals, and conversation history.
- **FR-014**: Destructive operations (deleting an ERD project, deleting a conversation with history, or applying destructive schema changes) MUST require explicit user confirmation.
- **FR-015**: ERD project conversations MUST be browsable, selectable, and creatable **both** in the left Studio sidebar (nested under each ERD project, mirroring Spec Kit project session lists) **and** inside the ERD workspace's AI Agent tab (via a conversation switcher and "New Chat" action).
- **FR-016**: The dedicated ERD service MUST initialize a clean relational database from scratch via versioned migrations on first startup; no automatic migration or backward-compatibility bridge for legacy JSON ERD files is required, and superseded JSON ERD file storage SHOULD be removed to avoid split-brain persistence.
- **FR-017**: Studio MUST expose an independent ERD service URL configuration in Studio Settings (defaulting to a local loopback address, alongside existing REST, ACP, and Sandbox URLs) so Studio Web, ACP workspace resolution, and MCP ERD tooling connect directly to the dedicated ERD service.

### Key Entities *(include if feature involves data)*

- **ERD Project**: Standalone isolated schema workspace (`id`, `name`, `description`, `revision`, `workspacePath`, timestamps). Owns all schema objects, sub-diagrams, snapshots, proposals, and chat conversations.
- **Canonical Schema Entities**: Normalized relational records belonging to an ERD Project—**Namespaces**, **Domains** (with color token), **Enums** (with ordered values), **Tables**, **Columns** (with type, nullability, PK order, uniqueness, default), **Indexes**, **Constraints**, and **Relationships** (with cardinality, referential actions, and column mappings).
- **Sub-Diagram & Layout Entities**: Named diagram views belonging to an ERD Project—**Sub-Diagrams** (mode, density, grid settings, viewport), **Diagram Nodes** (table placement coordinates), **Domain Frames** (bounds, collapse state), and **Diagram Notes** (annotation text, color, bounds).
- **Schema Snapshot**: Point-in-time frozen version of an ERD Project's schema at a specific revision with label and author metadata, supporting diffing and reversible restore.
- **Change Proposal**: Human-reviewed batch of structured schema operations scoped to an ERD Project and base revision, linked optionally to the originating **ERD Conversation**, with validation diagnostics, blast-radius summary, and lifecycle status (`pending`, `applied`, `rejected`, `superseded`).
- **ERD Conversation (Project Chat Session)**: Persisted conversation record belonging to exactly one ERD Project, storing `id`, `projectId`, `gatewaySessionId`, `harnessSessionId` (underlying agent harness session identifier), `agentId` / `agentLabel`, `title`, `defaultScope`, `status`, `isArchived`, `lastActivityAt`, and lifecycle timestamps.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of ERD schema entities, canvas layouts, snapshots, change proposals, and project conversation session links survive full service restarts and browser reloads with zero data loss.
- **SC-002**: Users can create and switch between at least 10 independent AI chat conversations within a single ERD project, and reopening any conversation restores its exact bound harness session in under 2 seconds when the harness is online.
- **SC-003**: 100% of Markdown formatting elements emitted by the ERD AI agent (headings, tables, lists, inline code, fenced code blocks) render as formatted rich output rather than raw Markdown syntax, while retaining clickable table jump actions for valid entity citations.
- **SC-004**: Users can select an agent harness, adjust available model/mode options, send prompts, and cancel an active turn inside the ERD AI Agent tab using the same composer interactions available in Studio's main Agent workspace, reducing learning curve to zero new composer patterns.
- **SC-005**: Cross-project isolation holds across 100% of conversation listing, session loading, and schema mutation operations—no conversation or session ID from Project A is ever visible or writable from Project B.
- **SC-006**: Concurrent writes targeting a stale schema revision are rejected 100% of the time with zero partial or corrupted relational records.
- **SC-007**: Searching entities or loading conversation lists in a project containing 1,000+ tables completes in under 500 milliseconds.

## Assumptions

- **Explicit technical direction from user request**: The user explicitly requested a dedicated NestJS backend application in `apps/speckit-erd` using Drizzle ORM with SQLite for full relational ERD persistence, reusing Studio's existing Agent Composer in `apps/speckit-web`, persisting each project's harness agent session IDs, surfacing ERD conversations in both the sidebar and AI Agent tab, starting fresh without migrating legacy JSON files, and connecting via an independent ERD Server URL in Studio Settings. Detailed architecture, schemas, module boundaries, and API contracts will be designed in `/speckit-plan`.
- **Harness session ownership**: Consistent with Studio's Constitution ("No transcript hoarding"), the underlying ACP agent harness remains the owner of full execution transcripts; the ERD database durably stores conversation metadata and the exact gateway + harness session identifiers required to reload/reopen each harness session accurately when an ERD project is opened.
- **Authentication reuse**: The dedicated ERD service reuses Studio's existing API-key authentication model (`Authorization: Bearer <key>`) and fail-closed security defaults (loopback bind by default, configurable host/port, origin validation).
- **Backward compatibility for ERD Designer features**: All existing ERD capabilities (draw.io-like canvas, Crow's Foot routing, semantic zoom, focus mode, domain frames, sticky notes, Detail View inspector, diagnostics, snapshots/diff, DBML/SQL/Markdown/JSON/`.drawio`/SVG/PNG import & export, and dark/light mode) remain intact when backed by the relational database.

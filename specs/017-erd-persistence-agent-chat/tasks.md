---

description: "Actionable, dependency-ordered task list for ERD Relational Persistence & Multi-Conversation Agent Composer"
---

# Tasks: ERD Relational Persistence & Multi-Conversation Agent Composer

**Input**: Design documents from `/specs/017-erd-persistence-agent-chat/`  
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/erd-service-api.md`, `contracts/web-agent-composer-ui.md`, `quickstart.md`

**Tests**: Included per Studio Constitution Principle III (Test-First Verification — write deterministic tests first, verify failure, then implement).

**Organization**: Tasks are grouped by user story in execution dependency order across the three P1 stories (**US3** Database-Backed ERD Service → **US2** Multi-Conversation & Harness Session Persistence → **US1** Full Agent Composer & Rich Conversation UI) followed by **US4** (P2 MCP/Proposal Tooling Loop) and Polish.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story traceability label (`[US1]`, `[US2]`, `[US3]`, `[US4]`)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Scaffold the dedicated `apps/speckit-erd` NestJS + Drizzle + SQLite workspace package and wire workspace orchestration & Vite dev proxy.

- [X] T001 Create `apps/speckit-erd/package.json` with NestJS 12, Fastify 5, `better-sqlite3`, `drizzle-orm`, `drizzle-kit`, `zod`, `@scalar/fastify-api-reference`, and build/dev/test/db scripts matching monorepo pinned versions
- [X] T002 [P] Create TypeScript, NestJS CLI, Drizzle Kit, and Vitest configs in `apps/speckit-erd/tsconfig.json`, `apps/speckit-erd/tsconfig.build.json`, `apps/speckit-erd/nest-cli.json`, `apps/speckit-erd/drizzle.config.ts`, and `apps/speckit-erd/vitest.config.ts`
- [X] T003 [P] Add `dev:erd` / `start:erd` and include `speckit-erd` in root `dev` & `start` scripts in `package.json` and add `speckit-erd` entry in `ecosystem.config.cjs`
- [X] T004 [P] Add `/v1/erd` proxy rule targeting `VITE_SPECKIT_ERD_URL || http://127.0.0.1:8768` before `/v1` in `apps/speckit-web/vite.config.ts`
- [X] T005 Run `pnpm install` to register `apps/speckit-erd` in the pnpm workspace lockfile

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core NestJS application shell, security boundary, Drizzle SQLite database engine & migrations, and standalone `BrowserErdClient` / `ErdClient` foundation.

**⚠️ CRITICAL**: Complete this phase before implementing any user story.

- [X] T006 Implement `SPECKIT_ERD_*` environment configuration loader (host `127.0.0.1`, port `8768`, stateDir, shared Studio API-key file fallback, readonly, allowedOrigins) in `apps/speckit-erd/src/common/config.ts` and DI tokens in `apps/speckit-erd/src/common/tokens.ts`
- [X] T007 [P] Implement structured `ApiError` helpers, global `ApiExceptionFilter` (`{ error: { code, message, details? } }`), and `ZodValidationPipe` in `apps/speckit-erd/src/common/errors.ts`, `apps/speckit-erd/src/common/api-exception.filter.ts`, and `apps/speckit-erd/src/common/zod-validation.pipe.ts`
- [X] T008 [P] Implement SHA-256 constant-time Bearer API-key authentication & Origin/CSRF validation guard in `apps/speckit-erd/src/common/auth.guard.ts`
- [X] T009 Define all 16 normalized Drizzle SQLite tables and indexes in `apps/speckit-erd/src/db/schema.ts` matching canonical definitions in `data-model.md`: `erd_projects` (`id`, `name`, `description`, `revision`, `workspace_path`, `created_at`, `updated_at`), `erd_namespaces` (`id`, `project_id`, `name`, `description`, `created_at`, `updated_at`), `erd_domains` (`id`, `project_id`, `name`, `description`, `color_token`, `created_at`, `updated_at`), `erd_enums` (`id`, `project_id`, `namespace_id`, `name`, `values_json`, `note`, `created_at`, `updated_at`), `erd_tables` (`id`, `project_id`, `namespace_id`, `domain_id`, `name`, `note`, `tags_json`, `created_at`, `updated_at`), `erd_columns` (`id`, `project_id`, `table_id`, `name`, `data_type`, `length`, `precision`, `scale`, `is_primary_key`, `pk_order`, `is_nullable`, `is_unique`, `is_auto_increment`, `default_value`, `note`, `sort_order`, `created_at`, `updated_at`), `erd_indexes` (`id`, `project_id`, `table_id`, `name`, `column_ids_json`, `is_unique`, `method`, `where_clause`, `created_at`, `updated_at`), `erd_constraints` (`id`, `project_id`, `table_id`, `name`, `kind`, `expression`, `column_ids_json`, `created_at`, `updated_at`), `erd_relationships` (`id`, `project_id`, `name`, `source_table_id`, `source_column_ids_json`, `target_table_id`, `target_column_ids_json`, `cardinality`, `is_identifying`, `on_delete`, `on_update`, `note`, `created_at`, `updated_at`), `erd_diagrams` (`id`, `project_id`, `name`, `mode`, `domain_ids_json`, `density`, `is_grid_visible`, `is_snap_to_grid`, `viewport_x`, `viewport_y`, `viewport_zoom`, `created_at`, `updated_at`), `erd_diagram_nodes` (`id`, `diagram_id`, `project_id`, `table_id`, `x`, `y`, `collapsed`, `created_at`, `updated_at`), `erd_diagram_frames` (`id`, `diagram_id`, `project_id`, `domain_id`, `label`, `color_token`, `x`, `y`, `width`, `height`, `collapsed`, `created_at`, `updated_at`), `erd_diagram_notes` (`id`, `diagram_id`, `project_id`, `text`, `color_token`, `x`, `y`, `width`, `height`, `created_at`, `updated_at`), `erd_snapshots` (`id`, `project_id`, `revision`, `label`, `author`, `schema_json`, `created_at`, `updated_at`), `erd_conversations` (`id`, `project_id`, `gateway_session_id`, `harness_session_id`, `agent_id`, `agent_label`, `title`, `default_scope`, `status`, `is_archived`, `last_activity_at`, `created_at`, `updated_at`), and `erd_proposals` (`id`, `project_id`, `conversation_id`, `session_id`, `title`, `rationale`, `base_revision`, `status`, `operations_json`, `validation_json`, `blast_radius_json`, `applied_revision`, `created_at`, `updated_at`)
- [X] T010 Generate append-only initial SQLite migration `apps/speckit-erd/drizzle/0000_erd_initial.sql` (plus Drizzle journal metadata under `apps/speckit-erd/drizzle/meta/`) and author paired rollback script `apps/speckit-erd/drizzle/0000_erd_initial.down.sql`
- [X] T011 Implement `openErdDatabase` (WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`, `0700`/`0600` owner-only permissions, `assertNotNewer` guard, `:memory:` mode for tests) in `apps/speckit-erd/src/db/database.ts` and NestJS `DatabaseModule` with `onApplicationShutdown` cleanup in `apps/speckit-erd/src/db/database.module.ts`
- [X] T012 Implement NestJS 12 + Fastify 5 bootstrap, root module, health/info controller, and OpenAPI `/docs` setup in `apps/speckit-erd/src/bootstrap.ts`, `apps/speckit-erd/src/app.module.ts`, `apps/speckit-erd/src/main.ts`, `apps/speckit-erd/src/index.ts`, `apps/speckit-erd/src/modules/meta/health.controller.ts`, and `apps/speckit-erd/src/modules/meta/openapi.ts`
- [X] T013 [P] Add standalone `BrowserErdClient` (`packages/client/src/erd-client.ts`) and Node `ErdClient` (`packages/client/src/erd-node-client.ts`), extend `packages/client/src/erd-types.ts` with `ErdConversationSummary`, `CreateErdConversationInput`, `UpdateErdConversationInput`, and `ErdServerInfo`, and re-export from `packages/client/src/browser.ts` and `packages/client/src/index.ts`

**Checkpoint**: `apps/speckit-erd` boots cleanly against `:memory:` or `<stateDir>/erd.db`, enforces API-key auth & Origin checks, serves `/healthz` and `/docs`, and `packages/client` exposes standalone ERD clients.

---

## Phase 3: User Story 3 - Dedicated Database-Backed ERD Persistence Service (Priority: P1) 🎯 MVP Core Backend

**Goal**: Persist 100% of ERD projects, normalized schema entities, sub-diagrams, snapshots, change proposals, and offline codecs in `apps/speckit-erd` SQLite with optimistic revision concurrency, expose an independent **ERD Server URL** in Studio Settings, and retire legacy JSON ERD storage in `apps/speckit-rest`.

**Independent Test**: Create an ERD project, author domains/tables/columns/indexes/relationships/diagrams/notes/snapshots/proposals, verify `409 version_conflict` on stale revisions, verify 1,000-table search performance and cascade delete, restart `speckit-erd`, and verify full persistence via `BrowserErdClient` pointed at the configured ERD Server URL.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US3 services/controllers.**

- [X] T014 [P] [US3] Write database lifecycle & migration tests (up/down migration round-trip, `assertNotNewer` forward-version rejection, FK cascade delete) in `apps/speckit-erd/test/database.test.ts`
- [X] T015 [P] [US3] Write project lifecycle & security integration tests (create, list, get, rename, duplicate without sharing sessions, `confirm=true` delete cascade, fail-closed `401` auth & `403 bad_origin`) in `apps/speckit-erd/test/erd-projects.test.ts`
- [X] T016 [P] [US3] Write schema, concurrency, sub-diagram, proposal, snapshot, codec & 1,000-table indexed search integration tests (`409 version_conflict`, atomic multi-op rollback, neighborhood 1/2-hop, DBML/SQL/Markdown/JSON/`.drawio` round-trip) in `apps/speckit-erd/test/erd-schema-and-concurrency.test.ts`

### Implementation for User Story 3

- [X] T017 [P] [US3] Create domain types and Zod validation DTOs in `apps/speckit-erd/src/modules/erd/erd.types.ts` and `apps/speckit-erd/src/modules/erd/erd.schemas.ts` enforcing all canonical field constraints from `data-model.md` (`erd_projects.id`/`name`/`description`/`revision`, `erd_domains.color_token`, `erd_columns.data_type`/`is_primary_key`/`is_nullable`/`sort_order`, `erd_indexes.method`, `erd_constraints.kind`, `erd_relationships.cardinality`/`on_delete`/`on_update`, `erd_diagrams.mode`/`density`, `erd_proposals.status`)
- [X] T018 [P] [US3] Port pure offline codecs (`dbml`, `sql`, `markdown`, `json`, `drawio`), deterministic schema validator, and blast-radius calculator into `apps/speckit-erd/src/modules/erd/codecs/`, `apps/speckit-erd/src/modules/erd/erd-validator.service.ts`, and `apps/speckit-erd/src/modules/erd/erd-impact.service.ts`
- [X] T019 [US3] Implement explicit-column Drizzle relational repository & transactional revision helper (`erd-repository.service.ts`) in `apps/speckit-erd/src/modules/erd/erd-repository.service.ts` covering all normalized reads, indexed SQL search, 1/2-hop neighborhood queries, and atomic revision-checked writes
- [X] T020 [US3] Implement `ErdProjectService`, `ErdWorkspaceSyncService` (derived non-authoritative scratch projection under `<stateDir>/workspaces/<projectId>`), and `ErdSchemaService` in `apps/speckit-erd/src/modules/erd/erd-project.service.ts`, `apps/speckit-erd/src/modules/erd/erd-workspace-sync.service.ts`, and `apps/speckit-erd/src/modules/erd/erd-schema.service.ts`
- [X] T021 [P] [US3] Implement `ErdDiagramService`, `ErdSnapshotService`, and `ErdProposalService` (recording optional `erd_proposals.conversation_id` and `erd_proposals.session_id` per `data-model.md`) in `apps/speckit-erd/src/modules/erd/erd-diagram.service.ts`, `apps/speckit-erd/src/modules/erd/erd-snapshot.service.ts`, and `apps/speckit-erd/src/modules/erd/erd-proposal.service.ts`
- [X] T022 [US3] Implement HTTP controllers (`ErdProjectsController`, `ErdSchemaController`, `ErdLifecycleController`) and wire `ErdModule` in `apps/speckit-erd/src/modules/erd/erd-projects.controller.ts`, `apps/speckit-erd/src/modules/erd/erd-schema.controller.ts`, `apps/speckit-erd/src/modules/erd/erd-lifecycle.controller.ts`, and `apps/speckit-erd/src/modules/erd/erd.module.ts`
- [X] T023 [US3] Wire independent **ERD Server URL** (`loadSavedErdUrl`, `saveErdUrl`, `createErdClient`) in `apps/speckit-web/src/api.ts`, add the **ERD Server URL** input to `apps/speckit-web/src/components/settings/connection-panel.tsx` and `apps/speckit-web/src/components/settings/settings-dialog.tsx` (updating `apps/speckit-web/src/components/settings/settings-dialog.test.tsx`), and switch `apps/speckit-web/src/app.tsx`, `erd-page.tsx`, `use-erd-workspace.ts`, `erd-top-bar.tsx`, `erd-dialogs.tsx`, and `erd-snapshots-panel.tsx` to use `BrowserErdClient`
- [X] T024 [US3] Retire superseded JSON ERD module from `apps/speckit-rest` by deleting `apps/speckit-rest/src/modules/erd/`, removing `ErdModule` from `apps/speckit-rest/src/app.module.ts`, removing ERD OpenAPI paths from `apps/speckit-rest/src/modules/meta/openapi.ts`, removing `includeErd` file lookup from `apps/speckit-rest/src/modules/projects/projects.controller.ts`, and removing superseded JSON ERD tests in `apps/speckit-rest/test/`

**Checkpoint**: User Story 3 is fully functional and independently verifiable — all ERD data persists in `apps/speckit-erd` SQLite, Settings configures ERD Server URL independently, and zero split-brain JSON files remain.

---

## Phase 4: User Story 2 - Multiple Persisted Chat Conversations & Harness Session Restoration per ERD Project (Priority: P1)

**Goal**: Persist multiple independent chat conversations per ERD project in `erd_conversations` (saving both `gateway_session_id` and `harness_session_id`), expose additive `agentSessionId` + `restoreAgentSessionId` + direct `SPECKIT_ERD_URL` resolution in `apps/speckit-acp`, and render nested per-project ERD conversations in the left Studio sidebar with deterministic harness session reload on reopen.

**Independent Test**: Create two conversations in ERD Project A and one in Project B; verify both `gatewaySessionId` and `harnessSessionId` persist in SQLite; reload/restart and reopen Project A; verify sidebar and conversation hook show only Project A's two conversations and reattach/reopen the exact saved harness session (including `restoreAgentSessionId` fallback if ACP registry was reset).

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US2.**

- [X] T025 [P] [US2] Write multi-conversation & strict cross-project isolation integration tests (create, bulk list, per-project list sorted by `lastActivityAt DESC`, upsert by `gatewaySessionId`, patch `harnessSessionId`/title/archive, `confirm=true` delete guard, `404` on cross-project access) in `apps/speckit-erd/test/erd-conversations.test.ts`
- [X] T026 [P] [US2] Write ACP gateway tests verifying `SessionSummary.agentSessionId` exposure, `POST /v1/acp/sessions` with `restoreAgentSessionId`, and direct `SPECKIT_ERD_URL` workspace resolution in `apps/speckit-acp/test/erd-sessions.test.ts`
- [X] T027 [P] [US2] Write sidebar `ErdProjectNavItem` & conversation navigation tests (nested conversations under ERD project, active highlight, New Chat action, read-only guard) in `apps/speckit-web/src/components/erd/__tests__/erd-navigation.test.tsx`

### Implementation for User Story 2

- [X] T028 [US2] Implement `ErdConversationService` and `ErdConversationsController` in `apps/speckit-erd/src/modules/erd/erd-conversation.service.ts` and `apps/speckit-erd/src/modules/erd/erd-conversations.controller.ts` persisting all `erd_conversations` columns (`id`, `project_id`, `gateway_session_id`, `harness_session_id`, `agent_id`, `agent_label`, `title`, `default_scope`, `status`, `is_archived`, `last_activity_at`, `created_at`, `updated_at` per `data-model.md`) and register in `apps/speckit-erd/src/modules/erd/erd.module.ts`
- [X] T029 [P] [US2] Update `apps/speckit-acp/src/config.ts`, `apps/speckit-acp/src/projects.ts`, `apps/speckit-acp/src/protocol.ts`, `apps/speckit-acp/src/sessions.ts`, and `apps/speckit-acp/src/server.ts` to add `erdUrl` (`SPECKIT_ERD_URL`, default `http://127.0.0.1:8768`), resolve `erd:<projectId>` directly from `speckit-erd`, expose optional `agentSessionId` on `SessionSummary`, and accept optional `restoreAgentSessionId` on `POST /v1/acp/sessions`
- [X] T030 [P] [US2] Update `apps/speckit-web/src/acp/types.ts` and `apps/speckit-web/src/acp/gateway-client.ts` to expose `SessionSummary.agentSessionId` and pass optional `restoreAgentSessionId` in `createSession`
- [X] T031 [US2] Implement `useErdConversations` hook in `apps/speckit-web/src/components/erd/use-erd-conversations.ts` to load/create/rename/archive/delete project conversations via `BrowserErdClient`, sync `gatewaySessionId` + `harnessSessionId` + `title` + `lastActivityAt`, and resolve exact harness sessions on reopen (with `restoreAgentSessionId` recovery when gateway session is missing)
- [X] T032 [US2] Implement `ErdProjectNavItem` in `apps/speckit-web/src/components/erd/erd-project-nav-item.tsx` and wire bulk conversation hydration, Rename/Archive/Delete dialogs, New Chat, and `#/erd/<projectId>?inspector=agent&session=<conversationId>` routing in `apps/speckit-web/src/components/shell/app-side-nav.tsx`, `apps/speckit-web/src/app.tsx`, and `apps/speckit-web/src/routes.ts`

**Checkpoint**: User Story 2 is independently verifiable — each ERD project persists multiple conversations with exact harness session IDs and surfaces them in the left sidebar with accurate reload on project reopen.

---

## Phase 5: User Story 1 - Full-Featured Agent Composer & Rich Conversation Experience in ERD Workspace (Priority: P1)

**Goal**: Replace the bare `<TextArea>` and raw Markdown dump in `ErdAgentPanel` with Studio's full `AgentComposer`, `ChatLayout`, `ConversationView`, `ChatScrollButton`, `AgentPlan`, and `EndedSessionBanner`, combined with the conversation switcher header, ERD Context Scope selector, prompt starters, clickable `[[table:name]]` jump links, and live Change Proposal review.

**Independent Test**: Open an ERD project's AI Agent tab, verify `AgentComposer` controls (harness picker, model/mode/config options, image attachment, stop button), switch between multiple conversations in the tab header, send a prompt with ERD context scope, verify formatted Markdown tables/headings render via `ConversationView` + `AgentMarkdown`, verify clickable `Jump: <table>` chips and pending Change Proposal auto-refresh.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before refactoring `ErdAgentPanel`.**

- [X] T033 [P] [US1] Expand `apps/speckit-web/src/components/erd/__tests__/erd-agent-and-proposals.test.tsx` to assert `ErdAgentPanel` renders Studio's `AgentComposer`, conversation switcher + New Chat header, ERD context scope controls, rich Markdown rendering (no raw plain-text table dump), clickable `[[table:name]]` jump actions, and read-only / offline states

### Implementation for User Story 1

- [X] T034 [US1] Extend `apps/speckit-web/src/components/agent/use-agent-chat.ts` (additive optional `transformPrompt?: (draft: string) => string` and `onSessionSynced?: (summary: SessionSummary) => void` callbacks) so `ErdAgentPanel` reuses `useAgentChat` + `AgentComposer` cleanly without duplicating turn submission or session streaming logic
- [X] T035 [US1] Refactor `apps/speckit-web/src/components/erd/erd-agent-panel.tsx` to compose `ChatLayout`, `ConversationView`, `ChatScrollButton`, `AgentPlan`, `EndedSessionBanner`, and `AgentComposer`, wired with `useErdConversations`, conversation switcher header (Selector + New Chat + Rename + Delete + harness session badge), ERD context scope selector, collapsible prompt starters, clickable `[[table:name]]` jump bar, fenced ```` ```erd-proposal ```` fallback staging, and pending `ErdProposalReview` cards
- [X] T036 [US1] Thread `erdClient`, `activeConversationId`, `conversations`, and conversation change callbacks between `apps/speckit-web/src/app.tsx`, `apps/speckit-web/src/components/erd/erd-page.tsx`, and `apps/speckit-web/src/components/erd/erd-agent-panel.tsx` so sidebar clicks and AI Agent tab switches stay in lockstep with URL hash `#/erd/<projectId>?inspector=agent&session=<conversationId>`

**Checkpoint**: User Story 1 is complete — ERD AI Agent tab delivers Studio's full Agent Composer, rich Markdown & tool activity rendering, multi-conversation switching, and instant entity jump/proposal review.

---

## Phase 6: User Story 4 - Seamless AI Tooling & Human-Gated Proposal Loop on Database-Backed Storage (Priority: P2)

**Goal**: Route all `erd_*` MCP tools directly to `apps/speckit-erd` via `SPECKIT_ERD_URL` and record originating `conversationId` / `sessionId` on staged Change Proposals end-to-end.

**Independent Test**: Invoke `erd_get_summary`, `erd_search_schema`, `erd_get_table_neighborhood`, `erd_list_diagnostics`, and `erd_propose_changes` (with `conversationId`) through `speckit-mcp` configured with `SPECKIT_ERD_URL`, verify all calls hit `apps/speckit-erd` (never `speckit-rest`), and verify the staged proposal links to the conversation without mutating canonical tables until approved.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before updating `speckit-mcp`.**

- [X] T037 [P] [US4] Update `apps/speckit-mcp/test/erd-tools.test.ts` to verify `erd_*` tools dispatch exclusively through `ErdClient` (`SPECKIT_ERD_URL`) and pass optional `conversationId` on `erd_propose_changes`

### Implementation for User Story 4

- [X] T038 [US4] Add `erdUrl` (`SPECKIT_ERD_URL`, default `http://127.0.0.1:8768`, CLI `--erd-url`) in `apps/speckit-mcp/src/config.ts` and `apps/speckit-mcp/src/cli.ts`, accept `erdClient` in `apps/speckit-mcp/src/server.ts`, and update `apps/speckit-mcp/src/erd-tools.ts` to use `ErdClient` and optional `conversationId` on `erd_propose_changes`
- [X] T039 [US4] Pass `SPECKIT_ERD_URL` from `apps/speckit-acp/src/server.ts` / `apps/speckit-acp/src/sessions.ts` into spawned `speckit-mcp` child environment so every ACP agent session's ERD MCP tools connect directly to `apps/speckit-erd`

**Checkpoint**: All 4 user stories are complete and independently verified end-to-end.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation alignment, security/error review, and full monorepo verification ladder.

- [X] T040 [P] Update `docs/configuration.md`, `docs/api-reference.md`, `docs/web-dashboard.md`, and `docs/security.md` to document `apps/speckit-erd` (`SPECKIT_ERD_*`, port `8768`, SQLite Drizzle persistence), independent ERD Server URL in Settings, and multi-conversation harness session persistence
- [X] T041 [P] Add `BrowserErdClient` unit tests covering conversation endpoints, error envelopes, and custom `baseUrl` in `packages/client/test/erd-client.test.ts`
- [X] T042 Run full workspace verification ladder (`pnpm typecheck`, `pnpm test`, `pnpm build`) and validate end-to-end scenarios from `specs/017-erd-persistence-agent-chat/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies
- **Phase 1 (Setup)** → **Phase 2 (Foundational)** → **Phase 3 (US3)** → **Phase 4 (US2)** → **Phase 5 (US1)** → **Phase 6 (US4)** → **Phase 7 (Polish)**.
- **US3** executes first among P1 stories because it creates the SQLite-backed `apps/speckit-erd` service and `BrowserErdClient` that US2, US1, and US4 consume.
- **US4** (MCP routing) can run in parallel with **US1** (Web AgentComposer UI) once **Phase 3** and **T028/T029** complete.

### Parallel Opportunities
- **Phase 1**: `T002`, `T003`, `T004` run in parallel right after `T001`.
- **Phase 2**: `T007`, `T008`, `T013` run in parallel with `T006` / `T009`.
- **Phase 3 (US3)**: `T014`, `T015`, `T016` (tests) run in parallel; `T017` & `T018` run in parallel; `T021` runs in parallel with `T020` after `T019`.
- **Phase 4 (US2)**: `T025`, `T026`, `T027` (tests) run in parallel; `T029` (ACP) and `T030` (web gateway client) run in parallel with `T028` (`speckit-erd` conversations).
- **Phase 7**: `T040` and `T041` run in parallel before `T042`.

---

## Implementation Strategy

### Incremental Delivery Order
1. **Milestone 1 (Setup + Foundation + US3)**: Standalone `apps/speckit-erd` NestJS + Drizzle + SQLite service on port `8768`, independent ERD Server URL in Studio Settings, and clean removal of legacy JSON ERD storage.
2. **Milestone 2 (US2)**: Per-project `erd_conversations` saving both `gatewaySessionId` and `harnessSessionId`, ACP `agentSessionId` + `restoreAgentSessionId` + direct `SPECKIT_ERD_URL` workspace lookup, and nested ERD conversations in the Studio sidebar.
3. **Milestone 3 (US1)**: Full Studio `AgentComposer` + rich `ConversationView` Markdown & tool activity inside `ErdAgentPanel` with conversation switcher, context scope, entity jump links, and live proposal review.
4. **Milestone 4 (US4 + Polish)**: Direct `SPECKIT_ERD_URL` MCP tool routing, `conversationId` proposal tagging, docs updates, and full monorepo `typecheck` + `test` + `build`.

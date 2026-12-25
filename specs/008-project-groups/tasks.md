---
description: "Dependency-ordered implementation tasks for Project Groups (Virtual Monorepo Workspaces)"
---

# Tasks: Project Groups (Virtual Monorepo Workspaces)

**Input**: Design documents from `/specs/008-project-groups/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/groups-rest-api.md`, `contracts/groups-acp-and-ui.md`, `quickstart.md`

**Tests**: Required per Spec Kit Studio Constitution Principle III (Test-First Verification, red-green-refactor). All tests MUST be deterministic with zero network access or live external daemons, using in-memory SQLite, temporary directories, `apps/speckit-rest/test/fixtures/fake-specify.mjs`, and `apps/speckit-acp/test/fixtures/fake-agent.mjs`.

**Organization**: Tasks are grouped by user story (US1–US4) to enable independent implementation, verification, and incremental delivery.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — applied to user story phases only
- Every task includes exact repository-relative file paths and explicit `data-model.md` `Entity.field` citations for constrained fields

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configuration flags, audit metadata fields, and shared DTO/protocol types across monorepo packages.

- [X] T001 Add optional `groupsDir` (`SPECKIT_REST_GROUPS_DIR`) configuration and `--groups-dir` CLI flag (defaulting to `<stateDir>/groups`) in `apps/speckit-rest/src/config.ts` and `apps/speckit-rest/src/cli.ts`
- [X] T002 [P] Extend `RequestAuditMeta` and `AuditEntry` with optional `group` and `action` fields in `apps/speckit-rest/src/audit.ts` and propagate them from `onResponse` in `apps/speckit-rest/src/server.ts`
- [X] T003 [P] Add shared group DTO types (`GroupInfo.id`, `GroupInfo.name`, `GroupInfo.description`, `GroupInfo.path`, `GroupInfo.initialized`, `GroupInfo.members`, `GroupInfo.createdAt`, `GroupInfo.updatedAt`, `GroupMemberInfo.alias`, `GroupMemberInfo.path`, `GroupMemberInfo.projectId`, `GroupMemberInfo.isStandaloneRegistered`, `GroupMemberInfo.hasSpecify`, `GroupMemberInfo.health`, `GroupMemberInfo.healthMessage`, `GroupMemberInfo.addedAt`, `GroupOwnedEntry.name`, `GroupOwnedEntry.kind`, `GroupDeletionPreview.groupId`, `GroupDeletionPreview.groupPath`, `GroupDeletionPreview.hasSpecify`, `GroupDeletionPreview.ownedEntries`, `GroupDeletionPreview.linkedMembers`) and additive `ProjectInfo.source` and `ProjectInfo.groupIds` per `specs/008-project-groups/data-model.md` in `packages/client/src/types.ts`
- [X] T004 [P] Add `WorkspaceKind` (`"project" | "group"`) and additive `workspaceKind` field on `SessionSummary` per `specs/008-project-groups/data-model.md` §5 in `apps/speckit-acp/src/protocol.ts` and `apps/speckit-web/src/acp/types.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Typed client SDK methods, OpenAPI contract definitions, Drizzle SQLite migration `0004`, and hash route definitions that block all user stories.

**⚠️ CRITICAL**: No user story implementation can begin until this phase is complete.

- [X] T005 Add typed group API methods (`listGroups`, `getGroup`, `createGroup`, `updateGroup`, `getGroupDeletionPreview`, `deleteGroup`, `linkGroupMember`, `updateGroupMember`, `repairGroupMember`, `unlinkGroupMember`, `initGroupSpecify`) per `specs/008-project-groups/contracts/groups-rest-api.md` §3 in `packages/client/src/browser.ts` and re-export group types in `packages/client/src/index.ts`
- [X] T006 [P] Author OpenAPI `/v1/groups*` paths, request/response schemas, error envelopes, and additive `ProjectInfo.groupIds` per `specs/008-project-groups/contracts/groups-rest-api.md` in `apps/speckit-rest/src/openapi.ts`
- [X] T007 [P] Create Drizzle migration `apps/speckit-acp/drizzle/0004_group_sessions.sql` adding `agentSessions.workspaceKind` (`workspace_kind` per `specs/008-project-groups/data-model.md` §5), paired manual rollback `apps/speckit-acp/drizzle/0004_group_sessions.down.sql`, and journal/snapshot updates in `apps/speckit-acp/drizzle/meta/_journal.json`
- [X] T008 Update `agentSessions.workspaceKind` column definition in `apps/speckit-acp/src/registry/schema.ts` and explicit column `select`/`insert` queries (no `SELECT *`) in `apps/speckit-acp/src/registry/session-registry.ts` per `specs/008-project-groups/data-model.md` §5 (depends on T004, T007)
- [X] T009 [P] Add `GROUP_SECTIONS`, `GroupSection`, `#/groups/:groupId*`, and `#/groups/:groupId/focus` route parsing and hash builders per `specs/008-project-groups/contracts/groups-acp-and-ui.md` §2.1 in `apps/speckit-web/src/routes.ts`

**Checkpoint**: Foundation ready — typed client, OpenAPI schemas, DB migration, and web routing are in place; user story work can begin.

---

## Phase 3: User Story 1 - Create a Project Group & Link Member Projects (Priority: P1) 🎯 MVP

**Goal**: Users can create managed Project Groups inside Studio's local state directory (`<groupsDir>/<groupId>`), link both already-registered Spec Kit projects and arbitrary non-`.specify` local folders via subdirectory symlinks, view groups with nested members in the sidebar while hiding grouped projects from the ungrouped Projects list, and safely unlink members without touching external folders.

**Independent Test**: Create a new group, link one registered `.specify` project and one plain folder without `.specify/`, restart the server, verify both symlinks persist inside `<groupsDir>/<groupId>` with `0700`/`0600` permissions, verify unsafe/cyclic/colliding links fail before touching disk, verify grouped projects are hidden from ungrouped Projects in the sidebar, and verify unlinking removes only the symlink while leaving the target folder intact.

### Tests for User Story 1 (Red-Green-Refactor) ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US1.**

- [X] T010 [P] [US1] Write failing REST unit/integration tests covering T1 (create & restart persistence), T2 (link `.specify` + plain folder), T4 (multi-group sharing), T5 (cycle, ancestor, nested-group, duplicate target, reserved/traversal alias, and disk collision rejection), T9 (readonly + `read`/`write`/`session` token scopes), and T10 (audit JSONL for `group_create`, `group_member_link`, `group_member_unlink`) per `specs/008-project-groups/contracts/groups-rest-api.md` §5 in `apps/speckit-rest/test/groups.test.ts`
- [X] T011 [P] [US1] Write failing web route round-trip tests (W1) in `apps/speckit-web/src/routes.test.ts` and failing sidebar grouped-vs-ungrouped filtering tests (W3) in `apps/speckit-web/src/components/groups/groups-ui.test.tsx`

### Implementation for User Story 1

- [X] T012 [US1] Implement `GroupRegistry` with atomic `0600` persistence (`PersistedGroupsFile.version`, `PersistedGroupsFile.groups`, `PersistedGroup.id`, `PersistedGroup.name`, `PersistedGroup.description`, `PersistedGroup.members`, `PersistedGroup.createdAt`, `PersistedGroup.updatedAt`, `PersistedGroupMember.alias`, `PersistedGroupMember.targetPath`, `PersistedGroupMember.memberWorkspaceId`, `PersistedGroupMember.addedAt` per `specs/008-project-groups/data-model.md` §1–§2), `0700` managed group root creation, strict alias/cycle/ancestor/nested-group/duplicate validation, `fs.symlink(..., "dir")` (`EPERM`/`EACCES` → `422 symlink_not_permitted`), and safe symlink-only unlink in `apps/speckit-rest/src/groups.ts`
- [X] T013 [US1] Wire `GroupRegistry` into `ProjectRegistry` for bidirectional ID collision checks (`409 id_conflict`), additive `ProjectInfo.groupIds` enrichment (`specs/008-project-groups/data-model.md` §3.3), and allowlisted `isInsideRoots` path checks covering `<groupRoot>` and declared member target roots in `apps/speckit-rest/src/projects.ts` (depends on T012)
- [X] T014 [US1] Implement `GET /v1/groups`, `POST /v1/groups`, `GET /v1/groups/:groupId`, `POST /v1/groups/:groupId/members`, and `DELETE /v1/groups/:groupId/members/:alias` routes with structured audit metadata (`group_create`, `group_member_link`, `group_member_unlink`) in `apps/speckit-rest/src/groups-routes.ts` and instantiate/register them in `apps/speckit-rest/src/server.ts` (depends on T012, T013)
- [X] T015 [P] [US1] Create Astryx `CreateGroupDialog` (labelled Name, editable auto-derived ID, optional Description, inline validation errors) in `apps/speckit-web/src/components/groups/create-group-dialog.tsx`
- [X] T016 [P] [US1] Create Astryx `LinkMemberDialog` reusing `useFolderListing`, `FolderBrowser`, and `pickFolder` (without requiring `.specify/`) plus quick-pick registered projects and editable Alias validation in `apps/speckit-web/src/components/groups/link-member-dialog.tsx`
- [X] T017 [P] [US1] Create collapsible `GroupNavItem` rendering each group's header, nested sessions, and nested members (`GroupMemberInfo.alias`, `GroupMemberInfo.projectId`, `GroupMemberInfo.hasSpecify` per `specs/008-project-groups/data-model.md` §3.1) in `apps/speckit-web/src/components/groups/group-nav-item.tsx`
- [X] T018 [US1] Create `GroupMembersPanel` (linked member list, copy path, Link Member trigger, Unlink action) in `apps/speckit-web/src/components/groups/group-members-panel.tsx` and initial `GroupPage` workspace shell in `apps/speckit-web/src/components/groups/group-page.tsx` (depends on T016)
- [X] T019 [US1] Update `AppSideNav` in `apps/speckit-web/src/components/shell/app-side-nav.tsx`, root state/routing in `apps/speckit-web/src/app.tsx`, and `⌘K` Command Palette in `apps/speckit-web/src/components/command-palette.tsx` to load groups, render the **Groups** sidebar section, hide grouped projects (`groupIds.length > 0`) from the ungrouped **Projects** section, and navigate `#/groups/:groupId*` (depends on T015, T017, T018)

**Checkpoint**: User Story 1 (MVP) is independently functional and testable — users can create groups, link/unlink repos via symlinks, and navigate them cleanly in Studio.

---

## Phase 4: User Story 2 - Run an Agent Across All Linked Sub-Projects in a Group (Priority: P1)

**Goal**: Developers can launch and resume host-mode coding agent sessions scoped to a Project Group's root folder (with or without `.specify/`) so agents read and edit files across all symlinked sub-projects, while Docker Sandbox mode fails closed with a clear explanation across REST, ACP, and Web UI.

**Independent Test**: Start an ACP host session targeting an uninitialized Project Group with two symlinked sub-projects (`fake-agent.mjs`), verify edits through both symlinks persist to the real target directories on disk, verify reopening persists `workspaceKind: "group"`, and verify any sandboxed session request returns `422 sandbox_unsupported_for_group` with zero processes spawned and the composer toggle disabled with explanation text.

### Tests for User Story 2 (Red-Green-Refactor) ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US2.**

- [X] T020 [P] [US2] Write failing ACP gateway tests covering A1 (host group session on uninitialized group reading/editing across symlinked sub-projects via `fake-agent.mjs`), A2 (fail-closed `422 sandbox_unsupported_for_group` for `"shared"` and `"clone"` modes), A3 (session reopen across restart with `workspaceKind: "group"`), and A4 (Drizzle `0004_group_sessions.sql` + `.down.sql` round-trip) per `specs/008-project-groups/contracts/groups-acp-and-ui.md` §3 in `apps/speckit-acp/test/group-sessions.test.ts`
- [X] T021 [P] [US2] Add failing REST `PATCH /v1/projects/:id/settings` group sandbox rejection test in `apps/speckit-rest/test/groups.test.ts` and failing `resolveSandboxToggleState({ ..., isGroup: true })` unit test (W2) in `apps/speckit-web/src/acp/sandbox-options.test.ts`

### Implementation for User Story 2

- [X] T022 [US2] Update `RestProjectResolver` in `apps/speckit-acp/src/projects.ts` to fetch `GET /v1/projects` and `GET /v1/groups` in parallel and expose `ProjectRef.kind` (`"project" | "group"`) for all groups (whether or not initialized) and healthy `.specify`-bearing `group-member` workspaces
- [X] T023 [US2] Enforce fail-closed `422 sandbox_unsupported_for_group` in `POST /v1/acp/sessions` when `project.kind === "group"` and `body.sandbox !== undefined`, and propagate `agentSessions.workspaceKind` (`specs/008-project-groups/data-model.md` §5) through `apps/speckit-acp/src/server.ts` and `apps/speckit-acp/src/sessions.ts` (depends on T008, T022)
- [X] T024 [P] [US2] Reject enabling `isDefaultEnabled: true` or `isJobsSandboxed: true` for Project Groups (`422 sandbox_unsupported_for_group`) in `apps/speckit-rest/src/project-settings.ts`
- [X] T025 [P] [US2] Extend `resolveSandboxToggleState` with `isGroup?: boolean` returning `{ isVisible: true, isEnabled: false, isDisabled: true, disabledReason }` in `apps/speckit-web/src/acp/sandbox-options.ts`
- [X] T026 [US2] Wire host-mode `AgentChatPage` and `useAgentChat` with `isGroup` context in `apps/speckit-web/src/components/groups/group-page.tsx`, `apps/speckit-web/src/components/agent/agent-chat-page.tsx`, and `apps/speckit-web/src/components/agent/use-agent-chat.ts` (depends on T018, T025)
- [X] T027 [US2] Include group IDs in gateway session list and busy-status polling so live and historical group chats appear under each `GroupNavItem` in `apps/speckit-web/src/app.tsx` (depends on T019, T026)

**Checkpoint**: User Stories 1 and 2 work end-to-end — groups are real agent-operable virtual monorepos with strict fail-closed sandbox enforcement.

---

## Phase 5: User Story 3 - Optional Group-Level `.specify` Specifications Alongside Per-Project `.specify` Specs (Priority: P2)

**Goal**: Users can optionally initialize `.specify/` inside a group root (via creation toggle or on-demand action using Spec Kit's standard `specify init` workflow) to unlock full group-level SDD & Focus Workspace capabilities while independently accessing any `.specify`-bearing member project's own workspace and exposing group tools via MCP.

**Independent Test**: Create a group without `.specify/` and verify the uninitialized CTA; trigger `POST /v1/groups/:id/init` (via `fake-specify.mjs`) and verify group SDD endpoints (`constitution`, `features`, `specs`, Focus Workspace) work independently of a linked member project's own `.specify/`; verify non-standalone `.specify`-bearing members open their own SDD workspace without appearing in standalone `GET /v1/projects`; verify `init` failure leaves the group and all member symlinks intact.

### Tests for User Story 3 (Red-Green-Refactor) ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US3.**

- [X] T028 [P] [US3] Extend `apps/speckit-rest/test/fixtures/fake-specify.mjs` with deterministic `init` modes (success creating `.specify/`, non-zero failure, timeout) and add failing REST tests covering T3 (unregistered `.specify`-bearing member resolution without leaking to standalone `GET /v1/projects`), T8 (`POST /v1/groups/:id/init` success, `409 already_initialized`, `502 init_failed`, `504 init_timeout`, group vs. member `.specify` isolation), and verify T11 (`apps/speckit-rest/test/drift.test.ts`) in `apps/speckit-rest/test/groups.test.ts`
- [X] T029 [P] [US3] Write failing MCP group tool tests (read + write + `--readonly` omission) in `apps/speckit-mcp/test/groups-mcp.test.ts` and failing web UI tests (W4: uninitialized CTA vs. initialized SDD/Focus unlock) in `apps/speckit-web/src/components/groups/groups-ui.test.tsx`

### Implementation for User Story 3

- [X] T030 [US3] Implement bounded group `.specify` initializer executing `specify init --here --force --non-interactive --ignore-agent-tools` (`shell: false`, discrete `argv`, scrubbed env, `KeyedMutex`, `config.timeoutMs`, `config.maxOutputBytes`, no trust flags, `409`/`502`/`503`/`504` error mapping) in `apps/speckit-rest/src/groups-init.ts`
- [X] T031 [US3] Register `POST /v1/groups/:groupId/init` with audit metadata (`group_init`) in `apps/speckit-rest/src/groups-routes.ts` while keeping `init` in `EXCLUDED_COMMANDS` in `apps/speckit-rest/src/registry.ts` (depends on T030)
- [X] T032 [US3] Extend `ProjectRegistry.resolve` in `apps/speckit-rest/src/projects.ts` to resolve initialized groups (`ProjectInfo.source: "group"`, `GroupInfo.initialized` per `specs/008-project-groups/data-model.md` §3.2–§3.3) and healthy `.specify`-bearing non-standalone group members (`ProjectInfo.source: "group-member"`, `GroupMemberInfo.projectId`, `GroupMemberInfo.isStandaloneRegistered`, `GroupMemberInfo.hasSpecify` per `specs/008-project-groups/data-model.md` §3.1) while keeping `.specify/` and `specs/` strictly non-symlink
- [X] T033 [P] [US3] Register `speckit_list_groups`, `speckit_get_group`, `speckit_create_group`, `speckit_delete_group`, `speckit_link_group_member`, `speckit_unlink_group_member`, and `speckit_init_group_specify` tools (omitting write tools when `readonly === true`) per `specs/008-project-groups/contracts/groups-rest-api.md` §4 in `apps/speckit-mcp/src/server.ts`
- [X] T034 [US3] Add optional **"Initialize `.specify` in group root"** toggle (plus integration selector and inline Retry banner if `initGroupSpecify` fails after group creation) in `apps/speckit-web/src/components/groups/create-group-dialog.tsx`
- [X] T035 [US3] Wire group-level SDD sections (`Specs & Scripts`, `Bugs & Assessments`, `Config & Hooks`, `CLI Explorer`), `#/groups/:groupId/focus` (`ProjectFocusPage`), and uninitialized `EmptyState` + on-demand **Initialize `.specify`** action in `apps/speckit-web/src/components/groups/group-page.tsx`, `apps/speckit-web/src/components/groups/group-members-panel.tsx`, and `apps/speckit-web/src/app.tsx` (depends on T031, T032)
- [X] T036 [US3] Connect `.specify`-bearing member links (`member.projectId !== null`) to open `#/projects/:memberProjectId` directly while non-`.specify` members open the group Members view cleanly in `apps/speckit-web/src/components/groups/group-nav-item.tsx` and `apps/speckit-web/src/components/groups/group-members-panel.tsx` (depends on T032)

**Checkpoint**: User Stories 1, 2, and 3 work independently — both group-level and per-project `.specify` specifications operate seamlessly side by side.

---

## Phase 6: User Story 4 - Manage Group Lifecycle, Health & Safe Deletion (Priority: P3)

**Goal**: Developers can rename groups, rename/relink member aliases, see live link health (`healthy`, `broken_target`, `missing_link`, `inaccessible`, `drifted_link`, `unexpected_entry`) with accessible icon+text cues and 1–2 click recovery, and delete groups safely with a pre-deletion preview and explicit confirmation that never touches external repositories.

**Independent Test**: Delete or move a linked target directory externally and verify Studio surfaces `broken_target` with relink/remove actions; delete a symlink externally and verify `missing_link` -> `POST .../repair` restores it; replace a symlink with a real directory and verify Studio refuses to delete it (`409 unexpected_non_symlink`); open Delete Group preview listing `.specify` + owned files, verify `confirm: false` fails (`400`), and verify `confirm: true` deletes the group root while leaving 100% of external repositories untouched.

### Tests for User Story 4 (Red-Green-Refactor) ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing US4.**

- [X] T037 [P] [US4] Add failing REST tests covering T6 (deletion preview, `confirm: false` → `400`, `confirm: true` deleting group root & symlinks while leaving external targets 100% intact) and T7 (`broken_target`, `missing_link` + `POST .../repair`, `inaccessible`, `drifted_link`, `unexpected_entry` + `409 unexpected_non_symlink` guard, `PATCH` rename/relink, and audit events `group_update`, `group_member_update`, `group_member_repair`, `group_delete`) per `specs/008-project-groups/contracts/groups-rest-api.md` §5 in `apps/speckit-rest/test/groups.test.ts`
- [X] T038 [P] [US4] Add failing web UI tests covering W5 (accessible unhealthy member indicators with semantic icon + text, Repair/Relink/Remove buttons, and `DeleteGroupDialog` owned-entries preview + explicit confirmation) in `apps/speckit-web/src/components/groups/groups-ui.test.tsx`

### Implementation for User Story 4

- [X] T039 [US4] Implement live member health inspection (`GroupMemberInfo.health`, `GroupMemberInfo.healthMessage` per `specs/008-project-groups/data-model.md` §3.1 & §4.2), group rename/description update, member alias rename & target relink, symlink repair, `GroupDeletionPreview` (`GroupDeletionPreview.groupId`, `GroupDeletionPreview.groupPath`, `GroupDeletionPreview.hasSpecify`, `GroupDeletionPreview.ownedEntries`, `GroupDeletionPreview.linkedMembers`, `GroupOwnedEntry.name`, `GroupOwnedEntry.kind` per `specs/008-project-groups/data-model.md` §3.2), and confirmation-gated symlink-first safe group deletion in `apps/speckit-rest/src/groups.ts`
- [X] T040 [US4] Register `PATCH /v1/groups/:groupId`, `GET /v1/groups/:groupId/deletion-preview`, `DELETE /v1/groups/:groupId`, `PATCH /v1/groups/:groupId/members/:alias`, and `POST /v1/groups/:groupId/members/:alias/repair` routes with audit logging (`group_update`, `group_member_update`, `group_member_repair`, `group_delete`) in `apps/speckit-rest/src/groups-routes.ts` (depends on T039)
- [X] T041 [P] [US4] Create Astryx `DeleteGroupDialog` fetching `getGroupDeletionPreview`, disclosing owned entries (`.specify/`, files) to be deleted, reassuring external linked repos will not be touched, and requiring explicit confirm (`confirm: true`) in `apps/speckit-web/src/components/groups/delete-group-dialog.tsx`
- [X] T042 [P] [US4] Add Rename Group dialog and Member Rename/Relink flow in `apps/speckit-web/src/components/groups/group-members-panel.tsx` and `apps/speckit-web/src/components/groups/link-member-dialog.tsx`
- [X] T043 [US4] Render accessible health indicators (Astryx `StatusDot`/`Badge` + explicit text label, never color alone) with 1–2 click Repair / Relink / Remove recovery buttons in `apps/speckit-web/src/components/groups/group-members-panel.tsx` and unhealthy group warning cues in `apps/speckit-web/src/components/groups/group-nav-item.tsx` (depends on T042)
- [X] T044 [US4] Wire Rename Group and Delete Group menu triggers and safe post-delete navigation fallback in `apps/speckit-web/src/components/groups/group-nav-item.tsx`, `apps/speckit-web/src/components/groups/group-page.tsx`, and `apps/speckit-web/src/app.tsx` (depends on T041, T043)

**Checkpoint**: All 4 user stories are independently functional, verified, and safe against external drift or accidental data loss.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates (Constitution Quality Gate), full verification ladder, and end-to-end quickstart validation.

- [X] T045 [P] Document `--groups-dir` and `SPECKIT_REST_GROUPS_DIR` configuration options in `docs/configuration.md`
- [X] T046 [P] Document allowlisted group-member symlink boundaries, cycle prevention, safe deletion, and fail-closed group sandbox enforcement in `docs/security.md`
- [X] T047 [P] Document `/v1/groups*` endpoints in `docs/api-reference.md` and `speckit_*_group*` tools in `docs/mcp-server.md`
- [X] T048 Run the full workspace verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, including `apps/speckit-rest/test/drift.test.ts`) across all 5 packages and resolve any issues
- [X] T049 Run the end-to-end local smoke checklist in `specs/008-project-groups/quickstart.md` (group creation, `.specify` + plain repo linking, cycle rejection, `specify init`, host agent cross-repo edit, sandbox `422` rejection, broken-link recovery, safe deletion, and audit log check)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — start immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user story work (`US1–US4`).
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2. Establishes `GroupRegistry`, `/v1/groups` CRUD + member symlink routes, and the core Groups sidebar/dialogs.
- **Phase 4 (US2 — P1)**: Depends on Phase 2 and `T014` (`GET /v1/groups` route) for `speckit-acp` integration tests; backend ACP (`T022–T024`) and Web sandbox options (`T025`) can run in parallel with US1 UI (`T015–T019`).
- **Phase 5 (US3 — P2)**: Depends on Phase 2 and `T012–T014` (`GroupRegistry` + routes); `speckit-mcp` tools (`T033`) and `groups-init.ts` (`T030`) can run in parallel with US2.
- **Phase 6 (US4 — P3)**: Depends on `T012–T018`; backend health/delete (`T039–T040`) and `DeleteGroupDialog` (`T041`) can run in parallel with US3.
- **Phase 7 (Polish)**: Depends on all desired user stories being complete.

### User Story Dependency Graph

```text
Phase 1 (Setup) ──► Phase 2 (Foundational)
                         │
                         ▼
                  Phase 3: US1 (P1 MVP) ──┬──► Phase 4: US2 (P1 Agent & Sandbox Guard)
                                          ├──► Phase 5: US3 (P2 Optional .specify & MCP)
                                          └──► Phase 6: US4 (P3 Health, Lifecycle & Safe Delete)
                                                               │
                                                               ▼
                                                        Phase 7: Polish & Full Verification
```

### Within Each User Story

1. Write deterministic tests FIRST (`T010–T011`, `T020–T021`, `T028–T029`, `T037–T038`) and confirm they FAIL.
2. Implement backend domain/service modules before HTTP routes.
3. Implement standalone UI components/dialogs in parallel (`[P]`) before wiring them into `GroupPage` / `AppSideNav` / `App`.
4. Confirm all story tests pass before moving to the next checkpoint.

---

## Parallel Execution Examples

### Parallel Example: Phase 1 & Phase 2

```text
# Phase 1 parallel slice:
- T002: Audit metadata fields in apps/speckit-rest/src/audit.ts & server.ts
- T003: Client DTO types in packages/client/src/types.ts
- T004: ACP & Web WorkspaceKind types in apps/speckit-acp/src/protocol.ts & apps/speckit-web/src/acp/types.ts

# Phase 2 parallel slice (after T003/T004):
- T006: OpenAPI /v1/groups* paths in apps/speckit-rest/src/openapi.ts
- T007: Drizzle migration 0004 (.sql + .down.sql) in apps/speckit-acp/drizzle/
- T009: Group hash routes in apps/speckit-web/src/routes.ts
```

### Parallel Example: User Story 1 (MVP)

```text
# Tests first (parallel):
- T010: apps/speckit-rest/test/groups.test.ts
- T011: apps/speckit-web/src/routes.test.ts & groups-ui.test.tsx

# UI components in parallel (once T005 & T009 are done):
- T015: apps/speckit-web/src/components/groups/create-group-dialog.tsx
- T016: apps/speckit-web/src/components/groups/link-member-dialog.tsx
- T017: apps/speckit-web/src/components/groups/group-nav-item.tsx
```

### Parallel Example: User Story 2

```text
# Independent slices after T014:
- T022–T023: apps/speckit-acp/src/projects.ts, server.ts, sessions.ts
- T024: apps/speckit-rest/src/project-settings.ts
- T025: apps/speckit-web/src/acp/sandbox-options.ts
```

### Parallel Example: User Story 3 & User Story 4

```text
# US3 parallel slice:
- T030–T031: apps/speckit-rest/src/groups-init.ts & groups-routes.ts
- T033: apps/speckit-mcp/src/server.ts

# US4 parallel slice:
- T039–T040: apps/speckit-rest/src/groups.ts & groups-routes.ts
- T041: apps/speckit-web/src/components/groups/delete-group-dialog.tsx
- T042: apps/speckit-web/src/components/groups/group-members-panel.tsx & link-member-dialog.tsx
```

---

## Implementation Strategy

### MVP First (User Story 1 + User Story 2)

1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** → **Checkpoint**: Users can create managed groups in Studio's state folder, link/unlink any local repos via symlinks, and see clean grouped sidebar navigation.
3. Complete **Phase 4 (US2)** → **Checkpoint**: Users can run host-mode coding agents across all symlinked sub-projects in a group with fail-closed Docker Sandbox enforcement.
4. Deliver **Phase 5 (US3)** → Adds optional group-level `.specify` initialization (`specify init`), group SDD/Focus Workspace, non-standalone `.specify` member navigation, and MCP tools.
5. Deliver **Phase 6 (US4)** → Adds live link health detection, drift repair/relink, group rename, and confirmation-gated safe deletion.
6. Complete **Phase 7 (Polish)** → Updates docs, passes `pnpm typecheck && pnpm build && pnpm test`, and runs `quickstart.md`.

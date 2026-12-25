# Tasks: Project Group Workspace Agent Skill

**Input**: Design documents from `/specs/023-group-workspace-skill/`  
**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/rest-api.md`, `contracts/skill-package.md`, `quickstart.md`

**Tests**: Included (MANDATORY per `.specify/memory/constitution.md` Principle III — red-green-refactor deterministic tests before implementation in each story phase).

**Organization**: Tasks are grouped by user story (`US1`–`US4`) so each story is independently implementable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — user story phases only
- Exact repository-relative file paths included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Verify clean workspace baseline before modifying group, client, MCP, and web packages.

- [X] T001 Verify baseline typecheck and existing group/skill test suites pass across `apps/speckit-rest/test/groups.test.ts`, `apps/speckit-mcp/test/skills-resources.test.ts`, `apps/speckit-mcp/test/groups-mcp.test.ts`, and `apps/speckit-web/src/components/groups/groups-ui.test.tsx`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish shared additive data-model types, typed client SDK contracts, and OpenAPI specifications required by all user stories.

**⚠️ CRITICAL**: Complete Phase 2 before starting any user story phase.

- [X] T002 Extend group domain & persistence types (`PersistedGroup.skillProvisionedVersion`, `PersistedGroup.skillSyncedAt`, `GroupSkillStatus`, `GroupSkillInfo.name`, `GroupSkillInfo.version`, `GroupSkillInfo.status`, `GroupSkillInfo.message`, `GroupSkillInfo.paths`, `GroupSkillInfo.catalogUri`, `GroupSkillInfo.lastSyncedAt`, `GroupInfo.skill`, `GroupDeletionPreview.managedEntries`, `GroupDeletionPreview.ownedEntries`, `GroupDeletionPreview.hasSpecify`, `GroupDeletionPreview.linkedMembers` per `specs/023-group-workspace-skill/data-model.md`) and update `loadGroupsFile()` in `apps/speckit-rest/src/modules/groups/group-fs.ts`
- [X] T003 [P] Add `GroupSkillStatus`, `GroupSkillInfo` (`GroupSkillInfo.name`, `GroupSkillInfo.version`, `GroupSkillInfo.status`, `GroupSkillInfo.message`, `GroupSkillInfo.paths`, `GroupSkillInfo.catalogUri`, `GroupSkillInfo.lastSyncedAt`), `GroupInfo.skill`, and `GroupDeletionPreview.managedEntries` (per `specs/023-group-workspace-skill/data-model.md` and `specs/023-group-workspace-skill/contracts/rest-api.md`) in `packages/client/src/types.ts` and add `syncGroupSkill(groupId)` to `BrowserSpecKitRestClient` in `packages/client/src/browser.ts`
- [X] T004 [P] Add `POST /v1/groups/{groupId}/skill/sync` (`groups.syncSkill`) and updated group response documentation (per `specs/023-group-workspace-skill/contracts/rest-api.md`) in `apps/speckit-rest/src/modules/meta/openapi-paths.ts`

**Checkpoint**: Additive persistence types, client SDK methods, and OpenAPI definitions are in place — user story implementation can begin.

---

## Phase 3: User Story 1 - Automatic Group Workspace Skill Provisioning & Symlink Awareness (Priority: P1) 🎯 MVP

**Goal**: Automatically provision and maintain the `project-group-workspace` Agent Skill inside every new and existing Project Group root (`.agents/skills/project-group-workspace/` and `.claude/skills/project-group-workspace/`) and in `speckit-mcp`'s `skill://` catalog, with live `references/members.md` synced on every group/member mutation.

**Independent Test**: Create a new Project Group, link/rename/relink/repair/unlink members, and confirm both managed skill directories and `references/members.md` stay synced with `0700`/`0600` permissions; boot `speckit-rest` against a legacy group lacking `skillProvisionedVersion` and confirm automatic upgrade without disturbing symlinks or user files; verify read-only mode writes nothing and MCP exposes `skill://project-group-workspace/SKILL.md`.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T007–T011.**

- [X] T005 [P] [US1] Write failing integration tests covering group creation skill provisioning (`.agents/skills/project-group-workspace` & `.claude/skills/project-group-workspace`, `0700`/`0600` modes), live `references/members.md` synchronization on create/update/link/rename/relink/repair/unlink, automatic legacy group upgrade on startup, read-only startup non-mutation, zero secret leakage, and symlink-planted path fail-closed (`unexpected_skill_entry`) in `apps/speckit-rest/test/group-skill.test.ts`
- [X] T006 [P] [US1] Write failing MCP skill catalog & static-content parity tests for `skill://index.json`, `skill://project-group-workspace/SKILL.md`, and `skill://project-group-workspace/references/symlink-playbook.md` in `apps/speckit-mcp/test/skills-resources.test.ts`

### Implementation for User Story 1

- [X] T007 [P] [US1] Implement skill constants (`GROUP_SKILL_NAME`, `GROUP_SKILL_VERSION`, `GROUP_SKILL_CATALOG_URI`, `GROUP_SKILL_PATHS` matching `data-model.md` `GroupSkillInfo.name`, `GroupSkillInfo.version`, `GroupSkillInfo.catalogUri`, `GroupSkillInfo.paths`), static `SKILL.md` (frontmatter + symlink workspace mental model) & `references/symlink-playbook.md` scaffold, and sanitized deterministic `renderGroupMembersMarkdown()` for `references/members.md` (per `specs/023-group-workspace-skill/contracts/skill-package.md`) in `apps/speckit-rest/src/modules/groups/group-skill-content.ts`
- [X] T008 [US1] Implement `GroupSkillService` with symlink-safe `lstat()` segment verification (failing closed with `409 unexpected_skill_entry`), atomic temp-file+`chmod(0o600)`+rename writes in `0o700` dirs, pure-read SHA-256 `inspectSkill()` populating `GroupSkillInfo.status`, `GroupSkillInfo.message`, `GroupSkillInfo.lastSyncedAt` (per `specs/023-group-workspace-skill/data-model.md`), and `syncGroupSkill()` in `apps/speckit-rest/src/modules/groups/group-skill.service.ts` (depends on T002, T007)
- [X] T009 [US1] Register `GroupSkillService` in `apps/speckit-rest/src/modules/groups/groups.module.ts` and integrate `onModuleInit()` legacy group upgrade (`PersistedGroup.skillProvisionedVersion`, skipped when `config.readonly`), `create()`/`update()` skill sync (`PersistedGroup.skillProvisionedVersion`, `PersistedGroup.skillSyncedAt`), and live `GroupInfo.skill` population in `toGroupInfo()` in `apps/speckit-rest/src/modules/groups/group-registry.service.ts`
- [X] T010 [US1] Trigger automatic skill synchronization after `linkMember`, `unlinkMember`, `updateMember`, and `repairMember` (recording degraded `GroupSkillInfo.status = "error"` without corrupting persisted member metadata if disk write fails) in `apps/speckit-rest/src/modules/groups/group-members.service.ts`
- [X] T011 [P] [US1] Create bundled MCP Agent Skill files in `apps/speckit-mcp/skills/project-group-workspace/SKILL.md` and `apps/speckit-mcp/skills/project-group-workspace/references/symlink-playbook.md` (matching `group-skill-content.ts`) and reference `skill://project-group-workspace/SKILL.md` in `speckit_list_groups` / `speckit_get_group` tool descriptions in `apps/speckit-mcp/src/server.ts`

**Checkpoint**: User Story 1 (MVP) is complete and independently verifiable — every new and existing Project Group auto-provisions and syncs `project-group-workspace` across workspace and MCP discovery paths.

---

## Phase 4: User Story 2 - Reliable File Browsing & Searching Across Symlinked Member Projects (Priority: P1)

**Goal**: Equip the `project-group-workspace` skill and playbook with complete, verified instructions teaching coding agents how to browse, list, search, and read files across symlinked member projects without symlink-skipping false negatives, while separating group vs. member `.specify/` workspaces, handling unhealthy links, and respecting boundaries.

**Independent Test**: Run automated content assertions plus a real multi-member filesystem fixture test (3 symlinked repos, one with `.specify/`, one broken symlink, one nested internal symlink) executing the playbook's documented browsing/search commands from `<groupRoot>` and verifying all healthy member files are found with zero boundary escapes.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T013–T014.**

- [X] T012 [P] [US2] Write failing content coverage and real-symlink browsing/search fixture tests (3 symlinked member repos, group + member `.specify/`, broken symlink, nested symlink guard) in `apps/speckit-rest/test/group-skill.test.ts`

### Implementation for User Story 2

- [X] T013 [US2] Complete file-browsing and searching guidance in `SKILL.md` and `references/symlink-playbook.md` generators (default symlink-skipping pitfalls, `ls -la`/`readlink`/`references/members.md` orientation, explicit per-member search/glob patterns, group vs. member `.specify/` separation, broken-link reporting, and bounded traversal rules per `specs/023-group-workspace-skill/contracts/skill-package.md`) in `apps/speckit-rest/src/modules/groups/group-skill-content.ts`
- [X] T014 [US2] Synchronize updated file-browsing and searching guidance into `apps/speckit-mcp/skills/project-group-workspace/SKILL.md` and `apps/speckit-mcp/skills/project-group-workspace/references/symlink-playbook.md` and verify `apps/speckit-mcp/test/skills-resources.test.ts` parity passes

**Checkpoint**: User Stories 1 and 2 pass independently — agents have verified, concrete rules for browsing and searching across symlinked member projects.

---

## Phase 5: User Story 3 - Safe Shell Script Inspection & Command Execution in Linked Projects (Priority: P1)

**Goal**: Equip the `project-group-workspace` skill and playbook with complete, verified instructions teaching coding agents to read shell scripts before executing them, run member-scoped commands and scripts inside each member's resolved canonical directory with safe path quoting and multi-member isolation, and seek human confirmation before running destructive scripts.

**Independent Test**: Run automated content assertions plus a real multi-member filesystem fixture test (including a target path containing spaces and a member shell script using relative paths/`dirname "$0"`) proving the playbook's inspect-then-run-in-resolved-directory pattern succeeds with exit code `0` and leaves `<groupRoot>` and sibling members unmodified.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T016–T017.**

- [X] T015 [P] [US3] Write failing content coverage and real-symlink shell-script & resolved-directory command execution fixture tests (member target path with spaces, relative-path shell script relying on physical directory, multi-member isolation check) in `apps/speckit-rest/test/group-skill.test.ts`

### Implementation for User Story 3

- [X] T016 [US3] Complete shell-script inspection and resolved-directory command execution rules and cookbook examples (read script before running, verify working directory/args/side effects, resolve canonical member path via `cd -P`/`realpath`/`references/members.md`, double-quote paths with spaces, isolate multi-member command runs, confirm destructive scripts per `specs/023-group-workspace-skill/contracts/skill-package.md`) in `apps/speckit-rest/src/modules/groups/group-skill-content.ts`
- [X] T017 [US3] Synchronize updated shell-script inspection and command execution guidance into `apps/speckit-mcp/skills/project-group-workspace/SKILL.md` and `apps/speckit-mcp/skills/project-group-workspace/references/symlink-playbook.md` and verify `apps/speckit-mcp/test/skills-resources.test.ts` parity passes

**Checkpoint**: All three P1 stories (`US1`, `US2`, `US3`) are complete and verified end-to-end.

---

## Phase 6: User Story 4 - Seamless Coexistence with Group Lifecycle, Specifications & Deletion Safety (Priority: P2)

**Goal**: Guarantee clean coexistence with `specify init --here`, expose pure-read skill drift detection + one-click `POST /v1/groups/:groupId/skill/sync` (REST, SDK, MCP, and accessible Web UI), preserve user-created files/custom skills, and separate Studio-managed skill files (`managedEntries`) from user-owned files (`ownedEntries`) in deletion previews and confirmation dialogs.

**Independent Test**: Initialize group `.specify` with integrations and confirm `project-group-workspace` survives and updates `Group .specify: Initialized`; delete a managed skill file on disk and confirm `GET` reports `missing` without mutating disk while `POST /v1/groups/:groupId/skill/sync` restores it and logs audit telemetry; preview deletion on both a clean group and a group with user files/custom skills and verify exact `ownedEntries` vs. `managedEntries` separation in REST and `DeleteGroupDialog`.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST and ensure they FAIL before implementing T021–T026.**

- [X] T018 [P] [US4] Write failing integration tests for `initSpecify` coexistence, pure-read `missing`/`outdated`/`error` drift detection, `POST /v1/groups/:groupId/skill/sync` (success, `403 readonly`, `409 unexpected_skill_entry`, `group_skill_sync` telemetry audit), user custom skill/note preservation, and `GET /v1/groups/:groupId/deletion-preview` `managedEntries` vs. `ownedEntries` separation in `apps/speckit-rest/test/group-skill.test.ts` and update additive field assertions in `apps/speckit-rest/test/groups.test.ts`
- [X] T019 [P] [US4] Write failing MCP tests for `speckit_sync_group_skill` (present in read-write mode, omitted in read-only mode) in `apps/speckit-mcp/test/groups-mcp.test.ts`
- [X] T020 [P] [US4] Write failing Web UI tests for accessible Agent Skill status badges (`synced`, `missing`, `outdated`, `error`), Sync/Refresh button + read-only disablement, and `DeleteGroupDialog` separating `managedEntries` from `ownedEntries` in `apps/speckit-web/src/components/groups/groups-ui.test.tsx`

### Implementation for User Story 4

- [X] T021 [US4] Add `POST /v1/groups/:groupId/skill/sync` (`@Mutating()`, `@HttpCode(200)`, `@TelemetryMeta({ action: "group_skill_sync" })`, serialized with `KeyedMutex`) in `apps/speckit-rest/src/modules/groups/groups.controller.ts` and implement `syncSkill(groupId)` (updating `PersistedGroup.skillProvisionedVersion` and `PersistedGroup.skillSyncedAt` per `specs/023-group-workspace-skill/data-model.md`) in `apps/speckit-rest/src/modules/groups/group-registry.service.ts`
- [X] T022 [US4] Re-sync the group workspace skill inside the per-group mutex immediately after `specify init --here` and extra integration installs succeed in `apps/speckit-rest/src/modules/groups/groups-init.service.ts`
- [X] T023 [US4] Implement bounded, symlink-safe `classifyDeletionEntries()` in `apps/speckit-rest/src/modules/groups/group-skill.service.ts` and wire `GroupDeletionPreview.managedEntries` vs. `GroupDeletionPreview.ownedEntries` (per `specs/023-group-workspace-skill/data-model.md`) into `GroupRegistry.getDeletionPreview()` in `apps/speckit-rest/src/modules/groups/group-registry.service.ts`
- [X] T024 [P] [US4] Register `speckit_sync_group_skill` write tool (registered only when `!readonly`, calling `client.syncGroupSkill(groupId)`) in `apps/speckit-mcp/src/server.ts`
- [X] T025 [P] [US4] Add accessible Agent Skill status display (`StatusDot` + `Badge` + descriptive text) and one-click Sync/Refresh button using Astryx components in `apps/speckit-web/src/components/groups/group-members-panel.tsx` and `apps/speckit-web/src/components/groups/group-members-canvas-tab.tsx`
- [X] T026 [P] [US4] Update `DeleteGroupDialog` in `apps/speckit-web/src/components/groups/delete-group-dialog.tsx` to warn only on `preview.ownedEntries` and show a calm supporting note when `preview.managedEntries` are present

**Checkpoint**: All four user stories (`US1`–`US4`) are complete, verified, and accessible across REST, Client SDK, MCP, and Web UI.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates and full monorepo verification ladder.

- [X] T027 [P] Update service documentation for the `project-group-workspace` Agent Skill, `POST /v1/groups/:groupId/skill/sync`, and symlink-safe managed skill boundaries in `apps/speckit-rest/README.md` and `apps/speckit-mcp/README.md`
- [X] T028 Run full workspace verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm --filter @speckit-studio/specify-cli test -- test/drift.test.ts`) and validate all scenarios in `specs/023-group-workspace-skill/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **blocks all user stories** (`T002` required by REST services; `T003` required by MCP & Web UI).
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2 (`T002`, `T003`).
- **Phase 4 (US2 — P1)**: Depends on `T007` (and `T011`) from US1 — refines & functionally tests browsing/searching skill guidance.
- **Phase 5 (US3 — P1)**: Depends on `T007` (and `T011`) from US1 — refines & functionally tests shell-script & command-execution guidance (can run in parallel with US2 if coordinated on `group-skill-content.ts` or immediately after US2).
- **Phase 6 (US4 — P2)**: Depends on US1 (`T008`, `T009`, `T011`) and Phase 2 (`T003`, `T004`).
- **Phase 7 (Polish)**: Depends on Phases 3–6.

### Parallel Opportunities

- **Phase 2**: `T003` (`packages/client`) and `T004` (`openapi-paths.ts`) run in parallel with `T002` (`group-fs.ts`).
- **Phase 3 (US1)**: `T005` and `T006` (tests) run in parallel; `T007` (`group-skill-content.ts`) and `T011` (`apps/speckit-mcp/skills/...`) can be authored in parallel once skill text is finalized.
- **Phase 6 (US4)**: All 3 test files (`T018`, `T019`, `T020`) run in parallel; after `T021`–`T023` (REST), `T024` (MCP), `T025` (Web members panel/canvas tab), and `T026` (Web delete dialog) all run in parallel.

### Parallel Example: User Story 4

```bash
# Write all US4 tests in parallel first (different workspace packages):
T018: apps/speckit-rest/test/group-skill.test.ts & apps/speckit-rest/test/groups.test.ts
T019: apps/speckit-mcp/test/groups-mcp.test.ts
T020: apps/speckit-web/src/components/groups/groups-ui.test.tsx

# Implement cross-package consumers in parallel once REST endpoint/service (T021-T023) is wired:
T024: apps/speckit-mcp/src/server.ts
T025: apps/speckit-web/src/components/groups/group-members-panel.tsx & group-members-canvas-tab.tsx
T026: apps/speckit-web/src/components/groups/delete-group-dialog.tsx
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (`T001`) + Phase 2 (`T002`–`T004`).
2. Complete Phase 3 (`T005`–`T011`) — automatic provisioning, live `references/members.md`, legacy group upgrade, and MCP catalog publishing.
3. **Validate MVP**: Run `speckit-rest` and `speckit-mcp` tests to verify every group immediately equips agents with symlink awareness.

### Incremental Delivery

1. **MVP (`US1`)**: Provisioning + live member context + legacy upgrade + MCP catalog.
2. **Core Skill Playbook (`US2` + `US3`)**: Complete, functionally verified file-browsing/searching and shell-script/command-execution rules across real symlinked fixtures.
3. **Full Lifecycle & UI (`US4`)**: `.specify` init coexistence, drift detection + explicit sync endpoint/MCP tool/Web UI, and deletion preview separation.
4. **Polish (`Phase 7`)**: README updates + full monorepo verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, `drift.test.ts`).

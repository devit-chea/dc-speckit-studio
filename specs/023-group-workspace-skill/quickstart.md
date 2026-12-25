# Quickstart Validation Guide: Project Group Workspace Agent Skill

**Feature**: `023-group-workspace-skill`  
**Date**: 2026-12-11  
**Spec**: [spec.md](./spec.md) | **Contracts**: [rest-api.md](./contracts/rest-api.md), [skill-package.md](./contracts/skill-package.md)

This guide defines deterministic validation steps to verify end-to-end behavior after implementation.

## Prerequisites

- Node.js `>= 20` (`>= 22` for full workspace including `apps/speckit-acp`) and `pnpm` installed
- Dependencies installed via `pnpm install` from repository root

## 1. Automated Verification Ladder

Run the full workspace verification ladder from the repository root:

```bash
pnpm typecheck
pnpm build
pnpm test
```

Targeted test suites covering this feature:

```bash
pnpm --filter speckit-rest test -- test/groups.test.ts test/group-skill.test.ts
pnpm --filter speckit-mcp test -- test/skills-resources.test.ts test/groups-mcp.test.ts
pnpm --filter speckit-web test -- src/components/groups/groups-ui.test.tsx
pnpm --filter @speckit-studio/specify-cli test -- test/drift.test.ts
```

## 2. End-to-End Validation Scenarios

### Scenario A — Group Creation & Automatic Skill Provisioning (US1)
1. Start `speckit-rest` with `--state-dir /tmp/studio-state`.
2. Create a Project Group via `POST /v1/groups` (`{ "name": "Commerce Platform" }`).
3. **Verify**:
   - Response `group.skill.status === "synced"`, `group.skill.name === "project-group-workspace"`.
   - Both `<groupRoot>/.agents/skills/project-group-workspace/` and `<groupRoot>/.claude/skills/project-group-workspace/` exist with mode `0700` directories and `0600` files (`SKILL.md`, `references/symlink-playbook.md`, `references/members.md`).
   - `references/members.md` reflects the empty member state.

### Scenario B — Live Member Context Sync Across Lifecycle Mutations (US1, US2, US3)
1. Link two local project folders (`api` and `web` — including one path containing a space and one containing a shell script relying on relative paths) via `POST /v1/groups/:groupId/members`.
2. Rename one alias via `PATCH /v1/groups/:groupId/members/:alias`, then unlink one member via `DELETE /v1/groups/:groupId/members/:alias`.
3. **Verify**:
   - After every mutation, `group.skill.status === "synced"` and both `references/members.md` copies immediately match the live alias, canonical target path, `.specify` status, and `healthy` state with zero stale entries.
   - Following the skill's playbook commands from `<groupRoot>` locates files across every healthy symlinked member and executes the member shell script from its resolved canonical directory with exit code `0` and zero files written into `<groupRoot>`.

### Scenario C — Legacy Group Upgrade & Pure-Read Drift Detection (US1, US4)
1. Seed a legacy `<stateDir>/groups.json` group entry without `skillProvisionedVersion` and without `.agents/` or `.claude/` directories on disk.
2. Boot `speckit-rest` in read-write mode and call `GET /v1/groups/:groupId`.
   - **Verify**: The legacy group is automatically upgraded (`group.skill.status === "synced"`) without touching existing member symlinks or user files.
3. Manually delete `<groupRoot>/.agents/skills/project-group-workspace/SKILL.md` on disk, then call `GET /v1/groups/:groupId`.
   - **Verify**: `GET` does not mutate disk and returns `group.skill.status === "missing"` with an actionable `message`.
4. Call `POST /v1/groups/:groupId/skill/sync`.
   - **Verify**: Restores the deleted file atomically, returns `group.skill.status === "synced"`, and emits a `group_skill_sync` telemetry/audit event.

### Scenario D — Coexistence with `.specify` Init, User Files & Deletion Preview (US4)
1. Create a user note file `<groupRoot>/NOTES.md` and a custom user skill `<groupRoot>/.agents/skills/team-notes/SKILL.md`.
2. Initialize group-level `.specify` via `POST /v1/groups/:groupId/init` with integrations.
   - **Verify**: Initialization succeeds, both `.specify/` and `project-group-workspace` survive intact, `references/members.md` now shows `Group .specify: Initialized`, and user files are untouched.
3. Call `GET /v1/groups/:groupId/deletion-preview` on:
   - a clean group (only member symlinks + Studio-managed skill): `ownedEntries` is `[]`, `managedEntries` lists the managed skill directories.
   - the group with `NOTES.md`, `.specify/`, and `team-notes`: `ownedEntries` includes `.specify`, `NOTES.md`, and `.agents/skills/team-notes`, while `managedEntries` lists `project-group-workspace`.
4. Delete the group with `confirm: true`.
   - **Verify**: Group root and managed skill files are removed cleanly; linked external project directories are 100% untouched.

### Scenario E — Security, Read-Only Mode & MCP Skill Catalog (FR-006, FR-014, FR-015)
1. Replace `<groupRoot>/.agents` with a symlink pointing outside `<groupRoot>` and call `GET /v1/groups/:groupId` and `POST /v1/groups/:groupId/skill/sync`.
   - **Verify**: Inspection reports `skill.status === "error"` and sync fails closed with `409 unexpected_skill_entry` without following the symlink.
2. Boot `speckit-rest` with `readonly: true`.
   - **Verify**: No skill files are written on startup, `GET` reports accurate status, and `POST /v1/groups/:groupId/skill/sync` returns `403 readonly`.
3. Connect an MCP client to `speckit-mcp`.
   - **Verify**: `skill://index.json` lists `project-group-workspace`, `skill://project-group-workspace/SKILL.md` and `skill://project-group-workspace/references/symlink-playbook.md` match the workspace skill static content byte-for-byte, and `speckit_sync_group_skill` is registered only in read-write mode.

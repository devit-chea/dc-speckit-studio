# Data Model: Project Group Workspace Agent Skill

**Feature**: `023-group-workspace-skill`  
**Date**: 2026-12-11  
**Spec**: [spec.md](./spec.md)

## 1. Persisted State Extensions (`<stateDir>/groups.json`)

Backwards-compatible additive extension to `PersistedGroup` (schema `version: 1` unchanged). Existing `groups.json` files without the new optional fields load cleanly and trigger one-time startup provisioning in read-write mode.

### `PersistedGroup` (extended)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Unique group identifier matching `PROJECT_ID_RE` |
| `name` | `string` | Yes | Display name (1–120 printable chars) |
| `description` | `string` | No | Optional description (max 500 chars) |
| `members` | `PersistedGroupMember[]` | Yes | Linked member symlink records |
| `createdAt` | `string` (ISO-8601) | Yes | Creation timestamp |
| `updatedAt` | `string` (ISO-8601) | Yes | Last metadata/member update timestamp |
| `skillProvisionedVersion` | `string` | No | **New.** Last successfully provisioned `GROUP_SKILL_VERSION` (e.g. `"1.0.0"`). Absent on legacy groups created before `023-group-workspace-skill`. |
| `skillSyncedAt` | `string` (ISO-8601) | No | **New.** Timestamp of the last successful managed skill sync on disk. |

**Validation Rules**:
- On load (`loadGroupsFile`), `skillProvisionedVersion` and `skillSyncedAt` are preserved only when non-empty strings; invalid or missing values are ignored cleanly (causing non-readonly startup upgrade to provision the group).
- Persisted atomically via temp file + `chmod(0o600)` + `rename` inside `<stateDir>` (`0o700`).

---

## 2. Live API & Domain Entities

### `GroupSkillStatus`

```ts
export type GroupSkillStatus = "synced" | "missing" | "outdated" | "error";
```

| State | Meaning | Recovery Action |
| --- | --- | --- |
| `synced` | All managed skill directories and files exist as real (non-symlink) entries inside `<groupRoot>` and match the expected SHA-256 content hashes for the current group state and `GROUP_SKILL_VERSION`. | None required (manual refresh still allowed in read-write mode). |
| `missing` | One or more required managed skill files or directories do not exist on disk (e.g. deleted manually, or legacy group viewed in read-only mode). | Invoke `POST /v1/groups/:groupId/skill/sync`. |
| `outdated` | All managed skill files exist, but one or more files differ in content hash from expected output (e.g. external member target health changed, skill version upgraded in read-only mode, or manual file drift). | Invoke `POST /v1/groups/:groupId/skill/sync`. |
| `error` | Filesystem permission error (`EACCES`/`EPERM`), or a managed skill path component is a symbolic link or unexpected file type (fail-closed security boundary). | Fix host permissions / remove conflicting symlink, then invoke `POST /v1/groups/:groupId/skill/sync`. |

### `GroupSkillInfo`

Attached as an additive field on `GroupInfo`.

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | `string` | Yes | Canonical Agent Skill identifier (`"project-group-workspace"`). |
| `version` | `string` | Yes | Active Studio skill version (`"1.0.0"`). |
| `status` | `GroupSkillStatus` | Yes | Live on-disk synchronization status. |
| `message` | `string` | No | Human-readable actionable diagnostic when `status !== "synced"`. |
| `paths` | `string[]` | Yes | Workspace-relative paths of provisioned skill directories (`[".agents/skills/project-group-workspace", ".claude/skills/project-group-workspace"]`). |
| `catalogUri` | `string` | Yes | Shared MCP Agent Skills catalog URI (`"skill://project-group-workspace/SKILL.md"`). |
| `lastSyncedAt` | `string` (ISO-8601) | No | Timestamp of last successful sync, when known. |

### `GroupInfo` (extended additively)

All existing fields (`id`, `name`, `description?`, `path`, `initialized`, `members`, `createdAt`, `updatedAt`) remain unchanged, plus:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `skill` | `GroupSkillInfo` | Yes | Live status and metadata for this group's managed Group Workspace Agent Skill. |

### `GroupDeletionPreview` (extended additively)

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `groupId` | `string` | Yes | Group identifier |
| `groupPath` | `string` | Yes | Canonical group root directory path |
| `hasSpecify` | `boolean` | Yes | Whether `<groupRoot>/.specify` exists as a real directory |
| `ownedEntries` | `GroupOwnedEntry[]` | Yes | User-owned non-symlink files/directories (including `.specify` and any non-managed files inside `.agents/` or `.claude/`). Excludes purely Studio-managed skill files. |
| `managedEntries` | `GroupOwnedEntry[]` | Yes | **New.** Studio-managed skill entries inside `<groupRoot>` (e.g. `.agents/skills/project-group-workspace`, `.claude/skills/project-group-workspace`) that will be cleaned up automatically without representing user data loss. |
| `linkedMembers` | `Array<{ alias: string; path: string }>` | Yes | Member symlinks to unlink (external target directories remain untouched). |

---

## 3. Managed On-Disk Skill Artifacts

Each Project Group root `<groupRoot>` contains two identical Studio-managed skill directories:
1. `<groupRoot>/.agents/skills/project-group-workspace/`
2. `<groupRoot>/.claude/skills/project-group-workspace/`

Each directory contains:

| Relative File Path | Mutability | Purpose |
| --- | --- | --- |
| `SKILL.md` | Static per `GROUP_SKILL_VERSION` | Agent Skills compliant primary instructions (symlink mental model, file browsing/searching rules, shell script inspection, resolved-directory command execution, safety rules). |
| `references/symlink-playbook.md` | Static per `GROUP_SKILL_VERSION` | Progressive-disclosure command & shell-script cookbook (safe directory inspection, search flags/targets, `readlink`/`realpath`/`cd -P`, quoting paths with spaces, handling broken links & nested `node_modules`). |
| `references/members.md` | Dynamic per group | Auto-synced group metadata & sanitized Markdown table of linked members (`alias`, canonical `path`, `.specify` status, live `health`, `healthMessage`). |

---

## 4. State Transitions

```text
[Legacy Group (no skillProvisionedVersion)]
   │
   ├── (Server startup, readonly=false) ──► Auto-provision ──► [synced]
   └── (Server startup, readonly=true)  ──► Pure inspect   ──► [missing]

[New Group created (readonly=false)]
   └── create() + syncGroupSkill() ──────────────────────────► [synced]

[synced]
   ├── Group mutation (update / link / unlink / rename / relink / repair / initSpecify)
   │      ├── Write succeeds ────────────────────────────────► [synced]
   │      └── Permission / symlink conflict ─────────────────► [error]
   ├── External deletion of managed skill file(s) ───────────► [missing]
   ├── External file edit OR external target folder moved ───► [outdated]
   └── Planted symlink at managed skill path component ──────► [error]

[missing | outdated | error]
   └── POST /v1/groups/:groupId/skill/sync (readonly=false)
          ├── Write succeeds ────────────────────────────────► [synced]
          └── Write fails (EACCES / symlink conflict) ───────► 409/422 error + [error]
```

**Invariants**:
- No mutation ever executes when `config.readonly === true`.
- Managed skill writes NEVER follow symbolic links at any path segment under `<groupRoot>`.
- Managed skill writes NEVER modify, overwrite, or delete user files, custom sibling skills, `.specify/`, or any linked external member directory.

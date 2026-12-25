# Data Model: Project Groups (Virtual Monorepo Workspaces)

**Feature**: `008-project-groups`  
**Date**: 2026-12-03  
**Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

---

## 1. Filesystem Layout (`apps/speckit-rest`)

Inside Studio's configured state directory (`config.stateDir`, defaulting to `$XDG_STATE_HOME/speckit-rest` or `~/.local/state/speckit-rest`, or overridden via `--groups-dir` / `SPECKIT_REST_GROUPS_DIR`):

```text
<stateDir>/                        # mode 0700
├── projects.json                  # mode 0600 (existing standalone registered projects)
├── groups.json                    # mode 0600 (NEW: atomic persisted group metadata)
├── jobs.json                      # mode 0600 (existing)
├── sessions.json                  # mode 0600 (existing)
└── groups/                        # mode 0700 (default groupsDir)
    └── <groupId>/                 # mode 0700 (managed group workspace root)
        ├── .specify/              # OPTIONAL (created via POST /v1/groups/:groupId/init)
        ├── specs/                 # OPTIONAL (created when features are added to group)
        ├── <alias-1> -> /abs/path/to/repo-a   # Studio-managed dir symlink
        └── <alias-2> -> /abs/path/to/repo-b   # Studio-managed dir symlink
```

**Invariants**:
- `<groupsDir>` and every `<groupsDir>/<groupId>` MUST be created with mode `0700`.
- `<stateDir>/groups.json` MUST be written atomically via temp file (`0600`) + `fs.renameSync`.
- Member links MUST only ever be direct child symlinks of `<groupsDir>/<groupId>` pointing to canonical absolute directory paths on disk.
- `<groupsDir>/<groupId>/.specify` and `<groupsDir>/<groupId>/specs` MUST be real non-symlink directories (enforced by existing `assertNoSymlinkPath`).

---

## 2. Persisted Group Store Schema (`<stateDir>/groups.json`)

```ts
/** Versioned envelope persisted in <stateDir>/groups.json (mode 0600). */
export interface PersistedGroupsFile {
  version: 1;
  groups: PersistedGroup[];
}

export interface PersistedGroup {
  /** Unique workspace ID matching PROJECT_ID_RE; collision-free with projects. */
  id: string;
  /** Human-friendly display name (1..120 chars, trimmed). */
  name: string;
  /** Optional short description (0..500 chars). */
  description?: string;
  /** Managed member symlink links inside <groupsDir>/<id>. */
  members: PersistedGroupMember[];
  /** ISO-8601 creation timestamp. */
  createdAt: string;
  /** ISO-8601 last-update timestamp. */
  updatedAt: string;
}

export interface PersistedGroupMember {
  /** Direct subdirectory symlink name inside <groupsDir>/<groupId>. */
  alias: string;
  /** Canonical absolute directory path resolved via fs.realpath when linked. */
  targetPath: string;
  /** Stable non-colliding workspace ID used when target has `.specify` and is not standalone-registered. */
  memberWorkspaceId: string;
  /** ISO-8601 timestamp when linked. */
  addedAt: string;
}
```

### Validation Rules

| Field | Rule | Error Code |
| --- | --- | --- |
| `id` | Matches `PROJECT_ID_RE` (`/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`); derived from `name` via `sanitizeId` if omitted; unique across all groups AND all root/registered projects | `400 bad_request`, `409 id_conflict` |
| `name` | Non-empty trimmed string, `1..120` chars, no NUL bytes or control chars | `400 bad_request` |
| `description` | Optional string, `<= 500` chars, no NUL bytes | `400 bad_request` |
| `members[].alias` | Matches `GROUP_ALIAS_RE` (`/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`); NOT in reserved denylist (`.`, `..`, `.specify`, `specs`, `.git`, `.agents`, `.claude`, `.codex`, `.github`, `.cursor`, `.vscode`); unique within group; must not collide with any existing entry on disk at `<groupRoot>/<alias>` | `400 invalid_alias`, `409 alias_conflict` |
| `members[].targetPath` | Absolute path (after `~` expansion), no NUL bytes, exists on disk (`realpath`), is a readable directory; MUST NOT be inside `<groupRoot>`, an ancestor of `<groupRoot>`/`<groupsDir>`/`<stateDir>`, or inside `<groupsDir>` (another group); unique `targetPath` per group | `400 bad_request`, `403 path_not_allowed`, `400 cyclic_member_target`, `404 not_found`, `409 duplicate_member_target` |
| `members.length` | Bounded to `<= 100` members per group | `400 group_member_limit` |

---

## 3. Read / View Models (`packages/client` & `apps/speckit-rest`)

### 3.1 `GroupMemberHealth` & `GroupMemberInfo`

```ts
export type GroupMemberHealth =
  | "healthy"           // Symlink exists, points to targetPath, target is a readable directory
  | "broken_target"     // Symlink exists, but targetPath no longer exists or is not a directory
  | "missing_link"      // Target may exist, but <groupRoot>/<alias> symlink is missing on disk
  | "inaccessible"      // Target exists but permission denied (EACCES / EPERM)
  | "drifted_link"      // <groupRoot>/<alias> is a symlink pointing elsewhere than persisted targetPath
  | "unexpected_entry"; // <groupRoot>/<alias> exists on disk as a real file/dir (not a symlink)

export interface GroupMemberInfo {
  alias: string;
  path: string;
  /**
   * Resolvable Spec Kit project ID if `hasSpecify` is true and `health === "healthy"`:
   * - equals the existing standalone project ID if `path` is registered or root-discovered,
   * - otherwise equals `memberWorkspaceId` (source: "group-member").
   * Null when the folder has no `.specify/` or is unhealthy.
   */
  projectId: string | null;
  /** Whether the member is also a standalone registered/root project (vs. group-only folder). */
  isStandaloneRegistered: boolean;
  /** Whether `<path>/.specify` currently exists as a directory. */
  hasSpecify: boolean;
  health: GroupMemberHealth;
  /** Human-readable explanation when health !== "healthy". */
  healthMessage?: string;
  addedAt: string;
}
```

### 3.2 `GroupInfo` & `GroupDeletionPreview`

```ts
export interface GroupInfo {
  id: string;
  name: string;
  description?: string;
  /** Absolute path to <groupsDir>/<id>. */
  path: string;
  /** True when <path>/.specify currently exists as a non-symlink directory. */
  initialized: boolean;
  members: GroupMemberInfo[];
  createdAt: string;
  updatedAt: string;
}

export interface GroupOwnedEntry {
  name: string;
  kind: "directory" | "file";
}

export interface GroupDeletionPreview {
  groupId: string;
  groupPath: string;
  hasSpecify: boolean;
  /** Non-symlink files/dirs inside <groupRoot> that WILL be deleted. */
  ownedEntries: GroupOwnedEntry[];
  /** Linked member symlinks that will ONLY be unlinked (targets untouched). */
  linkedMembers: Array<{ alias: string; path: string }>;
}
```

### 3.3 Additive Extension to `ProjectInfo`

```ts
export interface ProjectInfo {
  id: string;
  path: string;
  root: string;
  initialized: boolean;
  source?: "root" | "registered" | "group" | "group-member";
  /** Group IDs that currently link to this project's canonical path (omitted or [] if ungrouped). */
  groupIds?: string[];
}
```

*Backward compatibility*: `GET /v1/projects` continues returning only `"root"` and `"registered"` projects (so existing clients and tests see the exact same standalone project set), enriched with additive `groupIds: string[]`. `apps/speckit-web` uses `groupIds` to hide grouped projects from the top-level **Projects** section (FR-004).

---

## 4. State Transitions

### 4.1 Group `.specify` Lifecycle

```text
  [Uncreated]
       │ POST /v1/groups
       ▼
  [Active, initialized = false]
       │  (Agent chat & member linking fully active)
       │ POST /v1/groups/:id/init  (or manual/agent creation of .specify/)
       ▼
  [Active, initialized = true]
       │  (Full SDD, Focus Workspace, Bugs/Assessments, Verify, CLI active)
       │ DELETE /v1/groups/:id (confirm: true)
       ▼
  [Deleted]  (all symlinks unlinked first; group root removed; external targets untouched)
```

### 4.2 Member Link Health State Machine

```text
  [Unlinked]
       │ POST /v1/groups/:id/members
       ▼
  [healthy] ──(external target moved/deleted)──► [broken_target] ──(PATCH relink)──► [healthy]
       │                                                │
       │──(external target chmod 000)──► [inaccessible] │──(DELETE unlink)──► [Unlinked]
       │                                                │
       │──(symlink deleted externally)──► [missing_link]──(POST repair)────► [healthy]
       │
       │──(symlink retargeted externally)──► [drifted_link]──(POST repair / DELETE)
       │
       └──(symlink replaced by real file/dir)──► [unexpected_entry] (requires manual cleanup; never rm'd)
```

---

## 5. `apps/speckit-acp` SQLite Schema Extension (Drizzle Migration `0004`)

Add one non-breaking additive column to `agent_sessions` so persisted sessions explicitly record whether they belong to a single project or a Project Group:

### Migration `0004_group_sessions.sql`

```sql
ALTER TABLE `agent_sessions` ADD COLUMN `workspace_kind` text NOT NULL DEFAULT 'project';
```

### Rollback `0004_group_sessions.down.sql`

```sql
-- Rollback for 0004_group_sessions.sql (manual operator rollback; SQLite >= 3.35.0)
ALTER TABLE `agent_sessions` DROP COLUMN `workspace_kind`;
```

### Drizzle Schema Field (`apps/speckit-acp/src/registry/schema.ts`)

```ts
workspaceKind: text("workspace_kind").$type<WorkspaceKind>().notNull().default("project"),
```

where `export type WorkspaceKind = "project" | "group";`.

- **Existing rows**: Automatically receive `workspace_kind = 'project'`.
- **Group sessions**: Inserted with `projectId = group.id`, `cwd = group.path`, `workspaceKind = "group"`, `sandboxName = null`, `sandboxMode = null`, `sandboxStatus = null`.
- **Queries**: All Drizzle queries continue using explicit column selection (no `SELECT *`, Constitution Principle IV).
- **Indexes**: Existing `agent_sessions_project_activity_idx (project_id, last_activity_at DESC)` serves group session listings with zero extra index overhead.

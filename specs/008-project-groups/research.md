# Phase 0 Research: Project Groups (Virtual Monorepo Workspaces)

**Feature**: `008-project-groups`  
**Date**: 2026-12-03  
**Spec**: [spec.md](./spec.md)

This document resolves every architectural and technical decision required before authoring the data model and contracts for Project Groups.

---

## R1: Managed Storage Location & Persistence Ownership

- **Decision**: `apps/speckit-rest` owns Project Group metadata and managed workspace directories.
  - Group definitions are persisted atomically in `<stateDir>/groups.json` (mode `0600`, temp-file + `fs.renameSync`), following the same pattern as `<stateDir>/projects.json`, `jobs.json`, and `sessions.json`.
  - Managed group workspace root directories live at `<groupsDir>/<groupId>` (created with mode `0700`), where `groupsDir` resolves in order:
    1. `--groups-dir <dir>` CLI flag / `SPECKIT_REST_GROUPS_DIR` env var (optional override),
    2. `<stateDir>/groups` (default whenever `stateDir` is configured — in CLI runs this defaults to `$XDG_STATE_HOME/speckit-rest/groups` or `~/.local/state/speckit-rest/groups`, co-located inside Studio's local state area alongside `projects.json` and sibling to `speckit-acp`'s `sessions.db`; when operators configure a shared `--state-dir`, `sessions.db`, `projects.json`, `groups.json`, and `groups/<groupId>/` sit side by side).
    3. If neither `groupsDir` nor `stateDir` is configured (embedded/in-memory server mode without a writable state directory), group creation fails explicitly with `503 groups_unconfigured` rather than writing to `/tmp` or the user's home directory.
- **Rationale**:
  - Preserves Constitution Principle V's one-way dependency boundary: Presentation (`apps/speckit-web`) → Domain/Gateway (`apps/speckit-acp`, `apps/speckit-mcp`) → Data/IO (`apps/speckit-rest`).
  - `apps/speckit-rest` is already the sole authority for project registration, folder browsing, SDD/workspace filesystem access, `specify` CLI execution, OpenAPI, and `@speckit-studio/client`.
  - `apps/speckit-acp` already resolves every workspace `cwd` by calling `speckit-rest` (`RestProjectResolver`), avoiding duplicated registry state or circular dependencies between services.
- **Alternatives considered**:
  - *Store group metadata in `apps/speckit-acp`'s SQLite `sessions.db`*: Rejected because `speckit-rest` would have to depend on `speckit-acp` to serve group SDD/workspace/CLI/MCP routes, inverting the service architecture and coupling file-IO APIs to the agent gateway.
  - *Create a standalone SQLite database inside `apps/speckit-rest`*: Rejected as speculative complexity (Constitution Principle V) when `speckit-rest` already persists `projects.json`, `jobs.json`, and `sessions.json` with atomic `0600` JSON stores and has zero native addon dependencies (`better-sqlite3` is isolated to `apps/speckit-acp`).

---

## R2: Workspace Identity, Unified Resolution & Navigation Visibility

- **Decision**:
  - Group IDs use the same strict identifier grammar as projects (`PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`) and share a collision-free namespace with registered/root projects (`409 id_conflict` if a group ID matches an existing project ID or vice versa).
  - `apps/speckit-rest` exposes dedicated `/v1/groups` routes for group lifecycle, member links, health, deletion preview, and `.specify` initialization.
  - **SDD/Workspace/Verify/CLI reuse (zero route duplication)**:
    - `ProjectRegistry.resolve(id)` resolves:
      1. Configured `--root` projects (with `.specify/`),
      2. Manually registered projects in `projects.json` (with `.specify/`),
      3. Managed Project Groups whose root contains `.specify/` (`initialized: true`),
      4. Linked group member directories that contain `.specify/` on disk even if they were never registered standalone (`source: "group-member"`, assigned a stable non-colliding `memberProjectId` derived on link or deterministically from group/alias).
    - Consequently, all existing `/v1/projects/:id/sdd/*`, `/v1/projects/:id/workspaces/*`, `/v1/projects/:id/verify/*`, `/v1/projects/:id/<cli-command>`, Focus Workspace, and MCP tools work immediately for initialized Project Groups and `.specify`-bearing group members without duplicating SDD endpoints.
  - **Standalone vs. Grouped visibility (FR-004 / Q1 Option C)**:
    - `GET /v1/projects` continues to return root and manually registered Spec Kit projects (plus an additive `groupIds: string[]` field on each `ProjectInfo` listing every group whose member canonical path matches `project.path`).
    - `source: "group-member"` folders (linked directly into a group without ever being standalone-registered) are NOT added to the standalone `GET /v1/projects` list; they are returned inside `GET /v1/groups` (`members[].projectId` when `hasSpecify === true`, `null` when `hasSpecify === false`) and remain resolvable by `ProjectRegistry.resolve(memberProjectId)` while linked.
    - `apps/speckit-web`'s sidebar displays all groups under a **Groups** section (expanding to show each group's sessions and linked members) and hides projects with `groupIds.length > 0` from the ungrouped **Projects** section. Unlinking a standalone-registered project from its last group makes `groupIds` empty so it automatically reappears under **Projects**.
  - **ACP Gateway Resolution (`apps/speckit-acp`)**:
    - `RestProjectResolver` fetches both `GET /v1/projects` and `GET /v1/groups` in parallel and exposes `ProjectRef { id, path, kind: "project" | "group" }` (also including healthy `.specify`-bearing `group-member` project refs so agents can also open member-specific chats).
    - Groups are resolvable by `speckit-acp` **whether or not `.specify/` is initialized**, so agents can always run in `<groupsDir>/<groupId>`.
    - `agent_sessions` gains one additive column `workspace_kind` (`"project" | "group"`, default `"project"`) via Drizzle migration `0004_group_sessions.sql` + `0004_group_sessions.down.sql`.
- **Rationale**:
  - Maximizes reuse of existing SDD, Focus Workspace, MCP, and ACP session infrastructure while keeping backward compatibility for all existing `GET /v1/projects` callers and tests.
  - Cleanly supports both standalone-registered projects added to a group AND arbitrary local directories (with or without `.specify/`) linked directly into a group.
- **Alternatives considered**:
  - *Duplicate all SDD/workspace routes under `/v1/groups/:groupId/sdd/*`*: Rejected; would duplicate ~1,000+ lines of SDD/workspace/OpenAPI/client/web code and diverge over time.
  - *Auto-register every linked `.specify` folder into `projects.json`*: Rejected; would leak member projects into the ungrouped Projects list if later unlinked, violating FR-004 ("returning to the ungrouped Projects list only if unlinked from all groups while still registered as a standalone Spec Kit project").

---

## R3: Symlink Security Boundary & Safe Filesystem Operations

- **Decision**: Enforce a strict allowlist-only symlink policy for Project Groups that preserves Constitution Principle II defense-in-depth:
  - **Alias validation**: `GROUP_ALIAS_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/`, plus explicit denylist of reserved names (`.`, `..`, `.specify`, `specs`, `.git`, `.agents`, `.claude`, `.codex`, `.github`, `.cursor`, `.vscode`). Leading dots, path separators (`/`, `\`), NUL bytes, and Windows-reserved characters are rejected with `400 invalid_alias`.
  - **Target validation & cycle prevention** on `POST /v1/groups/:groupId/members` and relink (`PATCH /v1/groups/:groupId/members/:alias`):
    - Expand leading `~`, require absolute path, canonicalize with `fs.realpath`, verify `fs.stat` is a directory and readable (`fs.access(R_OK)`).
    - Reject (`403 path_not_allowed` / `400 cyclic_member_target`) if:
      - `within(groupRootReal, targetReal)` (self-link or path inside the group root),
      - `within(targetReal, groupRootReal)` or `within(targetReal, groupsDirReal)` or (when `stateDir` exists) `within(targetReal, stateDirReal)` (ancestor directory containing the group or Studio state — prevents recursive symlink loops),
      - `within(groupsDirReal, targetReal)` (another managed group folder — prevents nested-group cycles).
    - Reject (`409 duplicate_member_target`) if another member in the same group already resolves to `targetReal`.
    - Reject (`409 alias_conflict`) if `alias` is already registered in the group OR if `fs.lstat(<groupRoot>/<alias>)` succeeds (any existing file, directory, or symlink on disk).
  - **Symlink creation**: `fs.symlink(targetReal, linkPath, "dir")`. Map `EPERM`/`EACCES` to `422 symlink_not_permitted` with actionable guidance; never fall back to copying files.
  - **SDD & Workspace file confinement**:
    - Within `<groupRoot>`, `.specify/` and `specs/` MUST remain real non-symlink directories (`assertNoSymlinkPath` in `workspaces.ts` and `sdd.ts` remains unchanged and strictly rejects any symlink inside `.specify/` or `specs/`).
    - `ProjectRegistry.isInsideRoots(p)` permits paths resolving inside `<groupRoot>` OR inside any explicitly registered member's canonical `targetPath`, while rejecting any path resolved via an unregistered symlink or `..` escape.
  - **Safe unlink (`DELETE /v1/groups/:groupId/members/:alias`)**:
    - Inspect `<groupRoot>/<alias>` with `fs.lstat` (never `fs.stat`).
    - Only remove via `fs.unlink` when `lst.isSymbolicLink()` is true. If `ENOENT`, cleanly remove metadata. If `lst` is a real non-symlink file/directory, refuse with `409 unexpected_non_symlink` rather than deleting user files.
  - **Safe group deletion (`DELETE /v1/groups/:groupId`)**:
    - Require explicit `confirm: true` (returns `400 confirmation_required` otherwise).
    - Provide `GET /v1/groups/:groupId/deletion-preview` listing `ownedEntries` (all non-symlink top-level entries inside `<groupRoot>`, e.g., `.specify`, `specs`, notes) and `linkedMembers` (symlinks to be unlinked only).
    - Execution order: (1) enumerate direct entries via `readdir({ withFileTypes: true })` and `fs.unlink` every symlink first (defense-in-depth so no recursive traversal can ever touch a symlink target), (2) `fs.rm(groupRootReal, { recursive: true, force: false })`, (3) remove group from `groups.json` atomically.
- **Rationale**: Eliminates symlink escape, recursive agent loops, accidental deletion of external repositories, and silent copy fallbacks while giving host agents full transparent access to declared member directories.
- **Alternatives considered**:
  - *Allow nested groups (group linking another group)*: Rejected because transitive symlink cycles and ambiguous deletion/health semantics add significant risk with minimal user benefit in v1.
  - *Allow `fs.rm` directly on `<groupRoot>` without unlinking symlinks first*: Rejected in favor of explicit symlink-unlink-first defense-in-depth, guaranteeing by construction that external target directories are never touched.

---

## R4: Group-Level `.specify` Initialization via `specify init`

- **Decision**:
  - Keep `init` in `EXCLUDED_COMMANDS` in `apps/speckit-rest/src/registry.ts` so arbitrary filesystem paths cannot be initialized via generic CLI routes and `apps/speckit-rest/test/drift.test.ts` remains green.
  - Implement a dedicated group-scoped endpoint `POST /v1/groups/:groupId/init` (`write` scope, blocked in `--readonly` mode, serialized per-group via `KeyedMutex`).
  - Verified against `specify init --help` (Spec Kit `1.4.4.dev0`): invoke `config.specifyBin` via `runProcess` (`shell: false`, scrubbed `SPECKIT_REST_*` env, bounded output `config.maxOutputBytes`, explicit timeout `config.timeoutMs`, `cwd: groupRootReal`) with discrete `argv`:
    ```text
    ["init", "--here", "--force", "--non-interactive", "--ignore-agent-tools", ...optionalFlags]
    ```
    where optional validated flags are:
    - `--integration <slug>` (optional; validated against `/^[a-z0-9][a-z0-9-]{0,63}$/`),
    - `--script <sh|ps|py>` (optional; defaults to host platform: `"ps"` on win32, `"sh"` otherwise).
  - Never pass `--trust-integration`, `--trust-extension-urls`, or `--allow-symlinks`.
  - Pre-check: if `<groupRoot>/.specify` already exists as a directory, return `409 already_initialized`.
  - Failure handling: if `specify init` exits non-zero, times out, or `ENOENT` (binary unavailable), return a structured coded error (`502 init_failed`, `504 init_timeout`, or `503 specify_unavailable`) with scrubbed diagnostics and leave the group and all existing member symlinks intact.
  - In the Create Group UI dialog, toggling **"Initialize `.specify` in group root"** creates the group first (`POST /v1/groups`) and then immediately invokes `POST /v1/groups/:groupId/init`. If initialization fails, the created group remains intact and the UI displays an inline error with a 1-click **Retry** button.
- **Rationale**:
  - `specify init` uses assets bundled inside `specify-cli` (offline-safe, matches installed Spec Kit version).
  - Separating `POST /v1/groups` (fast, synchronous filesystem folder creation) from `POST /v1/groups/:groupId/init` (subprocess execution) keeps creation resilient and cleanly testable with `apps/speckit-rest/test/fixtures/fake-specify.mjs`.
- **Alternatives considered**:
  - *Run `specify init` inside `POST /v1/groups` as a single monolithic request*: Rejected because a transient `specify` failure would either leave the user unsure whether the group was created or discard the group unnecessarily; two explicit composable endpoints let the UI chain them seamlessly and support on-demand init later with the exact same endpoint.
  - *Remove `init` from `EXCLUDED_COMMANDS`*: Rejected because exposing generic `init` would weaken Studio's strict full-path project registration model and require changing existing drift/security tests.

---

## R5: Fail-Closed Docker Sandbox Rejection for Groups (FR-010 / Q3)

- **Decision**:
  - **Backend (`apps/speckit-acp/src/server.ts`)**: When `POST /v1/acp/sessions` resolves `project` with `kind === "group"` and `body.sandbox !== undefined`, immediately reject with HTTP `422` and structured error `{ error: { code: "sandbox_unsupported_for_group", message: "Docker Sandbox is not supported for Project Groups yet. Start a host session instead." } }`. Never ignore `body.sandbox` or fall back to unsandboxed host execution.
  - **Backend (`apps/speckit-rest/src/project-settings.ts`)**: `GET /v1/projects/:id/settings` returns default non-sandboxed settings (`isDefaultEnabled: false, isJobsSandboxed: false`) for groups; `PATCH /v1/projects/:id/settings` rejects enabling sandbox (`isDefaultEnabled: true` or `isJobsSandboxed: true`) for a group with `422 sandbox_unsupported_for_group`.
  - **Frontend (`apps/speckit-web/src/acp/sandbox-options.ts`)**: Extend `resolveSandboxToggleState` with `isGroup?: boolean`. When `isGroup === true`, return `{ isVisible: true, isEnabled: false, isDisabled: true, disabledReason: "Docker Sandbox is not supported for Project Groups yet. Sessions run on the host." }` so the user sees an honest, accessible explanation right in the composer instead of a broken toggle.
- **Rationale**: Satisfies both FR-010 and Constitution Principle II's non-negotiable fail-closed sandbox invariant at every layer (UI, REST settings, ACP session creation).
- **Alternatives considered**:
  - *Hide the sandbox toggle completely on groups*: Rejected because users familiar with single-project sandbox toggles might wonder why it disappeared or mistakenly assume sandboxing is active; showing it visibly disabled with `disabledReason` is clearer and matches existing `AgentComposer` UX.

---

## R6: Link Health Detection, Drift Repair & Audit Trail

- **Decision**:
  - **Live health evaluation** on `GET /v1/groups` and `GET /v1/groups/:groupId`:
    For each persisted member `{ alias, targetPath }`:
    1. `lstat(<groupRoot>/<alias>)`:
       - `ENOENT` → `health: "missing_link"`
       - Not a symlink → `health: "unexpected_entry"` (mapped cleanly in UI with recovery guidance; never overwritten automatically)
       - Symlink whose `readlink` target does not match `targetPath` → `health: "drifted_link"` (or repaired via explicit repair action)
    2. `stat(targetPath)` + `access(targetPath, R_OK)`:
       - `ENOENT` / `ENOTDIR` → `health: "broken_target"`
       - `EACCES` / `EPERM` → `health: "inaccessible"`
       - Otherwise → `health: "healthy"`, and check `isDir(path.join(targetPath, ".specify"))` → `hasSpecify: boolean`.
    Health checks run concurrently (`Promise.all`) with bounded I/O (`lstat`/`stat`/`access` only — no directory walks), completing in `<5ms` for typical groups (<=50 members).
  - **Recovery endpoints**:
    - `PATCH /v1/groups/:groupId/members/:alias`: update `alias` (atomic symlink rename/recreate) and/or relink `path` to a new validated target directory.
    - `POST /v1/groups/:groupId/members/:alias/repair`: recreate a missing symlink (`missing_link`) when `targetPath` still exists and passes validation.
  - **Audit logging (`apps/speckit-rest/src/audit.ts`)**:
    - Extend `RequestAuditMeta` with optional `group?: string` and `action?: string` fields so `group_create`, `group_rename`, `group_delete`, `group_init`, `group_member_link`, `group_member_update`, `group_member_repair`, and `group_member_unlink` emit structured JSONL audit entries with timestamp, tokenName, scope, method, url, status, durationMs, `group`, and `action` (no raw file contents or tokens).
  - **MCP Server (`apps/speckit-mcp`)**:
    - Add read tools (`speckit_list_groups`, `speckit_get_group`) and write tools (omitted in `--readonly` mode: `speckit_create_group`, `speckit_delete_group`, `speckit_link_group_member`, `speckit_unlink_group_member`, `speckit_init_group_specify`) delegating to `SpecKitRestClient`.
    - Existing `speckit_sdd_*` and `speckit_feature_*` MCP tools automatically work for initialized groups and `.specify`-bearing members via `projectId`.
- **Rationale**: Guarantees real-time visibility into external filesystem changes (moved/deleted repos, missing symlinks) without background file-watcher overhead, and satisfies FR-016, FR-018, and SC-006.
- **Alternatives considered**:
  - *Persist health state and rely on `fs.watch` daemons*: Rejected because OS file watchers don't reliably fire across disconnected volumes/symlinks, consume file descriptors, and can drift from actual disk state. Computing `lstat`/`stat` on read is stateless, exact, and sub-millisecond.

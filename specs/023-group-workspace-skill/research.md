# Research: Project Group Workspace Agent Skill

**Feature**: `023-group-workspace-skill`  
**Date**: 2026-12-11  
**Spec**: [spec.md](./spec.md)

## 1. Agent Skill Discovery Across Studio Harnesses

### Decision
Provision the Group Workspace Agent Skill (`project-group-workspace`) into **both** standard project-scoped workspace skill directories inside `<groupRoot>`—`.agents/skills/project-group-workspace/` and `.claude/skills/project-group-workspace/`—using real managed files, **and** bundle the static skill in `apps/speckit-mcp/skills/project-group-workspace/` so it is also served through MCP `skill://` resources.

### Rationale
- Spec Kit Studio launches three built-in ACP coding agent harnesses (`apps/speckit-acp/src/agents.ts`: `claude`, `agy`, `opencode`) plus supports Spec Kit CLI integrations (`codex`, `gemini`, `copilot`).
  - Antigravity (`agy`), OpenCode, and Codex discover project-local Agent Skills under `.agents/skills/<skill-name>/SKILL.md`.
  - Claude Code discovers project-local Agent Skills under `.claude/skills/<skill-name>/SKILL.md`.
  - MCP-connected agents discover bundled Agent Skills via `apps/speckit-mcp/src/skills.ts` (`skill://index.json`, `skill://<name>/SKILL.md`, `skill://{skill}/{+path}`) and MCP server `instructions`.
- Writing real managed files to both `.agents/skills/project-group-workspace/` and `.claude/skills/project-group-workspace/` (rather than symlinking one to the other) avoids symlink-filtering quirks in agent skill loaders and keeps both trees self-contained.
- Both `.agents` and `.claude` are already reserved in `RESERVED_ALIASES` inside `apps/speckit-rest/src/modules/groups/group-fs.ts`, guaranteeing member aliases can never collide with managed skill directories.

### Alternatives Considered
- **`.agents/skills/` only**: Claude Code does not consistently scan `.agents/skills/` without `.claude/skills/`, violating FR-005 (discoverable across all supported Studio harnesses).
- **MCP `skill://` resource only**: Agents running in a group workspace without MCP resources enabled—or agents that rely primarily on workspace-local skill auto-loading—would not receive per-group live member mappings (`references/members.md`).
- **Root `AGENTS.md` / `CLAUDE.md` files**: Pollutes the group root with non-skill files that users commonly author themselves, risking overwrites of user-created instructions (violating FR-012) and failing the Agent Skills progressive-disclosure standard (FR-001).

---

## 2. Skill Package Structure & Content Scope

### Decision
Structure `project-group-workspace` per the Agent Skills specification (`https://agentskills.io/specification`) validated by `apps/speckit-mcp/src/skills.ts`:
- `SKILL.md` — concise primary instructions with valid YAML frontmatter (`name`, `description`, `license`, `compatibility`, `metadata`), covering:
  1. **Workspace Mental Model**: Group root is a Studio-managed virtual monorepo; every top-level linked member directory is a symbolic link to an independent external repository (with its own `.git`, lockfiles, dependencies, build tooling, and optional `.specify/`); group root may contain shared files and optional group-level `.specify/`.
  2. **File Browsing & Searching Rules**: Why default search/glob tools skip symlinks and falsely report empty directories; how to inspect links (`ls -la`, `readlink`), read `references/members.md` first, search/browse each healthy member explicitly (following top-level member symlinks or targeting resolved member paths directly), separate group `.specify/` from `<alias>/.specify/`, handle unhealthy links gracefully without creating directories, and avoid unbounded deep symlink recursion (e.g., `node_modules`) or escaping registered member boundaries.
  3. **Shell Script Inspection & Command Execution Rules**: Always locate and read a shell script before running it (reviewing behavior, expected working directory, arguments, and side effects); always enter the member's resolved canonical directory (`cd -P` / `realpath` / canonical path from `references/members.md`) before running tests, builds, linters, package managers, git commands, or member scripts; quote paths safely when containing spaces or special characters; isolate multi-member workflows per member without polluting the group root or sibling repos; ask user confirmation before executing destructive or unverified scripts.
- `references/symlink-playbook.md` — progressive-disclosure cookbook with concrete safe patterns and failure-mode explanations for file browsing, searching, shell script reading, and resolved-directory command execution.
- `references/members.md` (workspace-provisioned only) — Studio-generated live inventory of the specific Project Group (`id`, `name`, optional `description`, `groupPath`, `initialized` status, `skillVersion`) and a sanitized Markdown table of all linked members (`alias`, canonical `path`, `hasSpecify`, `health`, `healthMessage`).

### Rationale
- Matches the exact progressive-disclosure structure already established by `apps/speckit-mcp/skills/erd-schema-designer/`.
- Keeping `SKILL.md` focused and placing detailed examples in `references/symlink-playbook.md` and live inventory in `references/members.md` prevents context bloat while giving agents exact member mappings on demand.
- Separating static instructions from dynamic member data makes drift detection trivial and allows `speckit-mcp` to bundle the exact same static `SKILL.md` and `references/symlink-playbook.md` verified by a deterministic parity test.

### Alternatives Considered
- **Single monolithic `SKILL.md` containing dynamic member tables**: Forces rewriting and re-reading the entire instruction manual on every member link/unlink and breaks parity with the static MCP catalog skill.
- **Separate shared workspace package `@speckit-studio/group-skill`**: Rejected under Constitution Principle V ("prefer writing small utilities twice before abstracting a shared workspace package"); keeping the generator module inside `apps/speckit-rest/src/modules/groups/` and verifying static parity in `apps/speckit-mcp/test/skills-resources.test.ts` is minimal and zero-overhead.

---

## 3. Coexistence with `specify init --here` (Group `.specify` Initialization)

### Decision
Verify and rely on `buildInitHereArgs()` (`packages/specify-cli/src/sdd.ts`), which already passes `--here --force --non-interactive --ignore-agent-tools`, and immediately invoke `GroupSkillService.syncGroupSkill()` at the end of `GroupsInitService.initSpecify()` while still holding `this.mutex.run("group:" + groupId, ...)`.

### Rationale
- `specify init --here --force` writes `.specify/` and agent integration files (potentially under `.agents/` or `.claude/`) without prompting or failing when `.agents/` already exists.
- Re-syncing `project-group-workspace` inside the same per-group mutex immediately after `initSpecify` guarantees two invariants: (a) even if an integration installer rewrites `.agents/skills/` or `.claude/skills/`, `project-group-workspace` is preserved intact, and (b) `references/members.md` immediately updates `Group .specify` from `Not initialized` to `Initialized`.

### Alternatives Considered
- **Moving the group skill out of `.agents/skills/`**: Breaks standard Agent Skills discovery across Antigravity, OpenCode, and Codex.
- **Skipping re-sync after `initSpecify`**: Would leave `references/members.md` reporting stale `Group .specify: Not initialized` status until the next member change.

---

## 4. Upgrading Existing Groups vs. Pure-Read Drift Detection & Read-Only Mode

### Decision
Add optional additive persistence fields `skillProvisionedVersion?: string` and `skillSyncedAt?: string` on `PersistedGroup` in `<stateDir>/groups.json` (keeping `version: 1` backwards-compatible).
- **Startup upgrade (FR-009)**: When `GroupRegistry` initializes (`onModuleInit`) and `!config.readonly`, automatically sync any persisted group whose `skillProvisionedVersion !== GROUP_SKILL_VERSION` (wrapped per-group in `KeyedMutex`), updating `skillProvisionedVersion` and `skillSyncedAt` on success. Failures are logged and never crash server boot.
- **Pure-read inspection (FR-011 & FR-014)**: `GET /v1/groups` and `GET /v1/groups/:groupId` NEVER mutate disk. Instead, `GroupSkillService.inspectSkill()` verifies the managed directories/files on disk against expected SHA-256 content hashes (computed from current group metadata and live member health) and reports `synced`, `missing`, `outdated`, or `error`.
- **On-demand repair/sync**: `POST /v1/groups/:groupId/skill/sync` (`@Mutating()`, `@TelemetryMeta({ action: "group_skill_sync" })`) re-writes all managed skill files atomically inside `KeyedMutex`, updates `skillProvisionedVersion` and `skillSyncedAt`, and returns the updated `GroupInfo`.
- **Automatic sync on mutations (FR-008)**: `create`, `update`, `linkMember`, `unlinkMember`, `updateMember`, `repairMember`, and `initSpecify` all synchronize the managed skill inside the group's mutex after state persistence.

### Rationale
- Cleanly resolves the tension between auto-upgrading pre-existing groups (US1 Scenario 3) and detecting manual deletion/drift without silently mutating on `GET` (US4 Scenario 2 + FR-014 read-only guarantee).
- Hash-comparing live expected `references/members.md` against disk also automatically surfaces `outdated` if an external target directory was moved/deleted outside Studio (changing live member health from `healthy` to `broken_target`), prompting a one-click sync.

### Alternatives Considered
- **Auto-writing on every `GET /v1/groups/:groupId`**: Violates HTTP GET idempotency/read-only expectations and makes it impossible to test or surface `missing`/`outdated` skill drift in the UI.
- **Manual-only migration for existing groups**: Violates US1 Scenario 3 and FR-009 (existing groups must receive the skill automatically).

---

## 5. Deletion Preview Separation (`ownedEntries` vs. `managedEntries`)

### Decision
Extend `GroupDeletionPreview` additively with `managedEntries: GroupOwnedEntry[]`, and inspect `.agents` and `.claude` with bounded, symlink-safe traversal during `getDeletionPreview(groupId)`:
- Paths belonging strictly to Studio's managed skill trees (`.agents/skills/project-group-workspace` and `.claude/skills/project-group-workspace`) are reported in `managedEntries`.
- If `.agents` or `.claude` contains **only** Studio-managed skill files and empty parent containers (`skills/`), it is **excluded** from `ownedEntries`.
- If `.agents` or `.claude` also contains any non-managed entry (such as a user-created custom skill `.agents/skills/team-rules` or Spec Kit CLI skills installed by `.specify` init), those non-managed entries are surfaced in `ownedEntries` so users are accurately warned.

### Rationale
- Prevents alarming users with `"Group-owned files will be permanently deleted"` on a freshly created group that has no user files or `.specify` workspace (US4 Scenario 3, FR-013).
- Remains 100% additive on the API contract (`ownedEntries` keeps the exact same type and meaning for existing consumers).

### Alternatives Considered
- **Hiding `.agents` and `.claude` completely from `ownedEntries`**: Dangerous—would hide user-created custom skills or custom `.claude/` instructions from deletion warnings (violating FR-013 and Constitution Principle IV).

---

## 6. Security, Atomicity, and Boundary Enforcement

### Decision
- **Symlink-escape defense**: Before writing or reading any managed skill path inside `<groupRoot>`, verify every path segment (`.agents`, `.agents/skills`, `.agents/skills/project-group-workspace`, `.agents/skills/project-group-workspace/references`, and the `.claude` counterpart) with `fs.lstat()`. If any segment is a symbolic link or a non-directory where a directory is expected, **fail closed** without following it (`unexpected_skill_entry` / `status: "error"`).
- **Atomic & owner-only writes**: Create managed directories with `0o700` and write every managed file to a sibling temp file (`0o600`), `chmod(0o600)`, then `rename()` into place.
- **Markdown sanitization**: Sanitize group name, description, alias, path, and health message when rendering `references/members.md` (escaping Markdown table pipes `|`, stripping control characters/CR/LF from single-line cells) so untrusted strings cannot break table structure or inject misleading instructions.
- **Zero secret exposure**: Only persisted group/member metadata is passed to the skill renderer—never `Config`, env vars, or API keys.

### Rationale
- Directly satisfies Constitution Principles II (defense-in-depth, symlink boundary confinement, untrusted input sanitization), IV (owner-only `0600`/`0700` permissions, atomic temp+rename writes), and VI (structured telemetry without sensitive payloads).

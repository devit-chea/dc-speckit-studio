# Agent Skill Package Contract: `project-group-workspace`

**Feature**: `023-group-workspace-skill`  
**Date**: 2026-12-11  
**Spec Standard**: [Agent Skills Specification](https://agentskills.io/specification)

## 1. Frontmatter Contract (`SKILL.md`)

Must pass `loadAgentSkills()` validation in `apps/speckit-mcp/src/skills.ts`:

```yaml
---
name: project-group-workspace
description: Navigate, search, read shell scripts, and run commands safely inside a Spec Kit Studio Project Group workspace where every linked member project is a symbolic link to an independent external repository. Use whenever working in a Project Group directory, browsing or searching files across linked member projects, inspecting shell scripts, or executing builds, tests, git, or scripts inside a member project.
license: MIT
compatibility: Spec Kit Studio host-mode Project Group workspaces (macOS/Linux); works with workspace skill discovery and speckit-mcp skill:// resources.
metadata:
  author: speckit-studio
  version: "1.0.0"
---
```

## 2. Mandatory Pedagogical Sections in `SKILL.md`

1. **Workspace Mental Model (Symlinked Virtual Monorepo)**
   - Explicitly states that the group root directory is a Studio-managed virtual workspace, NOT a single monolithic repository.
   - Explicitly states that every top-level linked member directory (`<alias>`) is a **symbolic link** pointing to an independent external project directory on disk, each with its own `.git` history, dependencies, lockfiles, build system, and optional `.specify/` directory.
   - Explains how to orient immediately: read `references/members.md` (in workspace sessions) or call `speckit_get_group` (in MCP sessions) and run `ls -la` at the group root to verify which entries are symlinks vs. group-owned files (such as group-level `.specify/`).

2. **Browsing & Searching Files Correctly Across Symlinks**
   - Explains **why naive searches fail**: standard recursive tools (`rg`, `fd`, `find`, and many built-in agent glob/grep tools) skip symbolic links by default, returning 0 matches or falsely empty directories when run from the group root.
   - Teaches concrete, reliable patterns:
     - Inspect member aliases and real target paths first (`references/members.md`, `ls -la`, `readlink <alias>`).
     - Target a specific member directly (`<alias>/...` with explicit path prefix or its canonical target path) when reading, globbing, or searching.
     - When searching across multiple members from the group root, iterate explicitly over healthy member paths or enable deliberate symlink-following only at the top-level member boundary—avoiding unbounded deep symlink traversal into dependency trees (`node_modules`, `.venv`, etc.).
   - Teaches specification separation: distinguish group-level `.specify/` + `specs/` (at group root) from per-member `<alias>/.specify/` + `<alias>/specs/`.
   - Teaches broken-link and boundary discipline: check member health (`broken_target`, `missing_link`, `inaccessible`), report broken links to the user instead of creating missing directories, and never traverse unregistered symlinks outside the group root and registered member directories.

3. **Opening Shell Scripts & Running Commands Correctly**
   - **Inspect before executing**: Always locate and read a shell script in full before running it—verify its interpreter/shebang, arguments, required environment variables, working-directory assumptions (`$PWD`, `dirname "$0"`, `BASH_SOURCE`, relative `../` paths), and side effects.
   - **Execute in the member's resolved canonical directory**: Always resolve the member symlink to its canonical target directory (e.g. `cd -P "<alias>"` or using the canonical `path` from `references/members.md`) before executing member-scoped commands (`git`, package managers, tests, linters, builds, or member shell scripts). Explains why running from the group root or an unresolved symlink path breaks repository root discovery, relative script lookups, and tooling that checks physical paths.
   - **Safe quoting & isolation**: Always double-quote resolved paths (handles spaces/special characters). When running commands across multiple members, isolate each command in its own resolved member directory (e.g., subshell or separate working directory) so working directory state never leaks into sibling members or the group root.
   - **Human confirmation for risky scripts**: If reading a shell script reveals destructive, irreversible, deployment, or ambiguous actions, summarize what the script does and ask the user for confirmation before executing it.

4. **Progressive Disclosure Links**
   - `references/members.md` (workspace-provisioned live inventory of this group's members).
   - `references/symlink-playbook.md` (concrete command examples, pitfalls, and troubleshooting checklist).

## 3. Live Member Context Contract (`references/members.md`)

Generated deterministically per group by `apps/speckit-rest/src/modules/groups/group-skill-content.ts`:

```markdown
# Project Group Members: <sanitized group.name>

> Auto-managed by Spec Kit Studio (`project-group-workspace` v1.0.0). Do not hand-edit; Studio refreshes this file when group membership changes.

- **Group ID**: `<group.id>`
- **Group Root**: `<group.path>`
- **Description**: <sanitized description, omitted if absent>
- **Group `.specify`**: `Initialized` | `Not initialized`

## Linked Member Projects (Symlinks)

| Alias (Symlink) | Canonical Target Path | Member `.specify` | Health | Notes |
| --- | --- | --- | --- | --- |
| `<alias>` | `<targetPath>` | `Yes` \| `No` | `healthy` \| `broken_target` \| ... | <sanitized healthMessage or `—`> |
```

- When `members.length === 0`, renders an explicit empty-state note (`No member projects are currently linked in this group. Link a local folder in Spec Kit Studio to mount it as a top-level symlink.`).
- Deterministic ordering: members sorted by `alias` (`localeCompare`) so identical group state always yields an identical SHA-256 hash.
- Zero timestamps inside `references/members.md` (timestamps live in `groups.json` as `skillSyncedAt`, NOT inside the Markdown body) so pure-read hash inspection (`inspectSkill()`) is 100% deterministic and never falsely reports `outdated`!

import type { GroupMemberInfo, PersistedGroup } from "./group-fs.js";

export const GROUP_SKILL_NAME = "project-group-workspace";
export const GROUP_SKILL_VERSION = "1.0.0";
export const GROUP_SKILL_CATALOG_URI = `skill://${GROUP_SKILL_NAME}/SKILL.md`;
export const GROUP_SKILL_CONTAINERS = [".agents", ".claude"] as const;
export const GROUP_SKILL_PATHS = [
  `.agents/skills/${GROUP_SKILL_NAME}`,
  `.claude/skills/${GROUP_SKILL_NAME}`,
] as const;

export const GROUP_WORKSPACE_SKILL_MD = `---
name: project-group-workspace
description: Navigate, search, read shell scripts, and run commands safely inside a Spec Kit Studio Project Group workspace where every linked member project is a symbolic link to an independent external repository. Use whenever working in a Project Group directory, browsing or searching files across linked member projects, inspecting shell scripts, or executing builds, tests, git, or scripts inside a member project.
license: MIT
compatibility: Spec Kit Studio host-mode Project Group workspaces (macOS/Linux); works with workspace skill discovery and speckit-mcp skill:// resources.
metadata:
  author: speckit-studio
  version: "1.0.0"
---

# Project Group Workspace Guide

You are working inside a **Spec Kit Studio Project Group** — a Studio-managed virtual workspace, **not** a single monolithic repository.

## 1. Workspace Mental Model (Symlinked Virtual Monorepo)

- The group root directory is managed by Spec Kit Studio.
- **Every top-level linked member directory (\`<alias>\`) is a symbolic link** pointing to an independent external project directory on disk.
- Each linked member project owns its own \`.git\` history, dependencies, lockfiles, build system, scripts, and optional \`.specify/\` directory.
- The group root itself may contain shared notes, an optional group-level \`.specify/\` + \`specs/\` workspace, and Studio-managed skill files under \`.agents/skills/project-group-workspace/\` and \`.claude/skills/project-group-workspace/\`.
- **Orient first** before exploring or running commands:
  1. Read \`references/members.md\` inside this skill directory (in workspace sessions) or call \`speckit_get_group\` (in MCP sessions) to inspect every member's alias, canonical target path, \`.specify\` status, and link health.
  2. Run \`ls -la\` at the group root to verify which top-level entries are symbolic links versus group-owned directories or files.

## 2. Browsing & Searching Files Correctly Across Symlinks

Standard recursive discovery and text-search tools (\`rg\`, \`fd\`, \`find\`, and many built-in agent glob/grep tools) **skip symbolic links by default**. Running a naive search from the group root often returns 0 matches or falsely reports that linked member projects are empty.

Follow these rules whenever listing, reading, globbing, or searching files:

1. **Inspect member links first**: Check \`references/members.md\` (or \`ls -la\` and \`readlink "<alias>"\`) to list every registered member alias, its canonical target path, and its link health.
2. **Target each healthy member explicitly**: Pass the explicit member directory (\`<alias>/...\` or the member's canonical target path from \`references/members.md\`) as the search root when globbing, listing, or grepping—instead of running an unguided recursive search at \`.\`.
3. **Follow ONLY top-level member symlinks**: When traversing multiple members from the group root, pass healthy member aliases explicitly with command-line-only symlink dereferencing (e.g. \`find -H "<alias1>" "<alias2>" ...\`) or search each member's canonical path directly. Avoid unbounded deep symlink following (\`find -L\`, \`rg --follow\` across \`node_modules\`, \`.venv\`, or arbitrary nested symlinks) to prevent symlink loops and huge dependency scans.
4. **Separate group vs. member specifications**:
   - Group-level Spec Kit workspace lives directly at \`./.specify/\` and \`./specs/\` in the group root.
   - Member-level Spec Kit workspaces live inside each member at \`<alias>/.specify/\` and \`<alias>/specs/\`.
   - Never mix, overwrite, or confuse group-level specifications with a member project's specifications.
5. **Handle unhealthy member links gracefully**: Check each member's health status (\`broken_target\`, \`missing_link\`, \`inaccessible\`, \`drifted_link\`, \`unexpected_entry\`). If a member is unhealthy, report the broken or inaccessible link clearly to the user, continue working across healthy members, and **never** fabricate or \`mkdir\` missing member directories.
6. **Respect workspace boundaries**: Stay strictly within the group root and explicitly registered healthy member directories. Never traverse unregistered symlinks pointing outside the group root or outside registered member repositories.

## 3. Opening Shell Scripts & Running Commands Correctly

Because each linked member is an independent repository reached via a top-level symlink, running commands from the group root—or from an unresolved symlinked path—frequently breaks relative file lookups, script self-location (\`dirname "$0"\`, \`BASH_SOURCE\`), package resolution, and \`git\` root detection.

Follow these mandatory rules whenever working with shell scripts or running commands:

1. **Inspect before executing**: Always locate and read a shell script in full before running it. Verify its shebang/interpreter (\`#!/usr/bin/env bash\`, \`#!/bin/sh\`), required arguments, environment variables, working-directory assumptions (\`$PWD\`, \`dirname "$0"\`, \`BASH_SOURCE\`, relative \`../\` paths), and potential side effects.
2. **Execute in the member's resolved canonical directory**: Always enter the target member's resolved physical directory—using \`cd -P "<alias>"\` or the canonical target path from \`references/members.md\`—before running member-scoped commands (\`git\`, \`pnpm\`/\`npm\`, \`pytest\`, \`go test\`, \`cargo\`, linters, builds, or member shell scripts). Never run member commands from the group root or an unresolved symlink path.
3. **Quote paths safely**: Always double-quote member aliases, resolved canonical paths, and script paths (e.g. \`cd -P -- "<alias>"\` or \`cd -- "<canonical-path>"\`) so target directories containing spaces or special characters work cleanly.
4. **Isolate multi-member command runs**: When a task runs commands across multiple linked member projects (such as building a shared library member and then testing an application member), execute each member's command in its own isolated subshell (e.g. \`( cd -P -- "<alias>" && ... )\`) or separate working directory so working-directory state never leaks into the group root or sibling repositories.
5. **Request human confirmation for risky scripts**: If inspecting a shell script reveals destructive, irreversible, deployment, database-mutating, or ambiguous operations, summarize what the script does and ask the user for confirmation before executing it.

## 4. Progressive Disclosure References

- \`references/members.md\` — Live, Studio-managed inventory of this group's linked members, canonical target paths, \`.specify\` status, and link health (provisioned inside each Project Group workspace).
- \`references/symlink-playbook.md\` — Detailed playbook and safe command examples for browsing, searching, shell script inspection, and resolved-directory command execution.
`;

export const GROUP_WORKSPACE_PLAYBOOK_MD = `# Project Group Symlink Playbook

Reference cookbook for working reliably inside a Spec Kit Studio Project Group where top-level member directories are symbolic links to external repositories.

## 1. Orienting in the Group Root

Always verify which entries are linked member symlinks before running searches or commands:

\`\`\`bash
ls -la
\`\`\`

Inspect a specific member symlink target:

\`\`\`bash
readlink "<alias>"
\`\`\`

Read the live member table in \`references/members.md\` (workspace sessions) or call \`speckit_get_group\` (MCP sessions) to confirm each member's canonical path and health status.

## 2. Reliable File Browsing & Searching Across Symlinks

### Why Naive Searches Fail

Running \`find .\`, \`rg "pattern"\`, or \`fd\` directly at the group root skips top-level member symlinks by default and returns empty results even when member projects contain thousands of matching files.

### Safe, Bounded Per-Member Browsing

Follow **only** the top-level member symlinks listed as \`healthy\` in \`references/members.md\` (never deep \`-L\` traversal into \`node_modules\` or nested external symlinks):

\`\`\`bash
# List files in a single linked member (note trailing slash or -H)
find -H "api" -maxdepth 4 -not -path "*/node_modules/*" -not -path "*/.git/*"

# List files across multiple healthy linked members without following nested symlinks
find -H "api" "web" -type f -not -path "*/node_modules/*" -not -path "*/.git/*"
\`\`\`

### Safe Cross-Member Code Search

Pass each healthy member's path explicitly (or its canonical target path from \`references/members.md\`) so \`rg\` or \`grep\` searches inside each repository without traversing dependency symlinks:

\`\`\`bash
# Preferred: target healthy member directories explicitly (double-quote paths with spaces)
rg "createOrder" "api/" "web/" "/absolute/path/to/payments sdk"

# Portable fallback with grep
grep -rn --exclude-dir=node_modules --exclude-dir=.git "createOrder" "api/" "web/"
\`\`\`

### Separating Group vs. Member \`.specify/\`

- Group-level specifications: \`./.specify/\` and \`./specs/\`
- Member-level specifications: \`<alias>/.specify/\` and \`<alias>/specs/\`

Always state explicitly whether you are reading or editing group-level specs or a specific member's specs.

### Handling Broken Links & Boundaries

- If a member's health in \`references/members.md\` is \`broken_target\`, \`missing_link\`, \`inaccessible\`, \`drifted_link\`, or \`unexpected_entry\`, skip searching that alias, report its status clearly to the user, and do **not** create a replacement folder.
- Never follow nested symlinks inside a member repo that escape outside that member's canonical root.

## 3. Inspecting Shell Scripts & Executing Commands Safely

### Step 1 — Read the Script Before Running It

Always open and read the full script before invoking it:

\`\`\`bash
# Read the script through the member alias or canonical path
cat "payments/scripts/verify.sh"
\`\`\`

Check:
- **Shebang / interpreter**: \`#!/bin/sh\`, \`#!/usr/bin/env bash\`, etc.
- **Working-directory assumptions**: Does it read \`./\` files, \`$PWD\`, \`dirname "$0"\`, or \`BASH_SOURCE\`?
- **Arguments & environment variables**: Are required flags or env vars documented?
- **Side effects**: Does it delete files, push to git, deploy, or mutate external state? If destructive or ambiguous, explain what the script does and ask the user for confirmation before running it.

### Step 2 — Run Commands Inside the Member's Resolved Canonical Directory

Use \`cd -P -- "<alias>"\` (physical directory resolution) or the canonical target path from \`references/members.md\` so \`pwd -P\`, \`git rev-parse --show-toplevel\`, package managers, and relative script paths resolve accurately—even when the target path contains spaces:

\`\`\`bash
# Resolve and enter a single member's canonical physical directory (handles paths with spaces)
( cd -P -- "payments" && sh "./scripts/verify.sh" )

# Or use the canonical target path directly (always double-quoted)
( cd -- "/Users/dev/repos/payments sdk" && git status -sb )
\`\`\`

### Step 3 — Isolate Multi-Member Command Sequences

Run each member's command in its own subshell so directory changes, environment variables, and artifacts never pollute the group root or unrelated sibling projects:

\`\`\`bash
# Build a shared library member, then test an app member in separate isolated subshells
( cd -P -- "shared-lib" && pnpm build ) && \\
( cd -P -- "web" && pnpm test )
\`\`\`
`;

export function sanitizeMarkdownCell(raw: string): string {
  return raw
    .replace(/[\0\r\n\t]+/g, " ")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .trim();
}

export function sanitizeMarkdownInline(raw: string): string {
  return raw
    .replace(/[\0\r\n\t]+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

export interface GroupMembersRenderInput {
  group: Pick<PersistedGroup, "id" | "name" | "description">;
  groupPath: string;
  initialized: boolean;
  members: ReadonlyArray<Pick<GroupMemberInfo, "alias" | "path" | "hasSpecify" | "health" | "healthMessage">>;
}

/**
 * Deterministically renders `references/members.md` for a Project Group.
 * Contains zero timestamps so pure-read SHA-256 inspection never reports false drift.
 */
export function renderGroupMembersMarkdown(input: GroupMembersRenderInput): string {
  const { group, groupPath, initialized, members } = input;
  const lines: string[] = [
    `# Project Group Members: ${sanitizeMarkdownInline(group.name)}`,
    "",
    `> Auto-managed by Spec Kit Studio (\`${GROUP_SKILL_NAME}\` v${GROUP_SKILL_VERSION}). Do not hand-edit; Studio refreshes this file when group membership changes.`,
    "",
    `- **Group ID**: \`${sanitizeMarkdownCell(group.id)}\``,
    `- **Group Root**: \`${sanitizeMarkdownCell(groupPath)}\``,
  ];

  if (group.description) {
    lines.push(`- **Description**: ${sanitizeMarkdownInline(group.description)}`);
  }

  lines.push(`- **Group \`.specify\`**: ${initialized ? "`Initialized`" : "`Not initialized`"}`);
  lines.push("", "## Linked Member Projects (Symlinks)", "");

  if (members.length === 0) {
    lines.push(
      "No member projects are currently linked in this group. Link a local folder in Spec Kit Studio to mount it as a top-level symlink.",
    );
  } else {
    lines.push("| Alias (Symlink) | Canonical Target Path | Member `.specify` | Health | Notes |");
    lines.push("| --- | --- | --- | --- | --- |");

    const sorted = [...members].sort((a, b) => a.alias.localeCompare(b.alias));
    for (const m of sorted) {
      const alias = sanitizeMarkdownCell(m.alias);
      const target = sanitizeMarkdownCell(m.path);
      const hasSpecify = m.hasSpecify ? "`Yes`" : "`No`";
      const health = `\`${sanitizeMarkdownCell(m.health)}\``;
      const notes = m.healthMessage ? sanitizeMarkdownCell(m.healthMessage) : "—";
      lines.push(`| \`${alias}\` | \`${target}\` | ${hasSpecify} | ${health} | ${notes} |`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

# Project Group Symlink Playbook

Reference cookbook for working reliably inside a Spec Kit Studio Project Group where top-level member directories are symbolic links to external repositories.

## 1. Orienting in the Group Root

Always verify which entries are linked member symlinks before running searches or commands:

```bash
ls -la
```

Inspect a specific member symlink target:

```bash
readlink "<alias>"
```

Read the live member table in `references/members.md` (workspace sessions) or call `speckit_get_group` (MCP sessions) to confirm each member's canonical path and health status.

## 2. Reliable File Browsing & Searching Across Symlinks

### Why Naive Searches Fail

Running `find .`, `rg "pattern"`, or `fd` directly at the group root skips top-level member symlinks by default and returns empty results even when member projects contain thousands of matching files.

### Safe, Bounded Per-Member Browsing

Follow **only** the top-level member symlinks listed as `healthy` in `references/members.md` (never deep `-L` traversal into `node_modules` or nested external symlinks):

```bash
# List files in a single linked member (note trailing slash or -H)
find -H "api" -maxdepth 4 -not -path "*/node_modules/*" -not -path "*/.git/*"

# List files across multiple healthy linked members without following nested symlinks
find -H "api" "web" -type f -not -path "*/node_modules/*" -not -path "*/.git/*"
```

### Safe Cross-Member Code Search

Pass each healthy member's path explicitly (or its canonical target path from `references/members.md`) so `rg` or `grep` searches inside each repository without traversing dependency symlinks:

```bash
# Preferred: target healthy member directories explicitly (double-quote paths with spaces)
rg "createOrder" "api/" "web/" "/absolute/path/to/payments sdk"

# Portable fallback with grep
grep -rn --exclude-dir=node_modules --exclude-dir=.git "createOrder" "api/" "web/"
```

### Separating Group vs. Member `.specify/`

- Group-level specifications: `./.specify/` and `./specs/`
- Member-level specifications: `<alias>/.specify/` and `<alias>/specs/`

Always state explicitly whether you are reading or editing group-level specs or a specific member's specs.

### Handling Broken Links & Boundaries

- If a member's health in `references/members.md` is `broken_target`, `missing_link`, `inaccessible`, `drifted_link`, or `unexpected_entry`, skip searching that alias, report its status clearly to the user, and do **not** create a replacement folder.
- Never follow nested symlinks inside a member repo that escape outside that member's canonical root.

## 3. Inspecting Shell Scripts & Executing Commands Safely

### Step 1 — Read the Script Before Running It

Always open and read the full script before invoking it:

```bash
# Read the script through the member alias or canonical path
cat "payments/scripts/verify.sh"
```

Check:
- **Shebang / interpreter**: `#!/bin/sh`, `#!/usr/bin/env bash`, etc.
- **Working-directory assumptions**: Does it read `./` files, `$PWD`, `dirname "$0"`, or `BASH_SOURCE`?
- **Arguments & environment variables**: Are required flags or env vars documented?
- **Side effects**: Does it delete files, push to git, deploy, or mutate external state? If destructive or ambiguous, explain what the script does and ask the user for confirmation before running it.

### Step 2 — Run Commands Inside the Member's Resolved Canonical Directory

Use `cd -P -- "<alias>"` (physical directory resolution) or the canonical target path from `references/members.md` so `pwd -P`, `git rev-parse --show-toplevel`, package managers, and relative script paths resolve accurately—even when the target path contains spaces:

```bash
# Resolve and enter a single member's canonical physical directory (handles paths with spaces)
( cd -P -- "payments" && sh "./scripts/verify.sh" )

# Or use the canonical target path directly (always double-quoted)
( cd -- "/Users/dev/repos/payments sdk" && git status -sb )
```

### Step 3 — Isolate Multi-Member Command Sequences

Run each member's command in its own subshell so directory changes, environment variables, and artifacts never pollute the group root or unrelated sibling projects:

```bash
# Build a shared library member, then test an app member in separate isolated subshells
( cd -P -- "shared-lib" && pnpm build ) && \
( cd -P -- "web" && pnpm test )
```

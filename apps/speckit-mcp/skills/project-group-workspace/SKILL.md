---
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
- **Every top-level linked member directory (`<alias>`) is a symbolic link** pointing to an independent external project directory on disk.
- Each linked member project owns its own `.git` history, dependencies, lockfiles, build system, scripts, and optional `.specify/` directory.
- The group root itself may contain shared notes, an optional group-level `.specify/` + `specs/` workspace, and Studio-managed skill files under `.agents/skills/project-group-workspace/` and `.claude/skills/project-group-workspace/`.
- **Orient first** before exploring or running commands:
  1. Read `references/members.md` inside this skill directory (in workspace sessions) or call `speckit_get_group` (in MCP sessions) to inspect every member's alias, canonical target path, `.specify` status, and link health.
  2. Run `ls -la` at the group root to verify which top-level entries are symbolic links versus group-owned directories or files.

## 2. Browsing & Searching Files Correctly Across Symlinks

Standard recursive discovery and text-search tools (`rg`, `fd`, `find`, and many built-in agent glob/grep tools) **skip symbolic links by default**. Running a naive search from the group root often returns 0 matches or falsely reports that linked member projects are empty.

Follow these rules whenever listing, reading, globbing, or searching files:

1. **Inspect member links first**: Check `references/members.md` (or `ls -la` and `readlink "<alias>"`) to list every registered member alias, its canonical target path, and its link health.
2. **Target each healthy member explicitly**: Pass the explicit member directory (`<alias>/...` or the member's canonical target path from `references/members.md`) as the search root when globbing, listing, or grepping—instead of running an unguided recursive search at `.`.
3. **Follow ONLY top-level member symlinks**: When traversing multiple members from the group root, pass healthy member aliases explicitly with command-line-only symlink dereferencing (e.g. `find -H "<alias1>" "<alias2>" ...`) or search each member's canonical path directly. Avoid unbounded deep symlink following (`find -L`, `rg --follow` across `node_modules`, `.venv`, or arbitrary nested symlinks) to prevent symlink loops and huge dependency scans.
4. **Separate group vs. member specifications**:
   - Group-level Spec Kit workspace lives directly at `./.specify/` and `./specs/` in the group root.
   - Member-level Spec Kit workspaces live inside each member at `<alias>/.specify/` and `<alias>/specs/`.
   - Never mix, overwrite, or confuse group-level specifications with a member project's specifications.
5. **Handle unhealthy member links gracefully**: Check each member's health status (`broken_target`, `missing_link`, `inaccessible`, `drifted_link`, `unexpected_entry`). If a member is unhealthy, report the broken or inaccessible link clearly to the user, continue working across healthy members, and **never** fabricate or `mkdir` missing member directories.
6. **Respect workspace boundaries**: Stay strictly within the group root and explicitly registered healthy member directories. Never traverse unregistered symlinks pointing outside the group root or outside registered member repositories.

## 3. Opening Shell Scripts & Running Commands Correctly

Because each linked member is an independent repository reached via a top-level symlink, running commands from the group root—or from an unresolved symlinked path—frequently breaks relative file lookups, script self-location (`dirname "$0"`, `BASH_SOURCE`), package resolution, and `git` root detection.

Follow these mandatory rules whenever working with shell scripts or running commands:

1. **Inspect before executing**: Always locate and read a shell script in full before running it. Verify its shebang/interpreter (`#!/usr/bin/env bash`, `#!/bin/sh`), required arguments, environment variables, working-directory assumptions (`$PWD`, `dirname "$0"`, `BASH_SOURCE`, relative `../` paths), and potential side effects.
2. **Execute in the member's resolved canonical directory**: Always enter the target member's resolved physical directory—using `cd -P "<alias>"` or the canonical target path from `references/members.md`—before running member-scoped commands (`git`, `pnpm`/`npm`, `pytest`, `go test`, `cargo`, linters, builds, or member shell scripts). Never run member commands from the group root or an unresolved symlink path.
3. **Quote paths safely**: Always double-quote member aliases, resolved canonical paths, and script paths (e.g. `cd -P -- "<alias>"` or `cd -- "<canonical-path>"`) so target directories containing spaces or special characters work cleanly.
4. **Isolate multi-member command runs**: When a task runs commands across multiple linked member projects (such as building a shared library member and then testing an application member), execute each member's command in its own isolated subshell (e.g. `( cd -P -- "<alias>" && ... )`) or separate working directory so working-directory state never leaks into the group root or sibling repositories.
5. **Request human confirmation for risky scripts**: If inspecting a shell script reveals destructive, irreversible, deployment, database-mutating, or ambiguous operations, summarize what the script does and ask the user for confirmation before executing it.

## 4. Progressive Disclosure References

- `references/members.md` — Live, Studio-managed inventory of this group's linked members, canonical target paths, `.specify` status, and link health (provisioned inside each Project Group workspace).
- `references/symlink-playbook.md` — Detailed playbook and safe command examples for browsing, searching, shell script inspection, and resolved-directory command execution.

---
name: "worktree-start"
description: "Start a task in an isolated git worktree with Worktrunk (wt). Use when beginning a feature, fix, or parallel agent task that should not touch the current checkout."
argument-hint: "<branch> [task description]"
---

# Start work in a Worktrunk worktree

One task = one branch = one worktree. Worktrees are addressed by branch name.

## Steps

1. Pick a branch name `<type>/<short-description>` (e.g. `feat/spec-export`).
2. Create the worktree from the default branch:

   ```bash
   wt switch --create <branch> --no-cd
   ```

   - `--no-cd`: an agent's shell can't follow wt's directory change; work by path instead.
   - Project `pre-start` hooks (`.config/wt.toml`) run `pnpm install --frozen-lockfile`
     and build `@speckit-studio/client` + `speckit-mcp`. Expect ~1 min.
3. Resolve the path and do all edits/commands there:

   ```bash
   wt list --format=json | jq -r '.items[] | select(.branch=="<branch>") | .worktree.path'
   ```

## Rules

- If wt says a hook **needs approval**, stop and ask the user to run
  `wt config approvals add`. Never pass `--yes` — trusting hooks is the user's call.
- Don't reuse an existing worktree for an unrelated task; create a new branch.
- Check what exists first with `wt list`.

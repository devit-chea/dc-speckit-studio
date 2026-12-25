---
name: "worktree-finish"
description: "Finish a Worktrunk (wt) worktree task: verify, commit, then open a PR or merge locally, and clean up. Use when work in a worktree is done."
argument-hint: "<branch> [pr|merge]"
---

# Finish a Worktrunk worktree task

Run from inside the task's worktree (or pass `--branch <branch>` / `-C <path>`).

## 1. Verify

```bash
pnpm typecheck && pnpm test
```

Fix failures before continuing. Never weaken a test to make it pass.

## 2. Ship — ask the user which flow if they didn't say

**PR flow (default):**

```bash
wt step commit          # stages all changes, commits with an LLM-generated message
git push -u origin <branch>
gh pr create --fill
```

Remove the worktree only after the PR merges: `wt remove <branch>`.

**Local merge flow** (only when the user asks to merge into main):

```bash
wt merge
```

Commits, squashes, rebases onto `main`, runs `pre-merge` hooks (typecheck + test),
fast-forwards `main`, then removes the worktree and branch.

## Rules

- Pushing, opening PRs, and merging are outward-facing — confirm with the user first.
- If a hook **needs approval**, stop and ask the user to run `wt config approvals add`.
  Never pass `--yes`.
- `wt remove` refuses dirty worktrees or unmerged branches; report it rather than
  forcing with `-f` / `-D`.

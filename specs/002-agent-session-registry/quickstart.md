# Quickstart: validate the Agent Session Registry

How to prove the feature works end to end. Endpoint and field details are in [contracts/gateway-sessions-api.md](contracts/gateway-sessions-api.md), and the table is in [data-model.md](data-model.md).

## Prerequisites

- Node ≥ 22 (the gateway was last run on 24.20.0, and the shell has 26.13.1).
- At least one agent that can reopen conversations on `PATH`. Claude Code (`claude-agent-acp` ≥ 0.113.0), `agy` ≥ 1.5.18 and `opencode` ≥ 1.19.6 all declare `loadSession` (research R1).
- speckit-rest running (port 8765) and the web app (`pnpm dev:web`, port 5173).
- A scratch state directory, so your real one isn't touched: `export SPECKIT_ACP_STATE_DIR=$(mktemp -d)`.

## 0. Native driver builds (do this first)

```sh
pnpm install            # better-sqlite3 must be in allowBuilds
node -e "new (require('better-sqlite3'))(':memory:').prepare('select 1 as ok').get()"
```

Expected: it prints nothing and exits 0. If it fails with an ABI or `node-gyp` error, see research R3 (risk) before going on.

## 1. Automated checks

```sh
pnpm --filter speckit-acp typecheck && pnpm --filter speckit-acp test
pnpm --filter @speckit-rest/web typecheck && pnpm --filter @speckit-rest/web test
```

Expected: all pass. The gateway suite covers create, reopen with replay, reopen with resume, `cannot_reopen`, restart recovery, archive and delete with and without agent delete, and "database is newer". These run against in-memory SQLite and the in-process fake agent.

## 2. Continue a conversation after a restart (spec User Story 1)

1. Start the gateway: `pnpm dev:acp`.
2. In the web app, open a project, start a Claude Code session, and send "Remember the word PERSIMMON."
3. Stop the gateway (Ctrl-C) and start it again.
4. Check that no agent process started: `pgrep -fl claude-agent-acp` prints nothing.
5. Reload the web app. The session is still listed under the same project, with the same title.
6. Open it. The earlier exchange appears in one pass (the spinner, then the whole conversation).
7. Send "What word did I ask you to remember?". Expected: the agent answers PERSIMMON.

## 3. Project isolation (spec User Story 2)

Create sessions in two projects, restart the gateway, and check that each project's sidebar lists only its own sessions. While reopening, check that the agent's working folder is the session's project (`lsof -p <agent pid> | grep cwd`).

## 4. Manage across restarts (spec User Story 3)

Rename session A, archive session B, and delete session C. With Claude Code, the delete reply has `agentHistoryDeleted: true`. With agy or opencode it's `false`, and the UI says the agent kept its history. Restart the gateway. Expected: A keeps its new name, B is still only under "Archived", and C is gone.

## 5. Failure paths

- **Agent not installed**: rename the agent's binary temporarily and open a session. Expected: "agent isn't available" (503), and the session is still listed.
- **Read-only token**: open a session that isn't live. Expected: "Reopening needs write access", and no agent starts.
- **Newer database**: run `sqlite3 "$SPECKIT_ACP_STATE_DIR/sessions.db" "insert into __drizzle_migrations (hash, created_at) values ('future', 9999999999999)"`, then start the gateway. Expected: it refuses to start with a message about a newer speckit-acp. Delete that row afterwards.

## 6. Storage holds no message content (spec FR-003, SC-005)

```sh
sqlite3 "$SPECKIT_ACP_STATE_DIR/sessions.db" ".schema agent_sessions"
ls -l "$SPECKIT_ACP_STATE_DIR"     # sessions.db is -rw-------
```

Expected: there are no message or event columns, and the file is owner-only.

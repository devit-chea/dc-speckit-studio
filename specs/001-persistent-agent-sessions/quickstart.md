# Quickstart: Validating Persistent Agent Sessions

End-to-end checks that prove the feature meets the [spec](./spec.md). API details are in [contracts/gateway-sessions-api.md](./contracts/gateway-sessions-api.md), and fields are in [data-model.md](./data-model.md).

## Prerequisites

- Node ≥ 20 and pnpm, with dependencies installed (`pnpm install`)
- At least one ACP agent harness on `PATH` (for example `opencode`), or the gateway test fixture for the automated checks
- A registered Spec Kit project in `speckit-rest`

## Automated checks (run first)

```bash
pnpm --filter speckit-acp typecheck && pnpm --filter speckit-acp test
pnpm --filter @speckit-rest/web typecheck && pnpm --filter @speckit-rest/web test
```

Expected: everything passes. The new gateway tests should cover:
- an event log replayed in full after a store reload, with no gaps or duplicate `seq` (FR-001, FR-003)
- a session left running when the gateway stopped comes back `closed` with `endReason: gateway_restart` (FR-005)
- a token without access to the project gets 404 on list, get, events, rename, close, and delete (FR-017)
- `POST /close` keeps history, and `DELETE` removes it (FR-010, FR-014)

The web tests should cover `sessionActivity` precedence and the pointer fallback.

## Manual run

Use a throwaway state directory so the checks start clean:

```bash
export SPECKIT_ACP_STATE_DIR="$(mktemp -d)"
pnpm dev:rest      # terminal 1
pnpm dev:acp       # terminal 2: confirm it prints "state: $SPECKIT_ACP_STATE_DIR"
pnpm dev:web       # terminal 3: open the printed URL, then a project's Agent page
```

| # | Scenario | Steps | Expected |
|---|----------|-------|----------|
| 1 | Refresh keeps the chat (US1, SC-001/002) | Send a prompt and refresh while the reply streams | The same chat reopens in ≤ 2 s, earlier messages are intact, and the reply keeps growing without repeated text |
| 2 | New tab (US1.3) | Open the same project's Agent page in a new tab | The same session is selected and shows the same transcript |
| 3 | Permission survives refresh (US1.4) | Trigger a tool needing permission, then refresh before answering | The request is still shown, answering it works, and the agent continues |
| 4 | Concurrent sessions (US2, SC-003) | Start chat A with a long task, click **New chat**, start chat B, switch back and forth | Both progress, switching takes < 1 s, and each shows only its own transcript |
| 5 | Attention indicator (US2.3) | While viewing B, let A hit a permission request | A shows "needs you" in the list within about 5 s |
| 6 | Limit (US2.4) | Set `SPECKIT_ACP_MAX_SESSIONS=2`, restart the gateway, and start a third session | A clear message names the limit. Ending a session frees a slot |
| 7 | Gateway restart (FR-005, SC-005) | Stop and restart `dev:acp`, then refresh the web app | Every earlier session is listed. Formerly running ones show **ended**, and their transcripts open read-only |
| 8 | History (US3, SC-004) | Open the session list | Sessions are newest first, each with title, agent, start and last-activity times, and status. Unused empty sessions are absent |
| 9 | Rename and delete (FR-013, FR-014) | Rename a session, refresh, then delete it and confirm | The new name persists. After delete it's gone from the list and its directory under `$SPECKIT_ACP_STATE_DIR/sessions/` no longer exists |
| 10 | Read-only ended session (FR-012) | Open an ended session | A read-only banner shows, the composer is disabled, and **New chat** works |

## Disk check

```bash
ls -la "$SPECKIT_ACP_STATE_DIR/sessions"       # directories are drwx------
ls -la "$SPECKIT_ACP_STATE_DIR/sessions/"*/    # meta.json and events.jsonl are -rw-------
```

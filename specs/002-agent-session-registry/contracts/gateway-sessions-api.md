# Contract changes: speckit-acp session API (feature 002)

This document lists only what changes from `specs/001-persistent-agent-sessions/contracts/gateway-sessions-api.md`. Everything not listed stays the same. The only consumer is `apps/speckit-web`, and both ship together.

## `SessionSummary` (additive)

```jsonc
{
  // ...all feature 001 fields...
  "runId": "uuid | null",          /* NEW: the current live run; null when not live. Changes on every reopen. */
  "reopen": "replay | resume | none" /* NEW: what opening this session will do when it isn't live */
}
```

- `endReason` gains the value `"reopen_failed"`.
- `status: closed` no longer means read-only forever: a session with `reopen ≠ "none"` can be reopened.

## `POST /v1/acp/sessions/:id/reopen` (**NEW**)

Starts the session's agent in its project folder, with its original Spec Kit tools setting, and reopens the agent's own conversation (`session/load` when `reopen = replay`, `session/resume` when `reopen = resume`). Needs a write token. Counts toward the running-sessions limit.

- **Idempotent**: if the session is already live, it returns **200** with the current run and starts nothing. Two tabs reopening at once share one run.
- On **200**, `session.isLive` is `true` and `session.runId` is new. The client then streams `GET .../events?after=0`. For `replay`, the replayed history arrives before the `replayed` marker.

| Status | `error.code` | When |
|---|---|---|
| 200 | | Live, either reopened now or already live |
| 403 | `forbidden` | Read-only token |
| 404 | `session_not_found` / `project_not_found` | Unknown session, or its project isn't visible to the caller |
| 409 | `cannot_reopen` | `reopen = "none"` |
| 409 | `project_folder_missing` | The project's folder no longer exists |
| 429 | `too_many_sessions` | The running-sessions limit has been reached |
| 503 | `agent_unavailable` | The agent's command isn't installed or available |
| 502 | `agent_reopen_failed` | The agent rejected load/resume (for example, its conversation was deleted). The row gets `endReason: reopen_failed` and stays listed. |

## `GET /v1/acp/sessions/:id/events` (CHANGED)

- **Live session**: unchanged (replay of the in-memory run, the `replayed` marker, then live events). The marker's data gains the run: `{ "seq": n, "runId": "uuid" }`.
- **Session that isn't live**: there is no stored transcript any more. The response is the marker `{ "seq": 0, "runId": null }`, and then the response ends. Clients call `/reopen` first.

## New gateway events

```jsonc
{ "type": "reopened", "mode": "replay | resume", "seq": 1, "at": "…" }
```

This is sent once, at the start of a run created by `/reopen`. With `mode: "resume"`, clients show "Earlier messages can't be shown for this agent".

```jsonc
{ "type": "notice", "message": "Earlier output from this run is no longer in memory…", "seq": n, "at": "…" }
```

This is sent to a viewer resuming from before the oldest event still kept in memory (more than 50,000 events in one run).

## `DELETE /v1/acp/sessions/:id` (CHANGED response)

**200** `{ "ok": true, "agentHistoryDeleted": boolean }`

- `true`: the agent declared `sessionCapabilities.delete` and confirmed it deleted its own conversation.
- `false`: the agent can't delete, or the call failed or timed out after 15 seconds. The Studio record is removed regardless. Clients tell the user the agent's own history was kept.

## Removed behavior

- Stored transcripts and their replay from disk, introduced by feature 001, are gone.
- `<stateDir>/sessions/<id>/{meta.json,events.jsonl}` are no longer read, written, or reported (spec FR-016).

## Gateway configuration (CHANGED)

| Setting | Before | Now |
|---|---|---|
| Session storage | `<stateDir>/sessions/<id>/…` files | `<stateDir>/sessions.db` (SQLite, mode 0600) |
| No state directory configured | In-memory stores | In-memory SQLite (`:memory:`), same code path |
| `engines.node` | `>=20` | `>=22` (required by better-sqlite3) |

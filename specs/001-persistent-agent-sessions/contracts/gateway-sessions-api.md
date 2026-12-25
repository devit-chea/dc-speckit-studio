# Contract: speckit-acp Session API (delta)

> **Superseded in part by feature 002.** Stored transcripts, their replay from disk, and the
> `<stateDir>/sessions/<id>/` files described here were replaced by an agent session registry:
> the gateway keeps only the link to each agent's own conversation and reopens it through the
> agent. See [specs/002-agent-session-registry/contracts/gateway-sessions-api.md](../../002-agent-session-registry/contracts/gateway-sessions-api.md).

Base path `/v1/acp`. Authentication is unchanged: a `speckit-rest` bearer token, loopback `Host`, and an allowed `Origin`. Errors keep the shape `{ "error": { "code", "message" } }`.

Legend: **NEW** = new route or field. **CHANGED** = behaviour differs from today. Routes not listed here are unchanged, except for the access and ended-session rules below.

## Common rules (CHANGED)

- `:id` must be a UUID, otherwise **400 `invalid_input`**.
- Every `:id` route checks that the session's project is visible to the caller's token. If it isn't, the response is **404 `session_not_found`**, the same as for an unknown id.
- Driving routes (`/prompt`, `/cancel`, `/permissions/:requestId`, `/mode`, `/config`, `/close`) on a session that is no longer live (`status` `closed` or `failed`) return **409 `session_ended`**.

## `SessionSummary` (CHANGED: additive fields)

```jsonc
{
  "id": "uuid",
  "agentId": "claude-code",
  "agentLabel": "Claude Code",
  "projectId": "my-project",
  "cwd": "/path/to/project",
  "title": "Draft the spec for persistent sessions" /* NEW, null until first prompt */,
  "status": "starting | ready | closed | failed",
  "endReason": "user | agent_exit | gateway_restart | null" /* NEW */,
  "isLive": true /* NEW */,
  "isBusy": false,
  "pendingPermissions": 0 /* NEW */,
  "hasSpeckitTools": true,
  "turnCount": 3,
  "createdAt": "2026-11-28T10:00:00.000Z",
  "lastActivityAt": "2026-11-28T10:05:12.000Z" /* NEW */,
  "agentInfo": { "name": "Claude Code", "version": "1.2.3" },
  "isArchived": false /* NEW: hidden from default lists; only ended sessions are archived */
}
```

## `GET /v1/acp/sessions` (CHANGED)

| Query | Behaviour |
|-------|-----------|
| `projectId=<id>` (**NEW**) | Resolves the project for the token (**404 `project_not_found`** if not visible). Returns **all** sessions for that project, live and stored, newest `lastActivityAt` first. Ended sessions with `turnCount === 0` are excluded |
| *(none)* | Returns **live sessions only** (`isLive: true`), limited to projects visible to the token. This is used for the cross-project busy indicators |

**200** `{ "sessions": SessionSummary[] }`

## `POST /v1/acp/sessions` (unchanged)

Creates and starts a session. The limit still counts live sessions only: **429 `too_many_sessions`**.

## `GET /v1/acp/sessions/:id` (CHANGED)

Also returns stored (ended) sessions. **200** `{ "session": SessionSummary }`.

## `GET /v1/acp/sessions/:id/events?after=<seq>` (CHANGED)

An SSE stream with the same framing as today (`id: <seq>`, `event: gateway`, JSON `data`).

- **Live session**: replays every event with `seq > after` (from disk if they're older than the in-memory buffer, so nothing is truncated), then streams new events. Pings every 15 s.
- **Ended session**: replays every event with `seq > after`, then **ends the response**. The client must not reconnect after it has seen a terminal `status` event.
- **Replay marker** (additive): once the replay is written, the gateway sends one `event: replayed` frame with `data: { "seq": <last replayed seq, or after when nothing was replayed> }`. It has no `id:` line and is not a `GatewayEvent`. On an ended session it comes just before the response ends. On a live session whose replay already ended it with a terminal `status`, the response ends with no marker. Clients render everything before the marker as history in one pass; events after it are live.

## `PATCH /v1/acp/sessions/:id` (**NEW**)

Rename and/or archive. Needs a write token. Allowed on live and ended sessions.

Request: `{ "title"?: "string, 1–120 chars after trim, no control characters", "isArchived"?: boolean }`. At least one field is required. All fields are validated before anything changes.

- `isArchived: true` on a live session ends it first (`status: closed`, `endReason: user`), because archived sessions are history only. Its transcript is kept.
- `isArchived: false` unarchives. It never restarts the agent.
- Archived sessions are still returned by `GET /v1/acp/sessions?projectId=`, flagged with `isArchived: true`. Clients decide where to show them.

**200** `{ "session": SessionSummary }` · **400 `invalid_input`** · **403 `forbidden`** · **404 `session_not_found`**

## `POST /v1/acp/sessions/:id/close` (**NEW**)

Ends a live session: stops the agent, answers open permissions as cancelled, and sets `status: closed` with `endReason: user`. History is kept. Needs a write token.

**200** `{ "session": SessionSummary }` · **403** · **404** · **409 `session_ended`**

## `DELETE /v1/acp/sessions/:id` (**CHANGED**: now permanent)

Before: closed the session and forgot it (there was no history).
Now: closes it if live, then **permanently deletes** its metadata and transcript. Needs a write token. This is idempotent from the client's point of view: deleting a session that's already gone returns 404.

**200** `{ "ok": true }` · **403** · **404 `session_not_found`**

> Consumer impact: the only caller is `apps/speckit-web`. `useGatewaySessions.closeSession` splits into `endSession` (→ `/close`) and `deleteSession` (→ `DELETE`). `useAgentChat.replaceUnusedSession` uses `deleteSession`. Both ship in the same release.

## Gateway configuration (**NEW**)

| Setting | Source | Default |
|---------|--------|---------|
| State directory | `--state-dir <path>`, then `SPECKIT_ACP_STATE_DIR`, then `$XDG_STATE_HOME/speckit-acp`, then `~/.local/state/speckit-acp` | as listed |

At startup the CLI prints `state: <path>`. When the state directory is unset in programmatic or test use (`buildGateway` without `stateDir`), an in-memory store is used.

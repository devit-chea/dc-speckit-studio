# Data Model: Persistent Agent Sessions

Entities from the [spec](./spec.md#key-entities). Storage layout is in [research R1](./research.md#r1-where-and-how-to-store-sessions).

## 1. Agent Session (`SessionSummary`, persisted as `meta.json`)

| Field | Type | New? | Rules |
|-------|------|------|-------|
| `id` | string (UUID v4) | — | Gateway-generated. Must match the UUID regex before any filesystem use |
| `agentId` | string | — | An existing agent spec id at creation |
| `agentLabel` | string | — | Captured at creation, so it still displays if the agent is later removed |
| `projectId` | string | — | Resolved through `speckit-rest` at creation and on every access |
| `cwd` | string | — | Project path at creation |
| `title` | string \| null | ✅ | `null` until the first prompt, then derived (≤ 60 chars + `…`). A user rename (1–120 chars, trimmed, no control characters) sets it, and `isTitleCustom` then stops automatic updates |
| `isTitleCustom` | boolean | ✅ | Stored only (not in the API) |
| `status` | `"starting" \| "ready" \| "closed" \| "failed"` | — | See the state machine below |
| `endReason` | `"user" \| "agent_exit" \| "gateway_restart" \| null` | ✅ | Set when the status becomes `closed` or `failed` |
| `isBusy` | boolean | — | True during a prompt turn. Always false for non-live sessions |
| `pendingPermissions` | number | ✅ | Count of open permission requests. Always 0 for non-live sessions |
| `isLive` | boolean | ✅ | True while held by the running gateway with an agent connection. Derived, not stored |
| `hasSpeckitTools` | boolean | — | |
| `turnCount` | number | — | Sessions with 0 turns are hidden from history once ended (research R4) |
| `createdAt` | ISO-8601 string | — | |
| `lastActivityAt` | ISO-8601 string | ✅ | Updated on turn start/end, permission open/resolve, status change, and rename. Sort key for lists (newest first) |
| `agentInfo` | `{ name, version? } \| null` | — | |
| `isArchived` | boolean | ✅ | Set via PATCH. Archiving a live session ends it. Missing in `meta.json` written before archiving existed, and read as `false`. Archived sessions are hidden from the sidebar and listed under "Archived" in the Sessions list |
| `lastSeq` | number | ✅ | Stored only. Highest event `seq` written, so `seq` stays monotonic after restart recovery appends events |

### State machine

```text
            start() ok                prompt/turns (isBusy toggles)
 starting ───────────► ready ◄──────────────────────────────┐
    │                    │  └───────────────────────────────┘
    │ start fails        │ POST /close          → closed (endReason=user)
    ▼                    │ agent process exits  → failed (endReason=agent_exit)
  discarded              │ gateway restarts     → closed (endReason=gateway_restart)
 (not persisted)         ▼
                    closed / failed  ── terminal, read-only ──► DELETE removes entirely
```

- A failed `start()` today deletes the session from the map. That stays the same: failed starts aren't persisted (they have no conversation). The error is returned to the caller as it is now.
- `closed` and `failed` are terminal. Any write action other than `PATCH` (rename) and `DELETE` returns `409 session_ended`.

## 2. Transcript Event (`GatewayEvent`, one line in `events.jsonl`)

The wire shape is unchanged (`apps/speckit-acp/src/protocol.ts`): `GatewayEventBody & { seq, at }`.

| Field | Rules |
|-------|-------|
| `seq` | Strictly increasing per session, starting at 1, never reused. A reconnecting viewer passes `after=<last seen seq>` |
| `at` | ISO-8601 timestamp |
| `type` | One of `status`, `update`, `turn_started`, `turn_ended`, `permission_request`, `permission_resolved`, `error`, `session_config`. No new types |

Persistence rules:

- Every emitted event is persisted. Nothing is dropped, including the per-chunk `update` events.
- Restart recovery (research R3) appends `permission_resolved{optionId:null}` for each open request, then `status{status:"closed", message:"Gateway restarted"}`.
- The reader tolerates malformed lines (skips them and logs them).

## 3. Last-Active Session Pointer (browser `localStorage`)

| Key | Value | Rules |
|-----|-------|-------|
| `speckit_studio_agent_session:<projectId>` | session id | Written whenever the user opens or creates a session. Removed when that session is deleted. When it points at an unknown session, fall back to the most recent live session, else the empty state |
| `speckit_studio_session_seen:<sessionId>` | ISO time | When the user last viewed that session. Used for the "new activity" dot (research R7). Removed on delete |

## 4. Derived display state (web only)

`sessionActivity(summary) → "failed" | "ended" | "needs-you" | "working" | "idle"`. The precedence is defined in [research R7](./research.md#r7-attention-signals-for-background-sessions-fr-008-story-23). This is a pure function with unit tests.

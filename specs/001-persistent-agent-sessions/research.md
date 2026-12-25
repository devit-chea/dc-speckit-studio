# Research: Persistent Agent Sessions

Phase 0 decisions. Each entry gives the decision, the rationale, and the alternatives considered. Findings about current behaviour come from reading `apps/speckit-acp/src/{session,sessions,server}.ts` and `apps/speckit-web/src/components/agent/use-gateway-sessions.ts` on 2026-11-28.

## Current behaviour (root cause)

- `SessionManager.sessions` is an in-memory `Map`. A gateway restart (`tsx` dev reload, crash, reboot) loses every session, and the web app then gets a 404, sets `isGone`, and drops the chat.
- `AgentSession.events` is capped at `MAX_EVENTS = 5_000`, so long sessions can't replay their start.
- The web app stores the active session id in `sessionStorage` (`use-gateway-sessions.ts`). That is per tab, so a new tab or window doesn't know which chat was open.
- `DELETE /v1/acp/sessions/:id` closes **and forgets** a session. Nothing that has ended is kept.
- `GET /v1/acp/sessions` returns every project's sessions to any valid token, with no project check.
- The gateway already runs several sessions at once, and the web app has an "Open chats" `Selector`. But there is no indication of what each session is doing, and a session's existence ends with the gateway process.

## R1. Where and how to store sessions

**Decision**: Use plain files under `<stateDir>/sessions/<sessionId>/`:
- `meta.json`: the session summary fields (data-model §1), rewritten atomically (write to temp, then rename) on lifecycle changes only.
- `events.jsonl`: one `GatewayEvent` per line, appended in `seq` order.

`stateDir` comes from `--state-dir`, then `SPECKIT_ACP_STATE_DIR`, then `$XDG_STATE_HOME/speckit-acp`, then `~/.local/state/speckit-acp`. A `MemorySessionStore` with the same interface backs tests and the case where no state directory is configured.

**Rationale**: This matches `speckit-rest` (`SessionStore` in `sdd.ts`, XDG state directory, atomic temp-and-rename, `0700`/`0600` permissions), so operators find state in a familiar place. Append-only JSONL matches the event-log model exactly: a replay is a read from `seq` onward, with no schema migrations and no new dependency. One directory per session makes delete a single `rm -r`.

**Alternatives considered**:
- `node:sqlite`: built in, but experimental or flagged before Node 22.13/23.4, and `engines` is `>=20`. It adds migration overhead for a log that is only ever appended and scanned.
- `better-sqlite3`: a native build dependency and more supply-chain surface. Not justified at single-user scale.
- One big `sessions.json`, like `speckit-rest`: rewriting it on every event while streaming is O(n²) I/O.
- Browser storage (IndexedDB): doesn't survive across browsers or devices, and can't capture events that arrive while no tab is open. Rejected by the spec assumptions.

## R2. Write path and durability

**Decision**: `AgentSession.emit()` keeps assigning `seq` and fanning out to SSE listeners first. It then hands the event to the store, which appends it with a synchronous `fs.writeSync` to one open descriptor per live session (`flags: "a"`, mode `0600`). *Changed during implementation from a `WriteStream`: synchronous appends mean a replay read straight after an emit always sees that event, so reconnect replays need no flush coordination. The cost is one small local write per event, measured as negligible.* `meta.json` is rewritten only on status changes, `turn_started`/`turn_ended` (turn count, title, `lastActivityAt`), permission open/resolve (`pendingPermissions`), and rename. On stream error, the gateway logs a structured error once per session and emits an `error` event telling the user that history may be incomplete. It never swallows the failure.

On read, a malformed **last** line (a torn write from a crash) is skipped and logged. A malformed line anywhere else is also skipped and logged, and replay carries on.

**Rationale**: Streaming latency is unchanged. Appends are cheap, and `meta.json` changes only a few times per turn rather than per chunk. Tolerant reads mean one bad line can't make a transcript unreadable.

**Alternatives**: `fsync` after every event (too slow for token-chunk streams, and losing the last few ms on power loss is acceptable). Batching appends on a timer (more complex, no measured need).

## R3. Restart recovery

**Decision**: When the gateway starts, `FileSessionStore.load()` reads every `meta.json`. Any session whose stored status is `starting` or `ready` is rewritten to `closed`, with `endReason: "gateway_restart"` and `pendingPermissions: 0`. Synthetic `permission_resolved` (optionId `null`) and `status: closed` events are appended to its log, so a replay renders a consistent, ended state. Agent processes are not respawned.

**Rationale**: The ACP agent process and its in-memory conversation are gone after a restart, and resuming was ruled out of scope (spec FR-012, option A). Writing explicit closing events keeps the web reducer the single source of display logic, with no special case for "stale running".

## R4. Lifecycle: end vs delete; "unused" sessions

**Decision**:
- `POST /v1/acp/sessions/:id/close` ends a live session (stops the agent) and keeps its history. `endReason: "user"`.
- `DELETE /v1/acp/sessions/:id` permanently removes a session, closing it first if it is live, and removes its directory.
- Sessions with `turnCount === 0` are excluded from the history list once ended, and are deleted rather than closed when the web app replaces an unused session (harness or tools change). That way, auto-started empty sessions don't fill the history.

**Rationale**: FR-010 needs "end but keep" and FR-014 needs "delete permanently", so two verbs are required. `DELETE` matches the REST meaning (resource gone). Hiding empty sessions keeps the list meaningful, given that `useAgentChat` auto-starts a session as soon as a harness is picked.

## R5. Authorization (FR-017)

**Decision**:
- Every route that takes `:id` resolves the session's `projectId` through `ProjectResolver.resolve(token, projectId)`. If the project isn't visible, the response is **404 `session_not_found`**, which doesn't reveal that the session exists.
- `GET /v1/acp/sessions?projectId=X` first resolves X (404 `project_not_found` if not visible), then returns live and stored sessions for X.
- `GET /v1/acp/sessions` with no `projectId` (used by `useBusyProjects` for sidebar spinners) returns **live sessions only**, filtered to the projects returned by a new `ProjectResolver.listVisible(token)`.
- Write verbs (`PATCH`, `close`, `DELETE`) also require `canWrite`, like the existing mutating routes.
- Project resolutions are cached per token for 5 s, as `RestTokenVerifier` already does, so polling doesn't flood `speckit-rest`.

**Rationale**: This closes today's cross-project listing gap with the same source of truth that already gates session creation. Sessions of an unregistered project disappear naturally (spec edge case).

## R6. Replay size and SC-002

**Decision**: v1 replays the full log over SSE (`?after=0`), streaming lines from disk for ended sessions and from the in-memory tail for live ones. The in-memory buffer per live session stays as a hot cache, but an `after` older than the buffer is served from disk instead of being lost. The web app already batches events per animation frame. There is no paging in v1.

**Sizing**: A typical turn produces about 50–400 events at about 300 bytes each. A 5,000-event session is about 1.5 MB, which parses in well under 2 s on a local loopback connection. The quickstart validates SC-002 with a 10,000-event fixture. If that misses 2 s, the follow-up is server-side transcript compaction (merging consecutive message chunks) rather than paging, because the reducer needs the whole history to rebuild tool-call state.

**Alternatives**: Cursor paging with "load earlier" in the UI. That is more complex, and partial replays break the reducer's tool-call and plan reconstruction.

## R7. Attention signals for background sessions (FR-008, Story 2.3)

**Decision**: `SessionSummary` gains `pendingPermissions: number` and `lastActivityAt`. The web app derives a display state with a pure function `sessionActivity(summary)`:

| Condition (first match wins) | State |
|---|---|
| `status === "failed"` | failed |
| `status === "closed"` | ended |
| `pendingPermissions > 0` | needs you |
| `isBusy` | working |
| otherwise | idle |

The session list is refreshed by polling `GET /v1/acp/sessions?projectId=` every 5 s while the page is visible, the same cadence and visibility gating as `useBusyProjects`. A "finished while you were away" dot is shown when a non-active session's `lastActivityAt` is later than the time the user last viewed it. The last-viewed time is kept in `localStorage` per session.

**Alternatives**: A gateway-wide SSE stream of summary changes. It updates faster, but adds a new long-lived connection type; polling already exists and meets the spec.

## R8. Web: last-active pointer, titles, and read-only view

**Decision**:
- The pointer moves from `sessionStorage` to `localStorage`, using the same key `speckit_studio_agent_session:<projectId>`, so new tabs reopen it (FR-002). If the pointer targets a session that no longer exists (404), the app falls back to the most recent live session for the project, or else to the empty landing state. That replaces today's `isGone` behaviour, which drops the chat.
- Title: the gateway sets `title` from the first `turn_started.text`, with whitespace collapsed and a 60-character limit plus `…`, unless the user has renamed it. Rename allows 1–120 characters, trimmed.
- Ended sessions: `useAgentSession` replays and then stops reconnecting once it sees the terminal `status` event and the gateway closes the stream. The page shows a read-only banner ("This session has ended. Start a new chat to continue.") and disables the composer, and the "New chat" button stays available.
- The auto-start logic in `useAgentChat` doesn't fire while the user is deliberately viewing an ended session.

**Prompt-on-refresh edge case**: The prompt `POST` returns 202 only after `turn_started` is emitted and written. The draft is cleared only on 202. If the page reloads mid-request, either the turn is in the replayed log or the draft text is gone and no turn exists, and the user can see which. No idempotency key is needed for v1.

## Open items

None. All Technical Context unknowns are resolved.

---
description: "Task list for Persistent Agent Sessions"
---

# Tasks: Persistent Agent Sessions

**Input**: Design documents from `/specs/001-persistent-agent-sessions/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/gateway-sessions-api.md, quickstart.md

**Tests**: Included. The spec doesn't ask for tests explicitly, but the plan's Constitution Check requires that features ship with tests (the project's global engineering rules). Test tasks come before the implementation tasks they cover, and should fail first.

**Organization**: Tasks are grouped by user story so each story can be built, tested, and demonstrated on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: US1 = refresh survival (P1), US2 = concurrent sessions (P2), US3 = history (P3)
- Paths are repo-relative. Gateway = `apps/speckit-acp`, web = `apps/speckit-web`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Branch and configuration plumbing that every story uses

- [X] T001 Create and switch to branch `001-persistent-agent-sessions` from `main` (git is currently on `main`)
- [X] T002 Add `stateDir: string | null` to `GatewayConfig` in `apps/speckit-acp/src/config.ts`, resolved in this order: override, then `SPECKIT_ACP_STATE_DIR`, then `$XDG_STATE_HOME/speckit-acp`, then `~/.local/state/speckit-acp` (contracts/gateway-sessions-api.md § Gateway configuration). `loadConfig` callers that pass no env, such as tests, get `null`
- [X] T003 Add a `--state-dir <path>` flag, `SPECKIT_ACP_STATE_DIR` in the HELP env list, and a `state: <path>` startup line in `apps/speckit-acp/src/cli.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The persistent store, the extended wire types, and per-project authorization. Every story depends on these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 Extend `SessionSummary` in `apps/speckit-acp/src/protocol.ts` with `title`, `endReason`, `isLive`, `pendingPermissions`, and `lastActivityAt`, typed exactly as data-model.md defines AgentSession.title, AgentSession.endReason, AgentSession.isLive, AgentSession.pendingPermissions, and AgentSession.lastActivityAt
- [X] T005 [P] Mirror the T004 type changes in `apps/speckit-web/src/acp/types.ts`
- [X] T006 [P] Write failing tests in `apps/speckit-acp/test/sessionStore.test.ts`. Cover: append then reload replays every event in order (data-model.md TranscriptEvent.seq); a torn trailing line and a malformed middle line are skipped and logged; `meta.json` rewrites are atomic; `delete` removes the session directory; ids that aren't UUIDs are rejected before any path is built (data-model.md AgentSession.id); directories are created `0700` and files `0600`
- [X] T007 Create `apps/speckit-acp/src/sessionStore.ts` with a `SessionStore` interface (`load()`, `writeMeta()`, `append()`, `readEvents(afterSeq)`, `delete()`, `list()`) and two implementations: `MemorySessionStore`, and `FileSessionStore` (one directory per session with `meta.json` written by temp-and-rename, plus `events.jsonl` appended through one `fs.WriteStream` per live session) as in research.md R1–R2. The stored meta includes data-model.md AgentSession.isTitleCustom and AgentSession.lastSeq. A write-stream error is logged once per session and never swallowed. This makes T006 pass
- [X] T008 Wire the store into `AgentSession` in `apps/speckit-acp/src/session.ts`. `emit()` fans out to listeners first and then calls `store.append()`. Remove the `MAX_EVENTS` trim from the persisted log and keep it only as an in-memory hot buffer. `eventsAfter()` falls back to `store.readEvents()` for a `seq` older than the buffer (research.md R6). Maintain data-model.md AgentSession.lastActivityAt and AgentSession.pendingPermissions, and write meta only on the lifecycle events listed in research.md R2. A store write failure emits one `error` event ("History may be incomplete")
- [X] T009 Inject the store into `SessionManager` in `apps/speckit-acp/src/sessions.ts`, and into `buildGateway` in `apps/speckit-acp/src/server.ts` (`FileSessionStore` when `config.stateDir` is set, otherwise `MemorySessionStore`). `get(id)` returns live sessions and stored read-only summaries, with data-model.md AgentSession.isLive derived from whether the session is in the live map. The existing `remove(id)` (today's `DELETE`) also deletes the stored entry, so current behaviour is unchanged until T033
- [X] T010 [P] Add `listVisible(token): Promise<ProjectRef[]>` to `ProjectResolver` and `RestProjectResolver` in `apps/speckit-acp/src/projects.ts`, with a 5 s per-token cache (research.md R5). Update the fake resolver in `apps/speckit-acp/test/gateway.test.ts` to match
- [X] T011 Write failing authorization tests in `apps/speckit-acp/test/gateway.test.ts`. A token that can't see the session's project gets 404 `session_not_found` on get, events, prompt, cancel, permissions, mode, and config. A non-UUID `:id` gets 400 `invalid_input`. `GET /v1/acp/sessions` without `projectId` returns only live sessions in visible projects. With `projectId`, it returns 404 `project_not_found` when the project isn't visible (contracts/gateway-sessions-api.md § Common rules and § GET /v1/acp/sessions)
- [X] T012 Implement the T011 rules in `apps/speckit-acp/src/server.ts`. Add a shared `requireVisibleSession(req)` helper that validates the UUID and checks the project. Add the `?projectId=` branch, which lists live and stored sessions newest `lastActivityAt` first and hides ended sessions whose data-model.md AgentSession.turnCount is 0. Without `projectId`, return only live sessions filtered by `listVisible`. Return 409 `session_ended` on driving routes when data-model.md AgentSession.status is `closed` or `failed`. This makes T011 pass

**Checkpoint**: Sessions are written to disk and every route is checked for access. Run `pnpm --filter speckit-acp test`.

---

## Phase 3: User Story 1 - Agent chat survives a page refresh (Priority: P1) 🎯 MVP

**Goal**: A refresh, a new tab, or a gateway restart never loses a conversation. Running replies keep streaming, and pending permissions stay answerable.

**Independent Test**: Quickstart scenarios 1, 2, 3, and 7. Send a prompt, refresh mid-reply, and the same chat reopens with every message and the reply carrying on. Restart the gateway, and the chat is still listed as ended with its transcript intact.

### Tests for User Story 1

- [X] T013 [P] [US1] Add gateway tests in `apps/speckit-acp/test/gateway.test.ts`. An SSE reconnect with `after=<seq>` gets exactly the missing events, with no gaps or duplicates (FR-003). A session with more events than the in-memory buffer replays from `seq` 1. A pending permission is still answerable after the event stream reconnects (FR-004). The events stream for an ended session replays and then ends the response (contracts § GET …/events)
- [X] T014 [P] [US1] Add restart-recovery tests in `apps/speckit-acp/test/sessionStore.test.ts`. A stored session with data-model.md AgentSession.status `ready` loads as `closed` with data-model.md AgentSession.endReason `gateway_restart` and AgentSession.pendingPermissions 0. Recovery appends `permission_resolved{optionId:null}` for each open request, then `status:closed`. Appended events continue from data-model.md AgentSession.lastSeq (research.md R3)
- [X] T015 [P] [US1] Add web tests in `apps/speckit-web/src/components/agent/useGatewaySessions.test.ts`. The pointer is read from and written to `localStorage` under data-model.md §3 key `speckit_studio_agent_session:<projectId>`. A pointer to a missing session falls back to the most recent live session, else to `null` (research.md R8)

### Implementation for User Story 1

- [X] T016 [US1] Implement restart recovery in `FileSessionStore.load()` in `apps/speckit-acp/src/sessionStore.ts`, called from `SessionManager` construction in `apps/speckit-acp/src/sessions.ts` (research.md R3). This makes T014 pass
- [X] T017 [US1] Change the `/v1/acp/sessions/:id/events` handler in `apps/speckit-acp/src/server.ts`. Replay from the store for stored and older-than-buffer events, and end the response after replay when the session isn't live. This makes T013 pass
- [X] T018 [US1] Record the data-model.md AgentSession.endReason values `user` (from `close()`) and `agent_exit` (from `handleExit`) in `apps/speckit-acp/src/session.ts`. Failed starts stay unpersisted, so remove their store entry in `SessionManager.create` in `apps/speckit-acp/src/sessions.ts` (data-model.md state machine)
- [X] T019 [US1] Move the active-session pointer from `sessionStorage` to `localStorage` in `apps/speckit-web/src/components/agent/use-gateway-sessions.ts`, with the fallback from research.md R8. Fetch the list with `listSessions(projectId)`. This makes T015 pass
- [X] T020 [P] [US1] Make `listSessions(projectId?: string)` append `?projectId=` when given in `apps/speckit-web/src/acp/gateway-client.ts`. `apps/speckit-web/src/components/shell/use-busy-projects.ts` keeps calling it with no argument
- [X] T021 [US1] Update `apps/speckit-web/src/acp/use-agent-session.ts`. Expose `isEnded` when the replayed transcript reaches a terminal `status` (`closed` or `failed`), and stop the reconnect loop at that point instead of retrying. Keep 404 → `isGone` only for sessions that were deleted
- [X] T022 [US1] Update `apps/speckit-web/src/components/agent/use-agent-chat.ts`. On `isGone`, fall back as in T019 instead of clearing to `null`. Clear the draft only after the prompt `POST` returns 202 (research.md R8, prompt-on-refresh)

**Checkpoint**: The MVP. Quickstart scenarios 1, 2, 3, and 7 pass.

---

## Phase 4: User Story 2 - Run several agent sessions at once in one project (Priority: P2)

**Goal**: Start, switch between, and end several running sessions per project, and see which background session needs you.

**Independent Test**: Quickstart scenarios 4, 5, and 6. Two sessions progress side by side, a background permission shows "needs you", and the running-session limit gives a clear message.

### Tests for User Story 2

- [X] T023 [P] [US2] Add gateway tests in `apps/speckit-acp/test/gateway.test.ts`. `POST /v1/acp/sessions/:id/close` ends a live session, keeps its history readable, and sets data-model.md AgentSession.endReason `user`. Closing it again returns 409 `session_ended`. A read-only token gets 403. Closing frees a slot under `maxSessions`. data-model.md AgentSession.pendingPermissions goes up on a permission request and down on its resolution
- [X] T024 [P] [US2] Add unit tests in `apps/speckit-web/src/acp/session-activity.test.ts` for every precedence row in research.md R7 (failed > ended > needs-you > working > idle), using data-model.md AgentSession.status, AgentSession.pendingPermissions, and AgentSession.isBusy. Also test the "new activity" rule (data-model.md AgentSession.lastActivityAt after the data-model.md §3 `speckit_studio_session_seen:<sessionId>` time)

### Implementation for User Story 2

- [X] T025 [US2] Add the `POST /v1/acp/sessions/:id/close` route in `apps/speckit-acp/src/server.ts`, backed by a new `SessionManager.close(id)` in `apps/speckit-acp/src/sessions.ts` that stops the agent and keeps the stored session (contracts § POST …/close). This makes T023 pass
- [X] T026 [P] [US2] Create the pure function `sessionActivity(summary)` and `hasUnseenActivity(summary, seenAt)` in `apps/speckit-web/src/acp/session-activity.ts` (data-model.md §4). This makes T024 pass
- [X] T027 [P] [US2] Add `endSession(id)` (→ `POST …/close`) to `apps/speckit-web/src/acp/gateway-client.ts`
- [X] T028 [US2] In `apps/speckit-web/src/components/agent/use-gateway-sessions.ts`, poll `listSessions(projectId)` every 5 s while `document.visibilityState === "visible"`, the same cadence and gating as `useBusyProjects`. Record `speckit_studio_session_seen:<sessionId>` (data-model.md §3) when a session is opened. Expose `endSession` and keep the active session when another one is started. Show the `too_many_sessions` 429 message as given, including how to free a slot (FR-009)
- [X] T029 [US2] Use the Astryx skill to pick components, then create `apps/speckit-web/src/components/agent/session-list.tsx`. List the project's live sessions with agent label, a title fallback (data-model.md AgentSession.title, or the agent label plus start time when null), a status badge from `sessionActivity` with a text label so colour isn't the only signal, an unseen-activity dot with an accessible name, and an "End session" action. Keyboard accessible, using design tokens only
- [X] T030 [US2] Replace the "Open chats" `Selector` in `apps/speckit-web/src/components/agent/agent-chat-page.tsx` with `SessionList`, in a popover or panel next to "New chat". "New chat" starts another session without ending the current one

**Checkpoint**: US1 and US2 both work. Quickstart scenarios 4, 5, and 6 pass.

---

## Phase 5: User Story 3 - Browse and reopen past sessions (Priority: P3)

**Goal**: A per-project history of every session, live and ended, with readable titles, rename, delete, and a read-only transcript view.

**Independent Test**: Quickstart scenarios 8, 9, and 10. Ended sessions are listed newest first with title, agent, times, and status. Opening one shows a read-only transcript, and rename and delete persist.

### Tests for User Story 3

- [X] T031 [P] [US3] Add gateway tests in `apps/speckit-acp/test/gateway.test.ts` covering:
  - data-model.md AgentSession.title is derived from the first prompt, at most 60 chars plus `…` with whitespace collapsed, and stays fixed after a rename via data-model.md AgentSession.isTitleCustom
  - `PATCH /v1/acp/sessions/:id` accepts a valid title, rejects an empty, too-long, or control-character title with 400, and returns 403 for a read-only token
  - `DELETE` removes a live or ended session permanently, then `GET` returns 404 and the session directory is gone
  - the `?projectId=` list includes ended sessions sorted by data-model.md AgentSession.lastActivityAt, newest first

### Implementation for User Story 3

- [X] T032 [US3] Set data-model.md AgentSession.title from the first `turn_started` text in `apps/speckit-acp/src/session.ts`, skipping it when data-model.md AgentSession.isTitleCustom is true. Add `rename(title)` to `AgentSession` and to the stored path in `apps/speckit-acp/src/sessions.ts`
- [X] T033 [US3] Add the `PATCH /v1/acp/sessions/:id` route, validating data-model.md AgentSession.title as the 1–120 char rename rule, and change `DELETE /v1/acp/sessions/:id` to close the session if live and then `store.delete()`, in `apps/speckit-acp/src/server.ts` and `apps/speckit-acp/src/sessions.ts` (contracts § PATCH and § DELETE). This makes T031 pass
- [X] T034 [P] [US3] Add `renameSession(id, title)` and `deleteSession(id)` to `apps/speckit-web/src/acp/gateway-client.ts`, and remove `closeSession`
- [X] T035 [US3] Update `apps/speckit-web/src/components/agent/use-agent-chat.ts` and `apps/speckit-web/src/components/agent/use-gateway-sessions.ts`. `replaceUnusedSession` calls `deleteSession`, so unused sessions never reach history (research.md R4). Deleting clears both data-model.md §3 `localStorage` keys for that session. Auto-start doesn't fire while the user is viewing an ended session (research.md R8)
- [X] T036 [US3] Extend `apps/speckit-web/src/components/agent/session-list.tsx` to show ended and failed sessions under the live ones. Each shows start and last-activity times. Add a rename action (inline text field, with the 1–120 char limit from data-model.md AgentSession.title) and a delete action behind a confirmation dialog
- [X] T037 [US3] Add the read-only view for ended sessions in `apps/speckit-web/src/components/agent/agent-chat-page.tsx`. Show a banner reading "This session has ended. Start a new chat to continue.", disable the composer, and keep "New chat" enabled (FR-012). Apply the same handling in `apps/speckit-web/src/components/focus/focus-assistant.tsx` if it renders the shared chat controller

**Checkpoint**: All three stories work on their own. Quickstart scenarios 8, 9, and 10 pass.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T038 [P] Document the state directory, the transcript-on-disk privacy note, `SPECKIT_ACP_STATE_DIR`, and the new and changed routes (including the change to `DELETE`) in `apps/speckit-acp/README.md`
- [X] T039 [P] Add a performance check in `apps/speckit-acp/test/sessionStore.test.ts`. Write a 10,000-event fixture and assert that `readEvents(0)` finishes well inside the 2 s budget (research.md R6, SC-002). Use a generous threshold so the test stays deterministic
- [X] T040 Run `pnpm typecheck && pnpm test` from the repo root and fix any failures without weakening tests
- [X] T041 Run every scenario in `specs/001-persistent-agent-sessions/quickstart.md` against a temp `SPECKIT_ACP_STATE_DIR`, including the disk permission check, and record the results in the PR description

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none
- **Foundational (Phase 2)**: depends on Setup. **Blocks every story**
- **US1 (Phase 3)**: depends on Foundational
- **US2 (Phase 4)**: depends on Foundational. Its UI (T029–T030) builds on the US1 web pointer and list fetch (T019–T020)
- **US3 (Phase 5)**: depends on Foundational. T036 extends US2's `session-list.tsx`, and T037 uses US1's `isEnded` (T021)
- **Polish (Phase 6)**: after the stories you plan to ship

### Within-phase order

- T004 → T005, T008. T006 → T007 → T008 → T009. T010 → T012. T011 → T012
- Tests in each story come first and should fail before implementation
- Gateway tasks touching `server.ts` (T012, T017, T025, T033) are sequential, because they share a file
- Web tasks touching `use-gateway-sessions.ts` (T019, T028, T035) are sequential

### Story completion order

```text
Setup ─► Foundational ─► US1 (MVP) ─► US2 ─► US3 ─► Polish
                          └──── gateway halves of US2/US3 (T023, T025, T031–T033) can start right after Foundational
```

---

## Parallel Examples

### Foundational

```text
T005  web types mirror         (apps/speckit-web/src/acp/types.ts)
T006  sessionStore tests       (apps/speckit-acp/test/sessionStore.test.ts)
T010  listVisible resolver     (apps/speckit-acp/src/projects.ts)
```

### User Story 1

```text
T013  gateway SSE replay tests (gateway.test.ts)
T014  restart-recovery tests   (sessionStore.test.ts)
T015  web pointer tests        (useGatewaySessions.test.ts)
T020  gatewayClient listSessions(projectId)
```

### User Story 2

```text
T023  close-route tests        (gateway.test.ts)
T024  sessionActivity tests    (session-activity.test.ts)
T026  sessionActivity impl     (session-activity.ts)
T027  gatewayClient endSession (gateway-client.ts)
```

### User Story 3

```text
T031  title/rename/delete tests (gateway.test.ts)
T034  gatewayClient rename/delete (gateway-client.ts)
```

---

## Implementation Strategy

### MVP first (US1 only)

1. Phase 1 → Phase 2 → Phase 3
2. **Stop and validate** with quickstart scenarios 1, 2, 3, and 7. This alone fixes "sessions are lost on refresh", which is the most painful problem
3. Ship as its own PR. The existing "Open chats" selector still works for switching

### Incremental delivery

1. US1 PR: persistence and refresh survival
2. US2 PR: session list with status, end session, and the limit message
3. US3 PR: history, rename, delete, and the read-only view (this one carries the `DELETE` change, so web and gateway must ship together)

Each PR is small enough to review and leaves `main` deployable.

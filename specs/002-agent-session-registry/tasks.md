---

description: "Task list for the Agent Session Registry"
---

# Tasks: Agent Session Registry

**Input**: Design documents from `specs/002-agent-session-registry/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/gateway-sessions-api.md, quickstart.md

**Tests**: Included. The plan requires tests written first (registry and reopen), and the project's engineering rules require tests with every change. Gateway tests use in-memory SQLite and the in-process fake agent (`apps/speckit-acp/test/fixtures/fake-agent.mjs`). Web tests are pure-function Vitest tests.

**Organization**: Tasks are grouped by user story so each story can be implemented and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: Which user story the task belongs to (US1–US4, from spec.md)
- Paths are repo-relative. The gateway is `apps/speckit-acp/` and the web app is `apps/speckit-web/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies and the native build, verified before any code (research R3).

- [X] T001 Add `drizzle-orm@0.45.4` and `better-sqlite3@13.2.0` to dependencies and `drizzle-kit@0.31.11` and `@types/better-sqlite3` to devDependencies, raise `engines.node` to `>=22`, and add `"drizzle"` to `files`, all in apps/speckit-acp/package.json. If the workspace's minimum-release-age policy rejects a version, pin the newest version that passes the policy and note it in research.md R3.
- [X] T002 Add `better-sqlite3: true` under `allowBuilds` in pnpm-workspace.yaml, run `pnpm install`, and confirm the native module loads (quickstart.md step 0). Stop and report if it fails to build.
- [X] T003 [P] Create apps/speckit-acp/drizzle.config.ts (dialect `sqlite`, schema `./src/registry/schema.ts`, out `./drizzle`) and add a `db:generate` script (`drizzle-kit generate`) to apps/speckit-acp/package.json.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The registry exists, new sessions are recorded in it, and feature 001's file store is gone. Every story depends on this.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests first

- [X] T004 [P] Write apps/speckit-acp/test/registry.test.ts (failing at first). It should cover:
  - Opening `:memory:` applies migration 0000.
  - Insert, get, and `listForProject` order by `last_activity_at` desc, filtered by project.
  - The unique (`agent_id`, `agent_session_id`) index rejects a duplicate.
  - `agent_info` that isn't a valid `{ name, version? }` is stored as `null`.
  - Delete removes the row.
  - Refuse to open a database whose `__drizzle_migrations` has an entry newer than the journal.
  - A file-backed database is created with mode 0600 in a 0700 directory.

  Field rules come from data-model.md `agent_sessions.agent_session_id`, `agent_sessions.agent_info`, `agent_sessions.last_activity_at`, and `agent_sessions.project_id`.
- [X] T005 [P] Update the fake agent in apps/speckit-acp/test/fixtures/fake-agent.mjs:
  - Each `session/new` returns a unique `sessionId` (a UUID). It is currently `fake-<n>`, which would break the unique index.
  - Conversations are kept in a module-level map shared across fake-agent instances, so a new instance can reload them.
  - `initialize` takes a capabilities option (`loadSession`, `sessionCapabilities.resume`, `sessionCapabilities.delete`), defaulting to all three on.
  - Implement `session/load` (replay stored prompts and replies as `session/update` notifications, then respond), `session/resume` (respond without replay), and `session/delete` (remove from the map).
  - Answer an unknown `sessionId` with an ACP error.

### Implementation

- [X] T006 Define the `agent_sessions` table with Drizzle `sqlite-core` in apps/speckit-acp/src/registry/schema.ts. Every column, default and nullability follows data-model.md: `agent_sessions.id`, `.project_id`, `.agent_id`, `.agent_session_id`, `.cwd`, `.has_speckit_tools`, `.title`, `.is_title_custom`, `.is_archived`, `.status`, `.end_reason`, `.turn_count`, `.can_load`, `.can_resume`, `.can_delete`, `.agent_info`, `.created_at`, `.updated_at`, `.last_activity_at`. Also define the two indexes listed under Indexes in data-model.md. `status` and `end_reason` are TypeScript string-literal unions matching data-model.md.
- [X] T007 Run `db:generate` to produce apps/speckit-acp/drizzle/0000_agent_sessions.sql and drizzle/meta/_journal.json. Hand-write apps/speckit-acp/drizzle/0000_agent_sessions.down.sql (`DROP TABLE agent_sessions;`), never run automatically (research R4).
- [X] T008 Implement apps/speckit-acp/src/registry/database.ts: `openRegistryDatabase(stateDir: string | null, log)`, which:
  - Opens `<stateDir>/sessions.db`, creating the directory with 0700 and the files (`sessions.db`, `-wal`, `-shm`) with 0600. It opens `:memory:` when `stateDir` is null.
  - Applies the pragmas from research R11.
  - Runs the newer-database check against drizzle/meta/_journal.json, throwing an error that names the file and says it was created by a newer speckit-acp (spec FR-017).
  - Runs `migrate()` from `drizzle-orm/better-sqlite3/migrator` with the package's `drizzle` folder, resolved relative to the module so it works from `src` and `dist`.
  - Throws an error naming the file and the reason when the database can't be opened (spec FR-017).
- [X] T009 Implement apps/speckit-acp/src/registry/session-registry.ts: a `SessionRegistry` class with typed Drizzle queries and explicit column selection (no `select *`): `insert`, `get`, `listForProject`, `update(id, patch)` (always sets data-model.md `agent_sessions.updated_at`), `delete`, and `recoverAtStartup()`. Validation rules:
  - Validate `agent_sessions.agent_info` before writing (data-model.md, Validation rules).
  - Check every `id` against the UUID rule for `agent_sessions.id` before querying.
  - Run multi-row writes in one transaction.
  - It depends on T006 and T008.
- [X] T010 Add `runId: string | null` and `reopen: "replay" | "resume" | "none"` to `SessionSummary`, add `"reopen_failed"` to `EndReason`, and add the `reopened` and `notice` event types, all in apps/speckit-acp/src/protocol.ts (contracts/gateway-sessions-api.md).
- [X] T011 Rework apps/speckit-acp/src/session.ts:
  - Remove every store write.
  - Keep the run's full event log in memory, raising `MAX_BUFFERED_EVENTS` to 50,000. A viewer asking for events older than the oldest kept one gets a `notice` event first (research R5).
  - Give each run a new `runId`.
  - Capture `loadSession`, `sessionCapabilities.resume` and `sessionCapabilities.delete` from `initialize`, treating anything that isn't exactly declared as false (spec FR-020).
  - Expose the agent's `sessionId` and the captured capabilities.
  - Report lifecycle changes (status, end reason, title, turn count, activity) through an `onChange` callback instead of writing storage itself.
- [X] T012 Rework apps/speckit-acp/src/sessions.ts so `SessionManager` uses `SessionRegistry`:
  - **Create**: insert the row only after `session/new` succeeds, with `agent_session_id` and `can_load`/`can_resume`/`can_delete` (data-model.md `agent_sessions.agent_session_id`, `agent_sessions.can_load`, `agent_sessions.can_resume`, `agent_sessions.can_delete`; spec FR-002).
  - **Lifecycle**: apply `onChange` updates to the row.
  - **Listing**: `summary()` and `listForProject()` merge registry rows with live runs, deriving `isLive`, `runId` and `reopen` as described under Derived fields in data-model.md.
  - **Rename and archive**: move them onto `registry.update`, keeping today's validation and behavior.
  - **Delete**: remove the row (agent cooperation comes in US3).
- [X] T013 Wire the registry into apps/speckit-acp/src/server.ts and apps/speckit-acp/src/config.ts:
  - `buildGateway` opens the registry with `openRegistryDatabase` (`deps.store` becomes `deps.registry`) before routes are registered.
  - Its errors stop startup with the message from T008.
  - Update apps/speckit-acp/src/cli.ts so the startup line prints the database path or `(in-memory)`.
- [X] T014 [P] ~~Report feature-001 folders at startup~~ Dropped on 2026-11-28 at the requester's direction: legacy folders are not supported or reported (spec FR-016). No code.
- [X] T015 Delete apps/speckit-acp/src/sessionStore.ts and apps/speckit-acp/test/sessionStore.test.ts, remove their imports, and in apps/speckit-acp/test/gateway.test.ts switch `makeGateway` to an in-memory registry. Delete only the tests for disk transcript replay and stored-history reads, since spec FR-003 removes those behaviors, and list each removed test name in the commit body. The tests for create, prompt, permissions, concurrency, project access and rename/archive validation must still pass unchanged.
- [X] T016 Run `pnpm --filter speckit-acp typecheck` and `pnpm --filter speckit-acp test` for apps/speckit-acp. T004's registry tests now pass, and the rest of the gateway suite is green.

**Checkpoint**: New sessions are recorded in SQLite with the agent's session id and capabilities. Feature 001's file store is gone.

---

## Phase 3: User Story 1 - Continue an agent conversation after the gateway restarts (Priority: P1) 🎯 MVP

**Goal**: After a restart, opening a session reopens the agent's own conversation, with history replayed, and the user can keep chatting.

**Independent Test**: quickstart.md section 2 (the PERSIMMON check). Automated, a session created in one gateway instance is reopened in a second instance that uses the same state directory, and its replayed history and a new reply both arrive.

### Tests for User Story 1 ⚠️ (write first, must fail)

- [X] T017 [P] [US1] Write apps/speckit-acp/test/reopen.test.ts (new file, so gateway.test.ts stays under control). It should cover:
  - `POST /v1/acp/sessions/:id/reopen` on an ended session with `reopen: replay` returns 200, with `isLive: true` and a new `runId`.
  - The events stream starts with a `reopened` event (`mode: replay`), then the replayed prompt and reply, then the `replayed` marker carrying the `runId`.
  - A new prompt gets an answer.
  - A second reopen while it's live returns the same `runId` and starts no second agent.
  - A read-only token gets 403.
  - Reopening counts toward the session limit (429 when full).
- [X] T018 [P] [US1] In apps/speckit-acp/test/registry.test.ts, add a test for restart recovery: rows left in `starting` or `ready` become `closed` with `gateway_restart` in one call to `recoverAtStartup()`, and no agent is started. Cites data-model.md `agent_sessions.status` and `agent_sessions.end_reason`.
- [X] T019 [P] [US1] In apps/speckit-acp/test/reopen.test.ts, add a two-instance test with a temporary state directory: create and prompt a session in gateway A, close A, then start gateway B on the same directory. The session is listed with `isLive: false`, `endReason: gateway_restart` and `reopen: replay`, and reopening it in B replays the conversation.
- [X] T020 [P] [US1] In apps/speckit-web/src/acp/transcript-cache.test.ts, add tests that an entry stored for `runId` A is not returned when asking for `runId` B, and that a missing `runId` (an ended session) is its own key.

### Implementation for User Story 1

- [X] T021 [US1] Add a reopen path to apps/speckit-acp/src/session.ts. A static `AgentSession.reopen(row, options)` starts the agent with the row's `cwd` and Spec Kit tools setting (data-model.md `agent_sessions.cwd`, `agent_sessions.has_speckit_tools`) and runs `initialize`, keeping the fresh capabilities. Then:
  - If `loadSession` is declared, it calls `session/load` with the row's `agent_session_id`, turning each replayed `session/update` into run events after emitting `reopened` (`mode: replay`).
  - Otherwise, if `resume` is declared, it calls `session/resume` and emits `reopened` (`mode: resume`).
  - Otherwise it throws `cannot_reopen`.
- [X] T022 [US1] Add `reopen(id, token)` to apps/speckit-acp/src/sessions.ts:
  - Return the live run if there is one (idempotent). Concurrent calls for the same id share one in-flight promise.
  - Otherwise enforce the running-sessions limit, call `AgentSession.reopen`, and save the fresh capabilities and the `starting`/`ready` status to the row.
  - On a load/resume failure, set `status: closed` and `end_reason: reopen_failed` (data-model.md `agent_sessions.end_reason`) and throw `agent_reopen_failed`.
- [X] T023 [US1] Add `POST /v1/acp/sessions/:id/reopen` to apps/speckit-acp/src/server.ts. It requires write access and checks the session is visible, and maps errors to the status table in contracts/gateway-sessions-api.md (403, 404, 409 `cannot_reopen`, 429, 503 `agent_unavailable`, 502 `agent_reopen_failed`). Add the `runId` to the `replayed` marker. For a session that isn't live, `/events` sends the marker `{ seq: 0, runId: null }` and ends.
- [X] T024 [US1] Call `registry.recoverAtStartup()` from gateway startup in apps/speckit-acp/src/server.ts, before listening and after migrations (research R10).
- [X] T025 [P] [US1] Add `runId` and `reopen` to `SessionSummary`, add the `reopen_failed` end reason, and add the `reopened`/`notice` event types in apps/speckit-web/src/acp/types.ts. Add `reopenSession(id)` to apps/speckit-web/src/acp/gateway-client.ts, and include `runId` in what `parseReplayedSeq` returns (rename it to `parseReplayedMarker`).
- [X] T026 [P] [US1] Key the transcript cache by `sessionId` plus `runId` in apps/speckit-web/src/acp/transcript-cache.ts, so T020's tests pass.
- [X] T027 [US1] Change apps/speckit-web/src/acp/use-agent-session.ts:
  - When the opened session is not live, has `reopen !== "none"`, and the user can write, call `reopenSession` first, then stream.
  - Show the loading state until the `replayed` marker.
  - Use the run's `runId` for the cache.
  - Errors from reopen go to the existing error banner path, with the gateway's message.
  - It needs the session's summary, so pass the active `SessionSummary` in from apps/speckit-web/src/components/agent/use-agent-chat.ts.
- [X] T028 [US1] Reduce the `reopened` and `notice` events in apps/speckit-web/src/acp/transcript.ts: `notice` becomes an info notice item, and `reopened` with `mode: resume` becomes the notice "Earlier messages can't be shown for this agent." Add cases to apps/speckit-web/src/acp/transcript.test.ts.
- [X] T029 [US1] Allow the composer for ended sessions that can be reopened in apps/speckit-web/src/components/agent/agent-chat-page.tsx and apps/speckit-web/src/components/focus/focus-assistant.tsx: `EndedSessionBanner` only shows when `reopen === "none"` (US4 gives it its final wording). Keep the read-only behavior for read-only tokens, with the text "Reopening needs write access".

**Checkpoint**: Restart the gateway, open a session, and continue it with its history visible. This is the MVP.

---

## Phase 4: User Story 2 - Sessions stay tied to the right project (Priority: P1)

**Goal**: Lists and reopens never cross projects, and a reopened agent always runs in its own project's folder with its original tools setting.

**Independent Test**: quickstart.md section 3. Automated: sessions in two projects survive a restart and stay separate, and reopen refuses when the project isn't visible or its folder is gone.

### Tests for User Story 2 ⚠️

- [X] T030 [P] [US2] In apps/speckit-acp/test/reopen.test.ts, add tests:
  - After a restart, `?projectId=demo` lists only demo's sessions, and the other project's list only its own.
  - A reopened session's fake agent reports the row's `cwd`, and the same Spec Kit tools setting (number of MCP servers) as at creation.
  - Reopen by a token that can't see the project returns 404 `project_not_found`.
  - Reopen when the project folder was removed returns 409 `project_folder_missing`.

### Implementation for User Story 2

- [X] T031 [US2] Before starting the agent in `reopen` in apps/speckit-acp/src/sessions.ts, resolve the project through `deps.projects.resolve` for the caller's token, then check that the project's folder still exists and that it equals the row's `cwd` (data-model.md `agent_sessions.cwd`, `agent_sessions.project_id`). Throw `project_not_found` or `project_folder_missing` without starting anything (spec FR-011).
- [X] T032 [US2] Pass the caller's token into `reopen` so speckit-mcp is attached with the caller's own access when the row's `has_speckit_tools` is true (data-model.md `agent_sessions.has_speckit_tools`), in apps/speckit-acp/src/sessions.ts and apps/speckit-acp/src/server.ts.
- [X] T033 [P] [US2] Show reopen errors `project_not_found` and `project_folder_missing` as a clear message in the chat in apps/speckit-web/src/acp/use-agent-session.ts, without retrying in a loop.

**Checkpoint**: US1 and US2 both work. Projects stay isolated across restarts.

---

## Phase 5: User Story 3 - Manage the session list across restarts (Priority: P2)

**Goal**: Rename, archive, unarchive, end and delete survive restarts. Ended sessions can be reopened, and delete also removes the agent's own conversation when the agent supports it.

**Independent Test**: quickstart.md section 4.

### Tests for User Story 3 ⚠️

- [X] T034 [P] [US3] In apps/speckit-acp/test/reopen.test.ts, add a test: rename A, archive B, end C, then restart (two instances on one state directory). A keeps its title and `isTitleCustom`, B is still `isArchived`, and C is listed `closed` with endReason `user` and can be reopened (data-model.md `agent_sessions.title`, `agent_sessions.is_title_custom`, `agent_sessions.is_archived`).
- [X] T035 [P] [US3] In apps/speckit-acp/test/reopen.test.ts, add delete tests:
  - With the fake agent's delete capability on, `DELETE` returns `{ ok: true, agentHistoryDeleted: true }`, and the fake's conversation map no longer has the id.
  - With delete off, it returns `agentHistoryDeleted: false`.
  - When the agent call hangs past the timeout, it returns `false` and the row is still removed.
  - Deleting a live session stops its agent first.

### Implementation for User Story 3

- [X] T036 [US3] In apps/speckit-acp/src/sessions.ts, make delete:
  - Remove the row in one statement first.
  - Then, when data-model.md `agent_sessions.can_delete` is true, call `session/delete` with the row's `agent_session_id`, on the live run's connection, or on a short-lived agent started just for the call and stopped afterwards.
  - Use a 15-second timeout, set by a named constant.
  - Log failures with the session id, and return `agentHistoryDeleted` (research R8).
- [X] T037 [US3] Return `{ ok: true, agentHistoryDeleted }` from `DELETE /v1/acp/sessions/:id` in apps/speckit-acp/src/server.ts.
- [X] T038 [US3] Make ending a session keep it reopenable in apps/speckit-acp/src/sessions.ts: `close` ends the run and keeps the row with `closed`/`user`. Archiving a live run ends it and sets `is_archived` in one transaction (data-model.md `agent_sessions.is_archived`, State transitions).
- [X] T039 [P] [US3] Update `deleteSession` in apps/speckit-web/src/acp/gateway-client.ts to return `{ agentHistoryDeleted }`. When it's false, tell the user "Removed from Studio. <agent> keeps its own copy of this conversation." in apps/speckit-web/src/components/agent/use-gateway-sessions.ts (through the existing gateway-notice path) and in apps/speckit-web/src/components/shell/use-sidebar-session-actions.ts.
- [X] T040 [P] [US3] Change the delete dialog text in apps/speckit-web/src/components/agent/session-list.tsx so it no longer says the "whole transcript" is deleted. It now says Studio forgets the session, and the agent's own history is deleted only when the agent supports it.

**Checkpoint**: The session list is fully managed and persistent.

---

## Phase 6: User Story 4 - Clear behavior for agents that can't reopen conversations (Priority: P3)

**Goal**: Sessions whose agent declared neither replay nor resume stay listed, clearly labeled, with only Rename, Archive/Unarchive and Delete. Resume-only agents continue with a notice.

**Independent Test**: In the gateway tests, the fake agent with `loadSession` and `resume` off produces `reopen: "none"` and 409 `cannot_reopen`. In the web app, the session shows "Can't be reopened with this agent", and no reopen request is sent.

### Tests for User Story 4 ⚠️

- [X] T041 [P] [US4] In apps/speckit-acp/test/reopen.test.ts, add tests:
  - Capabilities all off: the summary has `reopen: "none"`, and reopen returns 409 `cannot_reopen` without starting an agent.
  - Resume only: reopen returns 200, the first event is `reopened` with `mode: resume`, and no history is replayed.
  - A declared capability that isn't exactly `true` or an object (for example `"yes"`) is treated as not declared.

  These use data-model.md `agent_sessions.can_load` and `agent_sessions.can_resume`.
- [X] T042 [P] [US4] In a new file, apps/speckit-web/src/acp/session-reopen.test.ts, test `sessionOpenAction(summary, canWrite)`. It returns `"stream"` for a live session, `"reopen"` for one that isn't live with `reopen ≠ none` and write access, `"needs-write"` without write access, and `"cannot-reopen"` for `reopen = none`.

### Implementation for User Story 4

- [X] T043 [P] [US4] Implement `sessionOpenAction` in apps/speckit-web/src/acp/session-reopen.ts, and use it in apps/speckit-web/src/acp/use-agent-session.ts in place of the inline condition from T027.
- [X] T044 [US4] Show "Can't be reopened with this agent" in the description of rows with `reopen: "none"`, and hide End/Reopen-related actions for them, keeping Rename, Archive/Unarchive and Delete. Do this in apps/speckit-web/src/components/agent/session-list.tsx and apps/speckit-web/src/components/shell/project-session-nav-items.tsx.
- [X] T045 [US4] Give `EndedSessionBanner` in apps/speckit-web/src/components/agent/session-list.tsx its final wording: "This agent can't reopen saved conversations. Start a new chat to continue." Shown only for `reopen: "none"`.

**Checkpoint**: Every agent type behaves predictably after a restart.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T046 [P] Update apps/speckit-acp/README.md:
  - Storage is now `<stateDir>/sessions.db`, and messages stay in each agent's own history.
  - Node ≥ 22, and `better-sqlite3` must be allowed to build.
  - The `reopen` endpoint.
  - The rollback note from plan.md.
  - Feature 001 folders are ignored.
- [X] T047 [P] Add a note at the top of specs/001-persistent-agent-sessions/contracts/gateway-sessions-api.md saying stored transcripts are superseded by specs/002-agent-session-registry/contracts/gateway-sessions-api.md.
- [X] T048 [P] Add a performance test to apps/speckit-acp/test/registry.test.ts that inserts 1,000 rows across 10 projects into a file-backed temp database and asserts `listForProject` runs in under 200 ms and opening the database (with migration check) in under 2 seconds (spec SC-003, SC-004).
- [X] T049 Run the full checks for apps/speckit-acp and apps/speckit-web: `pnpm --filter speckit-acp typecheck`, `pnpm --filter speckit-acp test`, `pnpm --filter @speckit-rest/web typecheck`, `pnpm --filter @speckit-rest/web test`, and `pnpm --filter speckit-acp build`. Confirm `dist` finds the `drizzle` folder by starting the built CLI with a temp `--state-dir`.
- [ ] T050 Walk through quickstart.md sections 2–6 by hand against the real agents (Claude Code, agy, opencode), and record any differences in specs/002-agent-session-registry/quickstart.md.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none. T002 must succeed before anything that imports `better-sqlite3`.
- **Foundational (Phase 2)**: depends on Setup and blocks every story. T004 and T005 come first (tests and fixture), then T006 → T007 → T008 → T009, then T010 → T011 → T012 → T013, then T015 → T016.
- **US1 (Phase 3)**: depends on Foundational. This is the MVP.
- **US2 (Phase 4)**: depends on US1's `reopen` (T022, T023). It adds checks inside it.
- **US3 (Phase 5)**: depends on Foundational. T038's "ended sessions can be reopened" assertion needs US1 (T022). Its delete work (T035–T037, T039, T040) can start right after Foundational.
- **US4 (Phase 6)**: depends on US1 (T021–T023, T027).
- **Polish (Phase 7)**: after the stories you ship.

### Within Each Story

Tests first (they must fail), then gateway core, then routes, then web client, then UI.

## Parallel Opportunities

- Phase 1: T003 alongside T001–T002.
- Phase 2: T004 and T005 together, .
- US1: T017, T018, T019 and T020 together, then T025 and T026 alongside the gateway tasks T021–T024.
- US3: T034 and T035 together, then T039 and T040 alongside T036–T038.
- US4: T041 and T042 together, and T043 alongside the gateway work.
- Polish: T046, T047 and T048 together.

## Parallel Example: User Story 1

```text
# Write the failing tests together:
T017 reopen endpoint tests        apps/speckit-acp/test/reopen.test.ts
T018 restart recovery test        apps/speckit-acp/test/registry.test.ts
T020 cache-by-run tests           apps/speckit-web/src/acp/transcript-cache.test.ts

# Then, in parallel tracks:
Gateway: T021 → T022 → T023 → T024
Web:     T025, T026 → T027 → T028 → T029
```

## Implementation Strategy

### MVP first (User Story 1)

1. Phase 1, Setup. Stop if the native build fails (T002).
2. Phase 2, Foundational.
3. Phase 3, US1, then **stop and validate** with quickstart.md section 2 against Claude Code.

### Incremental delivery

1. MVP: US1, continue after a restart.
2. US2, project isolation checks (small, but needed before wider use).
3. US3, persistent management and agent-side delete.
4. US4, clear handling for agents that can't reopen. All bundled agents support replay today (research R1), so this matters mostly for custom agents.
5. Polish, then commit per phase. Keep the removal of feature 001's file store (T015) in its own commit with the removed test names listed.

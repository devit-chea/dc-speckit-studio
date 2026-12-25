# Implementation Plan: Agent Session Registry

**Branch**: `002-agent-session-registry` | **Date**: 2026-11-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-agent-session-registry/spec.md`

## Summary

Spec Kit Studio stops keeping its own copy of agent transcripts. The gateway (`apps/speckit-acp`) instead keeps a small SQLite registry, through Drizzle, that links each Studio session to its project, its agent, and the agent's own ACP `sessionId`, along with title, archive state, status and the reopen capabilities the agent declared.

After a gateway restart, opening a session calls a new `POST /sessions/:id/reopen`. That starts the agent in the session's project folder and asks it to reopen the conversation: `session/load` with history replayed when the agent declares `loadSession`, `session/resume` otherwise, or a clear "can't reopen" message. Probes show all three bundled agents (Claude Code, agy, opencode) support `loadSession` (research R1).

Feature 001's file transcript store is removed, and its old folders are only reported in the log. The web app gains the reopen call, a per-run transcript cache, and messages for resume-only, can't-reopen and agent-kept-history cases.

## Technical Context

**Language/Version**: TypeScript 5 (ESM) on Node ≥ 22. The gateway's `engines` rises from `>=20`, because better-sqlite3 requires it.

**Primary Dependencies**:
- Gateway: Fastify 5 and `@agentclientprotocol/sdk` 2.12.0 (existing).
- New: `drizzle-orm` 0.45.4 and `better-sqlite3` 13.2.0, plus `drizzle-kit` 0.31.11 as a dev dependency (research R3).
- Web: React 19 and Astryx 0.7.17 (existing).

**Storage**: `<stateDir>/sessions.db`, SQLite in WAL mode, owner-only. In-memory SQLite when no state directory is set, and in tests.

**Testing**: Vitest in both apps. Gateway tests use in-memory SQLite and the existing in-process fake ACP agent, extended to declare and implement `loadSession`, `resume` and `delete`.

**Target Platform**: Local developer machines, macOS and Linux, x64 and arm64.

**Project Type**: pnpm monorepo, with a web service (gateway) and a web app.

**Performance Goals**:
- Listing one project's sessions takes under 200 ms with 1,000 rows (an indexed query).
- Startup with 1,000 rows starts zero agents and takes under 2 seconds.
- Reopening shows the conversation within 5 seconds for 100 exchanges, not counting the agent's own startup (spec SC-003, SC-004).

**Constraints**:
- No message content in Studio storage (spec FR-003).
- GET stays side-effect free.
- Agents start only on open.
- Model and agent output is validated at the boundary (`agentInfo`, capabilities).

**Scale/Scope**: Single user or trusted team, about 10 projects and about 1,000 sessions, with at most the existing running-sessions limit live at once.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it defines no gates. The gates below come from the user's global engineering rules (`~/.claude/CLAUDE.md`, "SWE 2.0").

| Gate | Status | Notes |
|---|---|---|
| Spec-first, with acceptance criteria before code | ✅ | spec.md has stories, FRs, SCs and resolved clarifications |
| Tests ship with the change; no weakened tests | ✅ | Feature 001 tests for disk replay are **replaced** (the behavior is removed by spec FR-003), not weakened. Replacements cover reopen, restart and delete |
| Single-column `id` PK, `created_at`/`updated_at` | ✅ | data-model.md |
| No arrays of ids in a column | ✅ | |
| Parameterized queries only; no `SELECT *` | ✅ | Drizzle query builder with explicit column selection |
| Migrations append-only and reversible (down step) | ✅ | Generated `up` SQL, plus a hand-written `.down.sql` per migration (research R4) |
| Migrations executed by a human | ⚠️ Justified | See Complexity Tracking |
| Validate all input, including agent output | ✅ | Route params, PATCH body, `agentInfo`, capability flags |
| No silent error swallowing | ✅ | Agent-delete failures logged and reported (`agentHistoryDeleted: false`) |
| Verify new dependencies (no hallucinated packages) | ✅ | Registry checked on 2026-11-28 (research R3). The native build is verified in quickstart step 0 |
| Least privilege | ✅ | Reopen and delete need write tokens. The DB file is 0600 and the directory 0700 |
| Files ~300 lines, grouped by feature | ✅ | New `src/registry/` folder (below) |

**Post-design re-check**: still passes. The design adds one endpoint and two event types, all additive, and removes the file store.

## Project Structure

### Documentation (this feature)

```text
specs/002-agent-session-registry/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── gateway-sessions-api.md   # Changes from feature 001's contract
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── drizzle/                          # NEW: generated migrations, plus hand-written .down.sql
│   ├── 0000_agent_sessions.sql
│   ├── 0000_agent_sessions.down.sql
│   └── meta/_journal.json
├── drizzle.config.ts                 # NEW: drizzle-kit config (schema path, out dir, sqlite dialect)
├── src/
│   ├── registry/                     # NEW: everything about the session registry
│   │   ├── schema.ts                 #   Drizzle table definition (data-model.md)
│   │   ├── database.ts               #   open file or :memory:, pragmas, file modes, newer-DB check, migrate
│   │   └── session-registry.ts        #   typed queries: insert, get, listForProject, update, delete, recoverAtStartup
│   ├── session.ts                    # CHANGED: no store writes; full in-memory run log; reopen via load/resume; runId
│   ├── sessions.ts                   # CHANGED: SessionManager over SessionRegistry; reopen(); delete with agent cooperation
│   ├── server.ts                     # CHANGED: POST /reopen, DELETE response, events for non-live sessions
│   ├── protocol.ts                   # CHANGED: runId, reopen, reopened/notice events, reopen_failed
│   ├── config.ts / cli.ts            # CHANGED: database path from stateDir
│   └── sessionStore.ts               # REMOVED (FileSessionStore, MemorySessionStore)
└── test/
    ├── registry.test.ts              # NEW: schema, migrations, newer-DB refusal, restart recovery
    ├── gateway.test.ts               # CHANGED: reopen/resume/cannot_reopen/delete flows; disk-replay tests replaced
    ├── fixtures/                     # CHANGED: fake agent declares and implements load/resume/delete
    └── sessionStore.test.ts          # REMOVED along with sessionStore.ts

apps/speckit-web/src/
├── acp/
│   ├── types.ts / gateway-client.ts   # CHANGED: runId, reopen, reopenSession(), delete result
│   ├── transcript-cache.ts            # CHANGED: entries keyed by session and runId
│   ├── use-agent-session.ts            # CHANGED: call /reopen before streaming a non-live, reopenable session
│   └── transcript.ts                 # CHANGED: reduce `reopened` (resume notice) and `notice` events
└── components/
    ├── agent/session-list.tsx         # CHANGED: "can't reopen" label; ended ≠ read-only; delete feedback
    ├── agent/agent-chat-page.tsx, focus/focus-assistant.tsx  # CHANGED: banners for resume-only, can't reopen, read-only token
    └── shell/use-sidebar-session-actions.ts   # CHANGED: tell the user when the agent kept its history

pnpm-workspace.yaml                   # CHANGED: allowBuilds: better-sqlite3
```

**Structure Decision**: The existing monorepo stays as it is. The registry gets its own feature folder, `apps/speckit-acp/src/registry/`, so the schema, connection and queries sit together. Feature 001's `sessionStore.ts` and its tests are deleted rather than left as dead code.

## Implementation Notes (order of work)

1. **Dependencies and build**: add the packages and `allowBuilds`, raise `engines`, and run quickstart step 0 before writing code.
2. **Registry**: write the schema, generate migration 0000, write its `.down.sql`, then `database.ts` and `session-registry.ts`, with `registry.test.ts` written first.
3. **Gateway core**:
   - Replace `SessionStore` with `SessionRegistry` in `SessionManager` and `AgentSession`.
   - Capture capabilities at create.
   - Add `runId`, and keep the run's full log in memory (cap 50,000, research R5).
4. **Reopen**: add `POST /reopen`, using `session/load` or `session/resume`, and handle the failures in the contract table. Extend the fake agent first and write failing tests.
5. **Delete with agent cooperation**: add the 15-second timeout and the `agentHistoryDeleted` result.
6. **Startup**: run the newer-DB check, migrate, recover rows that were live, then listen.
7. **Web app**: types and client, reopen before streaming, cache keyed by run, banners and messages.
8. **Docs**:
   - Update `apps/speckit-acp/README.md` (storage, Node ≥ 22, the rollback note).
   - Update feature 001's contract with a pointer to this one.
   - Run the quickstart end to end.

**Rollback plan**:
- The new storage is a separate file (`sessions.db`), and feature 001's folders are left untouched. Rolling back the code restores feature 001's behavior with its old history.
- Sessions created after the upgrade would not be visible to the old version. Their conversations stay in each agent's own history.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Migrations run automatically at gateway startup (global rule: a human executes migrations) | Spec FR-018 requires upgrades without user action. The database is a local, single-user registry with no production deployment. | Requiring a manual `migrate` command would leave the gateway refusing to start after every upgrade, for every user. Safeguards: migrations are reviewed in the PR, every migration has a reviewed `.down.sql`, the gateway refuses to touch a newer database, and the old feature-001 data is never modified. |
| Native dependency (`better-sqlite3`) | Drizzle has no driver for built-in `node:sqlite` (research R3) | The `sqlite-proxy` route over `node:sqlite` is async-only, less typed and less tested. It can be revisited when Drizzle adds a `node:sqlite` driver. |

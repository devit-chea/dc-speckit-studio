# Implementation Plan: Persistent Agent Sessions

**Branch**: `001-persistent-agent-sessions` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-persistent-agent-sessions/spec.md`

## Summary

Agent sessions live only in the `speckit-acp` gateway's memory: `SessionManager` holds a `Map`, and each `AgentSession` keeps a 5,000-event in-memory ring. The web app remembers which chat is open in `sessionStorage`, which is per tab. So a gateway restart wipes every transcript, a new tab opens with no chat selected, long sessions lose their oldest events, and nothing ended can be seen again.

The approach:

1. **The gateway stores sessions on disk.** Each session gets a metadata file plus an append-only event log under the XDG state directory, following the pattern `speckit-rest` already uses. Live sessions keep streaming as they do today. Ended sessions are served read-only from disk. When the gateway starts, it marks any session that was still running as ended, with reason `gateway_restart`.
2. **The session API gains history, rename, end, and delete.** There is a per-project list (live and stored, newest activity first), `PATCH` to rename, `POST …/close` to end a session but keep its history, and `DELETE` to remove it permanently. Every per-project call is checked against the caller's project access.
3. **The web app gets a session list.** A list panel shows each session's state (working, needs you, idle, ended, failed), with rename, end, and delete, and a read-only view for ended sessions. The last-active session pointer moves to `localStorage` so new tabs reopen it, and the list is polled so background sessions show when they need attention.

## Technical Context

**Language/Version**: TypeScript 5.9, Node ≥ 20 (24 locally); ESM throughout

**Primary Dependencies**: Gateway: Fastify 5, `@agentclientprotocol/sdk` 2.12. Web: React 19, Vite, Astryx design system (`@astryxdesign/core`), StyleX. **No new dependencies.**

**Storage**: Local files under `$XDG_STATE_HOME/speckit-acp/sessions/` (default `~/.local/state/speckit-acp/sessions/`): one directory per session holding `meta.json` (rewritten atomically) and `events.jsonl` (append-only). When no state directory is configured (tests), an in-memory store is used. See [research.md §R1](./research.md#r1-where-and-how-to-store-sessions).

**Testing**: Vitest. Gateway: `apps/speckit-acp/test/*.test.ts`, which use the in-process fake agent fixture and a temp-dir store. Web: `apps/speckit-web/src/**/*.test.ts`, which test reducers and hooks.

**Target Platform**: Local developer machine. The gateway binds to loopback only, and the web app runs in a modern browser.

**Project Type**: pnpm monorepo web application: gateway service (`apps/speckit-acp`) plus SPA (`apps/speckit-web`).

**Performance Goals**: After a refresh, the last session is back with its latest messages in ≤ 2 s (SC-002). Switching sessions takes < 1 s (SC-003). The history list for ≤ 100 sessions is usable within 15 s (SC-004).

**Constraints**: Appending must never block or slow the event stream to the browser. Writes must survive a crash (no torn `meta.json`). Files are owner-only (`0700` directory, `0600` files). Session ids are validated as UUIDs before any path is built.

**Scale/Scope**: Single user. The running-session limit is `SPECKIT_ACP_MAX_SESSIONS` (default 8). Stored sessions per project number in the tens to low hundreds, with up to tens of thousands of events per session.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so it sets no project gates. The plan is checked against the user's global engineering rules (SWE 2.0) instead:

| Gate | Status | Notes |
|------|--------|-------|
| Spec-first, testable acceptance criteria | ✅ | The spec has 0 open clarifications, and the checklist passes |
| No new dependencies unless justified | ✅ | Uses `node:fs` only. SQLite was rejected (research R1) |
| Input validation at every entry point | ✅ | UUID check on `:id`, length limit on `title`, `projectId` resolved through `speckit-rest` |
| Authorization on every request | ✅ | Per-project access is checked on list, get, events, rename, close, and delete (fixes today's unfiltered list) |
| No silent error swallowing | ✅ | Store write failures are logged and surfaced as an `error` event, unlike `speckit-rest`'s silent `catch {}` |
| Contracts first, published APIs versioned | ✅ | Changes to `/v1/acp` are additive, except `DELETE`, which changes meaning (see contract). The only consumer is the in-repo web app, which changes in the same release |
| Small files (~300 lines) | ✅ | New code goes in `sessionStore.ts` instead of growing `session.ts` (265 lines) and `server.ts` (229 lines) |
| Tests ship with features | ✅ | Gateway tests for persistence, restart, auth, and delete. Web tests for pointer and status mapping |

**Post-design re-check**: ✅ All gates still pass. There are no violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-persistent-agent-sessions/
├── plan.md                         # This file
├── research.md                     # Phase 0: decisions R1–R8
├── data-model.md                   # Phase 1: entities, fields, state machine
├── quickstart.md                   # Phase 1: end-to-end validation guide
├── contracts/
│   └── gateway-sessions-api.md     # Phase 1: /v1/acp session API delta
└── tasks.md                        # Phase 2 (/speckit-tasks; not created here)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── src/
│   ├── config.ts          # + stateDir (SPECKIT_ACP_STATE_DIR / --state-dir, XDG default)
│   ├── cli.ts             # + --state-dir flag, prints state location
│   ├── protocol.ts        # SessionSummary + title, lastActivityAt, endReason, pendingPermissions, isLive
│   ├── sessionStore.ts    # NEW: SessionStore interface, FileSessionStore, MemorySessionStore
│   ├── session.ts         # emit() appends to store; title from first prompt; no in-memory trim for persisted log
│   ├── sessions.ts        # SessionManager: list/get merge live + stored; close vs delete; restart recovery
│   ├── projects.ts        # + listVisible(token) for filtering the cross-project list
│   └── server.ts          # routes: ?projectId list, PATCH, POST /close, DELETE semantics, auth checks
└── test/
    ├── gateway.test.ts         # extend: auth on history, close vs delete, rename
    └── sessionStore.test.ts    # NEW: append/replay, restart recovery, corrupt line tolerance

apps/speckit-web/src/
├── acp/
│   ├── types.ts                # mirror protocol.ts changes
│   ├── gateway-client.ts        # listSessions(projectId?), renameSession, endSession, deleteSession
│   ├── session-activity.ts      # NEW: pure SessionSummary → "working" | "needs-you" | "idle" | "ended" | "failed"
│   └── use-agent-session.ts      # ended sessions: replay then stop (no reconnect loop); read-only flag
└── components/agent/
    ├── use-gateway-sessions.ts   # localStorage pointer, fallback to most recent, poll list
    ├── use-agent-chat.ts         # don't auto-start over an ended session being viewed
    ├── session-list.tsx         # NEW: history/session list (Astryx), status badges, rename/end/delete
    └── agent-chat-page.tsx       # replace "Open chats" Selector with SessionList; read-only banner
```

**Structure Decision**: Keep the existing monorepo layout. The work touches only `apps/speckit-acp` (storage and API) and `apps/speckit-web` (UI and state). `packages/client` (the `speckit-rest` client) and `apps/speckit-mcp` don't use the gateway session API, so they are unaffected.

## Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Transcripts hold sensitive tool output (file contents, command output) on disk | Owner-only permissions, files stay on the local machine under the user's state directory, and users can delete sessions (FR-014). Documented in the README |
| `DELETE` meaning changes from "close" to "delete permanently" | Ship the web app and gateway together. `useAgentChat.replaceUnusedSession` switches to `DELETE` on purpose, because unused sessions shouldn't fill the history |
| Disk grows without limit (no expiry, FR-016) | Delete is available. Each session's size is shown in research R6. Retention is a follow-up if it turns out to be needed |
| Crash mid-append leaves a partial last line | The reader skips a malformed trailing line and logs it (R2) |

## Complexity Tracking

No violations.

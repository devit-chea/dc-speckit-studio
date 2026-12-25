# Implementation Plan: Automatic Meaningful Session Sidebar Titles

**Branch**: `006-auto-session-titles` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-auto-session-titles/spec.md`

## Summary

Spec Kit Studio currently derives every new session's sidebar title verbatim from the first user prompt (collapsed to one line), resulting in noisy or unhelpful titles for long prompts, slash commands, pasted stack traces, greetings, and image-only messages, while also ignoring native ACP `session_info_update` title notifications. This feature introduces non-disruptive, automatic meaningful session titles across all configured agents:

- **Gateway (`apps/speckit-acp`)**:
  - Extract pure title cleaning, trivial-greeting detection, injection-resistant summarization prompt construction, and strict output sanitization into `src/titles.ts` (replacing the naive `deriveTitle()` with `cleanProvisionalTitle()`).
  - Intercept native ACP `session_info_update` notifications in `AgentSession.handleUpdate()` to adopt valid native titles (`titleSource: "native"`), persist them, emit a new `session_title` SSE event, and abort any pending/in-flight background title job.
  - Add an isolated, bounded background title runner (`src/title-generator.ts`) that waits a short native-title grace window (`SPECKIT_ACP_TITLE_GEN_DELAY_MS`, default `1_500 ms`), then runs an ephemeral ACP process using the **same selected agent** (`mcpServers: []`, `clientCapabilities: {}`, auto-cancelling permissions/elicitations, `4 KiB` output cap, `15_000 ms` timeout, max `2` concurrent jobs, best-effort `session/delete` cleanup, unconditional process disposal). For sandboxed sessions, execute inside the session's already-running Docker sandbox via `DockerSandboxConnector.execInExistingSandbox()` (fail-closed, zero host fallback).
  - Detect trivial greetings on turn 1 (`"hi"`, `"hello"`, etc.) to skip wasteful background calls and allow one automatic refinement on the first substantive follow-up prompt; enforce strict precedence for manual renames (`titleSource: "custom"`).
  - Persist `title_source` via a minimal, reversible Drizzle migration (`0002_session_title_source.sql` / `.down.sql`) with zero transcript persistence in SQLite.
  - Extend `POST /v1/acp/sessions/:id/prompt` additively with optional `autoTitle?: boolean` (default `true`) and add `POST /v1/acp/sessions/:id/title/regenerate` for on-demand regeneration concurrent with active turns.
- **Web (`apps/speckit-web`)**:
  - Persist the `autoTitleEnabled` preference in `localStorage` (`speckit_studio_auto_title`, default `true`) and expose an Astryx `Switch` toggle in `SettingsDialog`.
  - Pass `autoTitle` on prompt submission via `AcpGatewayClient.prompt()`.
  - Add `"Regenerate title"` to `SessionActionsMenu` (`session-list.tsx`), disabled in read-only mode, on ended sessions, or before any prompt exists, showing a non-blocking Astryx `Toast` if regeneration fails while preserving the current title.
  - Listen for SSE `session_title` events in `useAgentSession`, broadcast in-place updates through `active-session-pointer.ts` so `useProjectSessions` (left sidebar) and `useGatewaySessions` (Agent page) update immediately without waiting for the 5-second poll, and render the live session title in `AgentChatPage`'s header toolbar.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM), Node.js `>= 22` (`apps/speckit-acp`), React 19 + Vite 6 (`apps/speckit-web`)

**Primary Dependencies**: `@agentclientprotocol/sdk@2.12.0` (`SessionInfoUpdate` / `session_info_update` in stable v1 schema, research R1), Fastify 5 + `better-sqlite3` + Drizzle ORM (`apps/speckit-acp`), `@astryxdesign/core` (`Switch`, `DropdownMenu`, `Toast`, `Heading`, `Text`, research R8). **No new third-party dependencies.**

**Storage**: Additive nullable column `title_source TEXT` on `agent_sessions` in `apps/speckit-acp` SQLite (`0002_session_title_source.sql` + reversible `.down.sql`), plus browser `localStorage` key `speckit_studio_auto_title` (default `true`). Zero conversation prompt or transcript text persisted in SQLite.

**Testing**: Vitest 5 in `apps/speckit-acp` and `apps/speckit-web`. Deterministic unit tests (`titles.test.ts`, `title-generator.test.ts`), Fastify HTTP/SSE + in-process `fake-agent.mjs` integration tests (`gateway.test.ts`), Drizzle migration & rollback tests (`registry.test.ts`), web component/hook tests, and `pnpm --filter speckit-web exec astryx doctor --built dist`.

**Target Platform**: Localhost gateway on loopback (`127.0.0.1:8766`) + modern desktop browser (`http://127.0.0.1:5173` / `4173`)

**Project Type**: pnpm monorepo (local ACP gateway service + React web dashboard)

**Performance Goals**: `0 ms` added blocking latency before active turn dispatch (`SC-001`); concise title (`<= 60` chars) visible in sidebar within `10 s` for `>= 90%` of substantive sessions (`SC-003`); instant live sidebar/header sync upon `session_title` SSE event without waiting for the `5 s` poll.

**Constraints**: Zero disruption or transcript pollution on active agent turns (`SC-002`); fail-closed sandbox boundary for sandboxed sessions; prompt-injection defense on ephemeral title requests (`mcpServers: []`, auto-cancelled permissions/elicitations, `<user_prompt>` delimiters, strict output sanitization); bounded concurrency (`maxConcurrent = 2`), bounded timeouts (`15_000 ms`), zero leaked child processes; WCAG AA accessibility using Astryx components and design tokens only.

**Scale/Scope**: Up to `SPECKIT_ACP_MAX_SESSIONS = 8` concurrent live sessions; at most `1` active title job per session and `2` concurrent ephemeral title workers gateway-wide; `<= 4 KiB` output buffer per title job; `<= 60` chars auto-generated title length.

## Constitution Check

*GATE: Evaluated against [Spec Kit Studio Constitution](../../.specify/memory/constitution.md) v1.0.0 before Phase 0 research and re-checked after Phase 1 design.*

| Principle / Gate | Pre-Design | Post-Design | Notes |
|---|---|---|---|
| **I. Spec-First & Contract-Driven Development** | ✅ Pass | ✅ Pass | `spec.md` ratified with 12 FRs and 7 SCs; additive HTTP/SSE/UI contracts defined in `contracts/gateway-titles-api.md` with structured `{ error: { code, message, details? } }` responses and accurate HTTP status codes (`400`, `401`, `403`, `404`, `409`, `502`, `504`). (`speckit-rest` OpenAPI / `packages/client` are unaffected because Agent sessions are served by `speckit-acp`.) |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Existing loopback, `Host`, `Origin`, bearer write-scope, and per-project checks guard `POST /prompt` and `POST /title/regenerate`. Ephemeral title worker uses `mcpServers: []`, `clientCapabilities: {}`, auto-cancels all permission/elicitation requests, wraps untrusted prompt text in `<user_prompt>` delimiters, bounds output (`4 KiB`), and strictly sanitizes untrusted agent text. Sandboxed sessions run title helpers inside their running Docker sandbox and fail closed (`409 sandbox_not_running` / silent skip) — never falling back to host execution. Raw prompts/titles excluded from logs. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Verification case table T1–T18 (`contracts/gateway-titles-api.md §E`) drives failing tests first in `titles.test.ts`, `title-generator.test.ts`, `gateway.test.ts`, `registry.test.ts`, and web tests using deterministic `fake-agent.mjs` and in-memory SQLite. No live external daemons or network access required. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | ✅ Pass | ✅ Pass | Single additive nullable column `title_source` via `0002_session_title_source.sql` paired with reversible `0002_session_title_source.down.sql`. Explicit parameterized Drizzle queries only; zero prompt/transcript hoarding in SQLite. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | ⚠️ Watch | ✅ Pass | Zero new dependencies; no premature shared package. New gateway logic is isolated into cohesive modules (`src/titles.ts`, `src/title-generator.ts`) so existing `session.ts`, `sessions.ts`, and `server.ts` take minimal wiring (tracked in Complexity Tracking below). Web UI uses Astryx `Switch`, `DropdownMenu`, `Toast`, `Heading`, `Text` and design tokens only, verified via `astryx doctor --built dist`. |
| **VI. Observability, Auditability & Bounded Execution** | ✅ Pass | ✅ Pass | Structured logs record `sessionId`, `agentId`, `reason`, `outcome`, `durationMs`, and `sandboxed` only (no raw prompt or answer text). Hard `15_000 ms` timeout, `maxConcurrent = 2`, per-session `AbortController`, and unconditional subprocess disposal (`SIGTERM` → `SIGKILL`) prevent leaks across close, delete, rename, native-title arrival, and shutdown. |

**Post-design re-check**: All gates pass. Ready for `/speckit-tasks`.

## Project Structure

### Documentation (this feature)

```text
specs/006-auto-session-titles/
├── plan.md                         # This file (/speckit-plan)
├── research.md                     # Phase 0 research decisions (R1–R8)
├── data-model.md                   # Phase 1 entities, schema migration, state machine
├── quickstart.md                   # Phase 1 validation & live smoke-test guide
├── contracts/
│   └── gateway-titles-api.md       # Phase 1 HTTP/SSE/UI contracts + verification table (T1–T18)
├── checklists/
│   └── requirements.md             # Spec quality checklist (16/16 passed)
└── tasks.md                        # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── drizzle/
│   ├── 0002_session_title_source.sql       # NEW: additive title_source column migration
│   ├── 0002_session_title_source.down.sql  # NEW: reversible DROP COLUMN rollback script
│   └── meta/                               # CHANGED: drizzle-kit journal/snapshot update
├── src/
│   ├── titles.ts                           # NEW: pure provisional cleaner, greeting detector, prompt builder, sanitizer
│   ├── title-generator.ts                  # NEW: bounded ephemeral ACP title worker with concurrency cap & abort cleanup
│   ├── config.ts                           # CHANGED: autoTitleEnabled, titleGenDelayMs, titleGenTimeoutMs env vars
│   ├── protocol.ts                         # CHANGED: TitleSource type; additive titleSource on SessionSummary & session_title SSE event
│   ├── registry/
│   │   ├── schema.ts                       # CHANGED: additive nullable titleSource column on agentSessions
│   │   └── session-registry.ts             # CHANGED: explicit column compatibility (unchanged API, carries titleSource)
│   ├── sandbox/
│   │   └── sandbox-connector.ts            # CHANGED: add execInExistingSandbox() for fail-closed ephemeral exec inside running sandbox
│   ├── session.ts                          # CHANGED: wire cleanProvisionalTitle, session_info_update adoption, greeting-refinement state,
│   │                                       #          applyAutoTitle / applyNativeTitle, recent prompt context extraction, session_title SSE event
│   ├── sessions.ts                         # CHANGED: schedule/cancel/abort per-session TitleGenerator jobs on prompt, rename, native title,
│   │                                       #          close, delete, shutdown; add regenerateTitle()
│   └── server.ts                           # CHANGED: validate optional autoTitle on POST /prompt; add POST /v1/acp/sessions/:id/title/regenerate
└── test/
    ├── titles.test.ts                      # NEW: pure unit tests covering T1–T9
    ├── title-generator.test.ts             # NEW: isolated worker concurrency, abort, timeout, sandbox fail-closed, cleanup tests
    ├── registry.test.ts                    # CHANGED: verify 0002 migration + down rollback + legacy row titleSource normalization
    ├── gateway.test.ts                     # CHANGED: end-to-end HTTP/SSE integration tests covering T10–T18
    └── fixtures/
        └── fake-agent.mjs                  # CHANGED: configurable native session_info_update, title-prompt summarization response,
                                            #          delay/error/refusal/timeout test modes

apps/speckit-web/
└── src/
    ├── api.ts                              # CHANGED: loadAutoTitleEnabled() / saveAutoTitleEnabled() localStorage helpers
    ├── app.tsx                             # CHANGED: hold isAutoTitleEnabled state, pass to SettingsDialog & ProjectPage
    ├── acp/
    │   ├── types.ts                        # CHANGED: TitleSource; additive titleSource on SessionSummary & session_title event
    │   ├── gateway-client.ts               # CHANGED: optional autoTitle on prompt(); add regenerateSessionTitle(sessionId)
    │   └── use-agent-session.ts            # CHANGED: handle session_title SSE event and broadcast live title update
    └── components/
        ├── project-page.tsx                # CHANGED: pass isAutoTitleEnabled down to AgentChatPage / Focus workspace
        ├── agent/
        │   ├── active-session-pointer.ts   # CHANGED: add announceSessionTitle / onSessionTitleAnnounced lightweight bus
        │   ├── agent-chat-page.tsx         # CHANGED: display live active session title in header toolbar; pass isAutoTitleEnabled
        │   ├── session-list.tsx            # CHANGED: add "Regenerate title" menu item (disabled when readonly/ended/0 turns/busy)
        │   ├── use-agent-chat.ts           # CHANGED: forward autoTitle option on prompt(); wire regenerate action
        │   └── use-gateway-sessions.ts     # CHANGED: patch sessions live on title broadcast; add regenerateSessionTitle with Toast fallback
        └── shell/
            ├── settings-dialog.tsx         # CHANGED: add "Automatic session titles" Astryx Switch row in Chat settings
            ├── project-session-nav-items.tsx # CHANGED: wire onRegenerateTitle to SessionActionsMenu
            ├── use-project-sessions.ts     # CHANGED: patch sidebar session titles live on onSessionTitleAnnounced
            └── use-sidebar-session-actions.ts # CHANGED: add onRegenerateTitle calling gateway + Toast on failure

docs/
└── configuration.md                        # CHANGED: document SPECKIT_ACP_AUTO_TITLE, SPECKIT_ACP_TITLE_GEN_DELAY_MS, SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS
```

**Structure Decision**: Reuse the existing two-app feature boundary (`apps/speckit-acp` for gateway/domain/SQLite and `apps/speckit-web` for presentation/browser preferences) with two new cohesive gateway modules (`src/titles.ts`, `src/title-generator.ts`). No new workspace packages or third-party dependencies are introduced.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Existing files `apps/speckit-acp/src/session.ts` (755 lines), `sessions.ts` (628 lines), `server.ts` (515 lines) exceed the ~300-line guideline | These files are the established lifecycle orchestrators for ACP runs, session management, and HTTP routing; all new pure parsing/sanitization and isolated worker logic is extracted into new ~200-line modules (`src/titles.ts`, `src/title-generator.ts`) so edits to existing files remain minimal wiring hooks | Rewriting or splitting the entire existing `session.ts`/`sessions.ts` modules in this feature would mix large unrelated refactors into the diff (violating Constitution §Development Workflow: focused increments) |
| Duplicating `TitleSource` union type in both `apps/speckit-acp/src/protocol.ts` and `apps/speckit-web/src/acp/types.ts` | Matches the existing contract pattern across all `speckit-acp` ↔ `speckit-web` types (`SessionSummary`, `GatewayEvent`, `TurnImage`) | Creating a new shared workspace package for a 4-member string union violates Constitution Principle V ("prefer writing small utilities twice before abstracting a shared workspace package") |

---

description: "Actionable, dependency-ordered task list for Automatic Meaningful Session Sidebar Titles"
---

# Tasks: Automatic Meaningful Session Sidebar Titles

**Input**: Design documents from `/specs/006-auto-session-titles/`

**Prerequisites**: [plan.md](./plan.md) (required), [spec.md](./spec.md) (required), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/gateway-titles-api.md](./contracts/gateway-titles-api.md), [quickstart.md](./quickstart.md)

**Tests**: Required by Spec Kit Studio Constitution Principle III (*Test-First Verification — NON-NEGOTIABLE*). Failing tests MUST be written before their corresponding implementation tasks (red-green-refactor) using deterministic fixtures (`fake-agent.mjs`) and in-memory SQLite.

**Organization**: Tasks are grouped by user story (`US1`–`US4`) in priority order so each story delivers an independently testable increment.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — present on user story phase tasks only
- Exact file paths are included in every task description

## Path Conventions

- **Gateway (`apps/speckit-acp`)**: `src/`, `drizzle/`, `test/`
- **Web (`apps/speckit-web`)**: `src/acp/`, `src/components/agent/`, `src/components/shell/`
- **Docs**: `docs/`, `apps/speckit-acp/README.md`

---

## Phase 1: Setup (Shared Types, Config & Test Fixture Scaffolding)

**Purpose**: Establish shared wire types, gateway configuration variables, and deterministic test fixture capabilities used by all stories.

- [X] T001 [P] Add `autoTitleEnabled`, `titleGenDelayMs`, and `titleGenTimeoutMs` env var parsing (`SPECKIT_ACP_AUTO_TITLE`, `SPECKIT_ACP_TITLE_GEN_DELAY_MS`, `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS`) using `DEFAULT_TITLE_GEN_DELAY_MS` and `DEFAULT_TITLE_GEN_TIMEOUT_MS` from `data-model.md` §1 in `apps/speckit-acp/src/config.ts`
- [X] T002 [P] Add `TitleSource` (`data-model.md` §1 `TitleSource`), additive `SessionSummary.titleSource`, and `{ type: "session_title"; title: string; source: TitleSource }` to `GatewayEventBody` in `apps/speckit-acp/src/protocol.ts`
- [X] T003 [P] Mirror `TitleSource` (`data-model.md` §1 `TitleSource`), additive `SessionSummary.titleSource`, and `session_title` event variant in `apps/speckit-web/src/acp/types.ts`
- [X] T004 [P] Extend `apps/speckit-acp/test/fixtures/fake-agent.mjs` with test controls for native `session_info_update` emission, isolated title-summarization responses, artificial delay, error/refusal output, timeout simulation, and helper spawn/delete counters

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core persistence migration, pure title cleaning/sanitization engine, and bounded isolated `TitleGenerator` that MUST complete before user story integration.

**⚠️ CRITICAL**: No user story phase begins until this phase passes tests.

- [X] T005 Write failing Drizzle migration, `.down.sql` rollback, and legacy `NULL` `title_source` normalization tests in `apps/speckit-acp/test/registry.test.ts`
- [X] T006 Add `titleSource` column to `agentSessions` in `apps/speckit-acp/src/registry/schema.ts` (citing `data-model.md` §2 `agent_sessions.title`, `agent_sessions.is_title_custom`, `agent_sessions.title_source`), generate `apps/speckit-acp/drizzle/0002_session_title_source.sql` and Drizzle metadata under `apps/speckit-acp/drizzle/meta/`, and author reversible `apps/speckit-acp/drizzle/0002_session_title_source.down.sql`
- [X] T007 [P] Write failing pure unit tests covering verification cases T1–T9 (`contracts/gateway-titles-api.md` §E) for `cleanProvisionalTitle`, `isTrivialGreeting`, `buildTitlePrompt`, and `sanitizeGeneratedTitle` in `apps/speckit-acp/test/titles.test.ts`
- [X] T008 Implement pure title module (`cleanProvisionalTitle`, `isTrivialGreeting`, `buildTitlePrompt`, `sanitizeGeneratedTitle`) enforcing `GENERATED_TITLE_MAX_CHARS`, `TITLE_MIN_CHARS`, `TITLE_RAW_MAX_CHARS`, `TITLE_PROMPT_CONTEXT_MAX_CHARS`, and `TITLE_PROMPT_MAX_TURNS` (`data-model.md` §1 & §6) in `apps/speckit-acp/src/titles.ts` (depends on T007)
- [X] T009 [P] Write failing unit tests for isolated ephemeral `TitleGenerator` execution, hard timeout, concurrency semaphore (`MAX_CONCURRENT_TITLE_JOBS`), abort/process disposal, auto-cancelled permissions/elicitations, `4 KiB` output cap, best-effort `session/delete`, and structured logging without raw prompt text in `apps/speckit-acp/test/title-generator.test.ts`
- [X] T010 Implement bounded ephemeral `TitleGenerator` enforcing `TITLE_COLLECT_MAX_BYTES`, `TITLE_DELETE_CLEANUP_TIMEOUT_MS`, `MAX_CONCURRENT_TITLE_JOBS` (`data-model.md` §1) and per-session `ActiveTitleJob` invariants (`data-model.md` §3 `ActiveTitleJob.sessionId`, `ActiveTitleJob.generationId`, `ActiveTitleJob.reason`, `ActiveTitleJob.controller`, `ActiveTitleJob.delayTimer`, `ActiveTitleJob.startedAtMs`) in `apps/speckit-acp/src/title-generator.ts` (depends on T008, T009)

**Checkpoint**: Migration, pure `titles.ts`, and isolated `TitleGenerator` are unit-tested and green. User story integration can proceed.

---

## Phase 3: User Story 1 - Receive a short, meaningful sidebar title without interrupting the active agent (Priority: P1) 🎯 MVP

**Goal**: Sending a first substantive prompt immediately sets a cleaned provisional sidebar title with 0 ms added blocking latency, runs isolated background title generation without polluting the conversation transcript, broadcasts `session_title` over SSE, persists to SQLite, and updates both the sidebar and Agent chat header live.

**Independent Test**: Start a new session, submit a long or noisy first message, verify the agent streams normally with zero extra transcript items, verify the sidebar and session header update in place to a concise short title, and verify the generated title survives reload/reopen.

### Tests for User Story 1 ⚠️

> **Write these tests FIRST and verify they FAIL before implementation.**

- [X] T011 [P] [US1] Write failing HTTP/SSE integration tests for case T11 (`contracts/gateway-titles-api.md` §E: immediate 202 response, zero extra transcript items, isolated background title generation, `session_title` SSE event, SQLite persistence across reload/reopen) in `apps/speckit-acp/test/gateway.test.ts`
- [X] T012 [P] [US1] Write failing web tests for `announceSessionTitle` / `onSessionTitleAnnounced` live updates and `session_title` non-transcript SSE reduction in `apps/speckit-web/src/components/agent/active-session-pointer.test.ts` and `apps/speckit-web/src/acp/transcript.test.ts`

### Implementation for User Story 1

- [X] T013 [US1] Replace `deriveTitle` with `cleanProvisionalTitle`, track `AgentSession.title`, `AgentSession.titleSource`, and `AgentSession.autoTitleEligible` (`data-model.md` §3), include `"session_title"` in `LIFECYCLE_EVENTS`, add `applyGeneratedTitle()`, and extract recent in-memory prompt context from `turn_started` events in `apps/speckit-acp/src/session.ts` (depends on T008, T011)
- [X] T014 [US1] Wire `TitleGenerator` scheduling (with `titleGenDelayMs` grace timer and `ActiveTitleJob` tracking per `data-model.md` §3), legacy `agent_sessions.title_source` normalization in `rowSummary()` (`data-model.md` §2), and job cleanup on `close()`, `remove()`, and `closeAll()` in `apps/speckit-acp/src/sessions.ts` (depends on T010, T013)
- [X] T015 [P] [US1] Add `announceSessionTitle` and `onSessionTitleAnnounced` lightweight event helpers in `apps/speckit-web/src/components/agent/active-session-pointer.ts` (depends on T012)
- [X] T016 [US1] Listen for `session_title` SSE events in `apps/speckit-web/src/acp/use-agent-session.ts` (broadcasting via `announceSessionTitle` without mutating transcript items) and ensure `apps/speckit-web/src/acp/transcript.ts` ignores `session_title` as a conversation item (depends on T015)
- [X] T017 [US1] Patch session titles live on `onSessionTitleAnnounced` in `apps/speckit-web/src/components/shell/use-project-sessions.ts` and `apps/speckit-web/src/components/agent/use-gateway-sessions.ts`, and render the live active session title with single-line ellipsis truncation in `apps/speckit-web/src/components/agent/agent-chat-page.tsx` (depends on T016)

**Checkpoint**: User Story 1 (MVP) is fully functional and independently testable end-to-end.

---

## Phase 4: User Story 2 - Prefer native agent titles and seamlessly handle agents without native titles (Priority: P2)

**Goal**: Adopt valid native ACP `session_info_update` titles (`titleSource: "native"`), skip or abort redundant background helpers when native titles arrive, and execute background helpers strictly inside running Docker sandboxes (fail-closed) for sandboxed sessions.

**Independent Test**: Run one session with a native-titling agent and one with a non-native agent (both local and sandboxed); verify native titles are adopted with zero redundant helper spawns, late native titles abort in-flight helpers, and sandboxed helpers run inside the session's running sandbox without falling back to host execution.

### Tests for User Story 2 ⚠️

- [X] T018 [P] [US2] Write failing gateway integration tests for cases T10 and T12 (`contracts/gateway-titles-api.md` §E: native `session_info_update` before grace delay → 0 helper spawns; native update mid-generation → native wins and aborts helper; null/invalid native title ignored) in `apps/speckit-acp/test/gateway.test.ts`
- [X] T019 [P] [US2] Write failing sandbox tests verifying sandboxed title generation executes inside the running sandbox via `execInExistingSandbox` and fails closed without host fallback when stopped in `apps/speckit-acp/test/sandbox-connector.test.ts` and `apps/speckit-acp/test/gateway-sandbox.test.ts`

### Implementation for User Story 2

- [X] T020 [US2] Intercept `update.sessionUpdate === "session_info_update"` in `AgentSession.handleUpdate()` (`apps/speckit-acp/src/session.ts`) to sanitize via `sanitizeGeneratedTitle()`, set `AgentSession.title` and `AgentSession.titleSource = "native"` (`data-model.md` §3), emit `session_title`, and notify `SessionManager` to abort any pending or active title job (depends on T018)
- [X] T021 [US2] Implement `DockerSandboxConnector.execInExistingSandbox(spec, cwd, sandboxName)` in `apps/speckit-acp/src/sandbox/sandbox-connector.ts` (reusing the running sandbox container with fail-closed semantics) and wire `sandboxExec` into `SessionManager` / `TitleGenerator` in `apps/speckit-acp/src/sessions.ts` (depends on T019, T020)

**Checkpoint**: User Stories 1 and 2 work seamlessly across native-titling, non-native, local, and sandboxed agents.

---

## Phase 5: User Story 3 - Preserve user ownership, show clean provisional titles, and refine trivial greetings (Priority: P3)

**Goal**: Brief opening greetings (`"hi"`, `"hello"`) skip wasteful turn-1 generation and refine automatically once on the first substantive follow-up prompt; manual user renames lock the session title immediately and block any native or in-flight/future automatic updates.

**Independent Test**: (a) Rename a session manually while background title generation is still running and verify both the background result and later native updates are ignored; (b) open a session with `"hello"`, send a substantive turn 2, and verify the title refines once and stays stable on turn 3.

### Tests for User Story 3 ⚠️

- [X] T022 [P] [US3] Write failing gateway integration tests for cases T13 and T14 (`contracts/gateway-titles-api.md` §E: greeting turn 1 → 0 helper spawns, substantive turn 2 → single refinement, turn 3 → stable; manual rename mid-generation aborts helper, sets `titleSource: "custom"`, emits `session_title`, and blocks late native/generated updates) in `apps/speckit-acp/test/gateway.test.ts`

### Implementation for User Story 3

- [X] T023 [US3] Implement `AgentSession.awaitingGreetingRefinement` transition on trivial turn-1 greetings and strict `AgentSession.isTitleCustom` / `AgentSession.titleSource = "custom"` lock (`data-model.md` §3 & §4) in `apps/speckit-acp/src/session.ts` (depends on T022)
- [X] T024 [US3] Abort active title jobs in `SessionManager.rename()` (`apps/speckit-acp/src/sessions.ts`), emit `session_title` on live renames, and broadcast manual renames via `announceSessionTitle` in `apps/speckit-web/src/components/shell/use-sidebar-session-actions.ts` (depends on T023)

**Checkpoint**: Provisional titles, post-greeting refinement, and manual-rename precedence all work and pass independently.

---

## Phase 6: User Story 4 - Stay resilient on failure and give users predictable control (Priority: P4)

**Goal**: Failures, timeouts, and session deletions leave clean fallback titles with zero leaked processes or error banners; users can disable automatic titles via a persisted Settings switch (enabled by default) and trigger on-demand "Regenerate title" from the session menu with non-blocking error feedback.

**Independent Test**: (a) Inject timeout/failure/refusal into the title helper and verify the active turn completes cleanly with the provisional fallback retained; (b) toggle automatic titles off in Settings and verify 0 background spawns; (c) invoke "Regenerate title" while a turn is busy and verify it updates the title cleanly (and shows a toast on failure while keeping the old title).

### Tests for User Story 4 ⚠️

- [X] T025 [P] [US4] Write failing gateway integration tests for cases T15, T16, T17, and T18 (`contracts/gateway-titles-api.md` §E: timeout/error/refusal resilience + 0 leaked processes + no raw prompt in logs; close/delete cancellation; `autoTitle: false` and `SPECKIT_ACP_AUTO_TITLE=false`; `POST /v1/acp/sessions/:id/title/regenerate` concurrent with `isBusy` + `403`/`404`/`409`/`502`/`504` envelopes) in `apps/speckit-acp/test/gateway.test.ts`
- [X] T026 [P] [US4] Write failing web unit/component tests for `AutoTitlePreference` defaults, `SettingsDialog` "Automatic session titles" switch, and `SessionActionsMenu` "Regenerate title" disabled states & error toast in `apps/speckit-web/src/components/agent/session-list.test.ts` and `apps/speckit-web/src/components/dialog-scrolling.test.tsx`

### Implementation for User Story 4

- [X] T027 [US4] Validate optional `autoTitle?: boolean` on `POST /v1/acp/sessions/:id/prompt` (`400 invalid_input` if non-boolean), keep manual `TITLE_MAX_CHARS` validation (`data-model.md` §1 & §6), and add `POST /v1/acp/sessions/:id/title/regenerate` (`contracts/gateway-titles-api.md` §B.2) wired to `SessionManager.regenerateTitle()` in `apps/speckit-acp/src/server.ts` and `apps/speckit-acp/src/sessions.ts` (depends on T025)
- [X] T028 [P] [US4] Add `loadAutoTitleEnabled()` and `saveAutoTitleEnabled()` (`data-model.md` §5 `AutoTitlePreference.autoTitleEnabled`, default `true`) in `apps/speckit-web/src/api.ts` (depends on T026)
- [X] T029 [P] [US4] Add optional `autoTitle?: boolean` parameter to `AcpGatewayClient.prompt()` and add `AcpGatewayClient.regenerateSessionTitle(sessionId)` in `apps/speckit-web/src/acp/gateway-client.ts` (depends on T026)
- [X] T030 [US4] Add "Automatic session titles" Astryx `Switch` row inside `apps/speckit-web/src/components/shell/settings-dialog.tsx` and thread `isAutoTitleEnabled` state from `apps/speckit-web/src/app.tsx` through `apps/speckit-web/src/components/project-page.tsx`, `apps/speckit-web/src/components/agent/agent-chat-page.tsx`, and `apps/speckit-web/src/components/agent/use-agent-chat.ts` into prompt submission (depends on T028, T029)
- [X] T031 [US4] Add `"Regenerate title"` action to `SessionActionsMenu` in `apps/speckit-web/src/components/agent/session-list.tsx` (disabled when read-only, ended, 0 turns, or regenerating) and wire `onRegenerateTitle` with in-flight tracking, `announceSessionTitle` on success, and non-blocking `useToast` fallback on error in `apps/speckit-web/src/components/shell/project-session-nav-items.tsx`, `apps/speckit-web/src/components/shell/use-sidebar-session-actions.ts`, and `apps/speckit-web/src/components/agent/use-gateway-sessions.ts` (depends on T029)

**Checkpoint**: All 4 user stories are complete, resilient, and independently verifiable.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation updates and final full-workspace verification ladder.

- [X] T032 [P] Document `SPECKIT_ACP_AUTO_TITLE`, `SPECKIT_ACP_TITLE_GEN_DELAY_MS`, and `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS` in `docs/configuration.md` and update `apps/speckit-acp/README.md` with `POST /v1/acp/sessions/:id/title/regenerate`, `autoTitle`, and the `session_title` SSE event
- [X] T033 Run the full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm --filter speckit-web exec astryx doctor --built dist`) and verify all quickstart validation criteria in `specs/006-auto-session-titles/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — `T001`–`T004` can all run in parallel.
- **Foundational (Phase 2)**: Depends on Phase 1 completion — BLOCKS all user stories. Inside Phase 2, migration (`T005`→`T006`), pure titles (`T007`→`T008`), and generator tests (`T009`) can proceed in parallel; `T010` depends on `T008` and `T009`.
- **User Story 1 (Phase 3 — MVP)**: Depends on Phase 2. Gateway (`T011`→`T013`→`T014`) and Web (`T012`→`T015`→`T016`→`T017`) tracks can run in parallel.
- **User Story 2 (Phase 4)**: Depends on Phase 3 (`T013`, `T014`) for `session.ts`/`sessions.ts` lifecycle hooks.
- **User Story 3 (Phase 5)**: Depends on Phase 3 (`T013`, `T014`) and integrates cleanly after Phase 4.
- **User Story 4 (Phase 6)**: Depends on Phase 3 (`T014`, `T017`); gateway (`T025`→`T027`) and web storage/client (`T026`→`T028`, `T029`→`T030`, `T031`) can proceed in parallel.
- **Polish (Phase 7)**: Depends on all desired user stories being complete.

### Parallel Execution Examples

```bash
# Phase 1 — Launch all 4 setup tasks in parallel (disjoint files):
T001 (apps/speckit-acp/src/config.ts)
T002 (apps/speckit-acp/src/protocol.ts)
T003 (apps/speckit-web/src/acp/types.ts)
T004 (apps/speckit-acp/test/fixtures/fake-agent.mjs)

# Phase 2 — Launch failing test suites in parallel:
T005 (apps/speckit-acp/test/registry.test.ts)
T007 (apps/speckit-acp/test/titles.test.ts)
T009 (apps/speckit-acp/test/title-generator.test.ts)

# Phase 3 (US1) — Gateway and Web tracks in parallel:
Track A (Gateway): T011 -> T013 -> T014
Track B (Web):     T012 -> T015 -> T016 -> T017

# Phase 6 (US4) — Gateway endpoint and Web controls in parallel:
Track A (Gateway): T025 -> T027
Track B (Web):     T026 -> (T028 || T029) -> (T030 || T031)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 (Setup: `T001`–`T004`)
2. Complete Phase 2 (Foundational: `T005`–`T010`)
3. Complete Phase 3 (User Story 1: `T011`–`T017`)
4. **STOP and VALIDATE**: Run `pnpm --filter speckit-acp test` and `pnpm --filter speckit-web test` to confirm non-disruptive automatic short titles work end-to-end.

### Incremental Delivery

1. **MVP (`US1`)**: Non-disruptive isolated background titles + cleaned provisional titles + live sidebar/header updates + persistence.
2. **Multi-Agent & Sandbox Parity (`US2`)**: Native ACP `session_info_update` adoption + fail-closed Docker Sandbox execution.
3. **Ownership & Greeting Refinement (`US3`)**: Strict manual-rename lock + single automatic refinement after trivial opening greetings.
4. **Controls & Resilience (`US4`)**: Opt-out Settings switch + on-demand "Regenerate title" menu action + failure/timeout/deletion hardening.
5. **Polish**: Docs + full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, `astryx doctor`).

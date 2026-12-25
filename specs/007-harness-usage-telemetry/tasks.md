---

description: "Actionable, dependency-ordered task list for Real Harness Usage & Quota Telemetry"
---

# Tasks: Real Harness Usage & Quota Telemetry

**Input**: Design documents from `/specs/007-harness-usage-telemetry/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/gateway-usage-api.md`, `quickstart.md`

**Tests**: Required per Spec Kit Studio Constitution Principle III (Test-First Verification — NON-NEGOTIABLE). Write tests first and confirm they fail before implementing each story slice.

**Organization**: Tasks are grouped by user story (`US1`–`US4`) in priority order so each story can be implemented, tested, and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`, `[US4]`) — omitted in Setup, Foundational, and Polish phases
- All descriptions reference exact repository file paths

---

## Phase 1: Setup (Shared Infrastructure & Configuration)

**Purpose**: Wire gateway configuration options and canonical usage types before foundational storage and collectors.

- [X] T001 Add `usageTimeoutMs`, `usageCacheTtlMs`, and `usageCooldownMs` env configuration (`SPECKIT_ACP_USAGE_TIMEOUT_MS`, `SPECKIT_ACP_USAGE_CACHE_TTL_MS`, `SPECKIT_ACP_USAGE_COOLDOWN_MS`) per `contracts/gateway-usage-api.md §C` in `apps/speckit-acp/src/config.ts`
- [X] T002 [P] Define canonical types and validation/clamping helpers enforcing `data-model.md` constraints for `HarnessUsageStatus`, `UsageWindow` (`UsageWindow.id`, `UsageWindow.label`, `UsageWindow.kind`, `UsageWindow.usedPercent`, `UsageWindow.displayMode`, `UsageWindow.resetsAt`, `UsageWindow.valueText`), `UsagePool` (`UsagePool.id`, `UsagePool.label`, `UsagePool.subtitle`, `UsagePool.windows`), `ExtraAllowance` (`ExtraAllowance.label`, `ExtraAllowance.value`, `ExtraAllowance.detail`, `ExtraAllowance.tone`), `LocalUsageSummary` (`LocalUsageSummary.periodLabel`, `LocalUsageSummary.sessions`, `LocalUsageSummary.inputTokens`, `LocalUsageSummary.outputTokens`, `LocalUsageSummary.totalTokens`, `LocalUsageSummary.estimatedCostUsd`, `LocalUsageSummary.topModels`), and `HarnessUsageSnapshot` (`HarnessUsageSnapshot.harnessId`, `HarnessUsageSnapshot.label`, `HarnessUsageSnapshot.shortLabel`, `HarnessUsageSnapshot.status`, `HarnessUsageSnapshot.planLabel`, `HarnessUsageSnapshot.sourceLabel`, `HarnessUsageSnapshot.fetchedAt`, `HarnessUsageSnapshot.isStale`, `HarnessUsageSnapshot.retryAfterSeconds`, `HarnessUsageSnapshot.statusMessage`, `HarnessUsageSnapshot.guidance`, `HarnessUsageSnapshot.pools`, `HarnessUsageSnapshot.extra`, `HarnessUsageSnapshot.localStats`) in `apps/speckit-acp/src/usage/types.ts`
- [X] T003 [P] Mirror `HarnessUsageSnapshot`, `UsagePool`, `UsageWindow`, `ExtraAllowance`, `LocalUsageSummary`, `HarnessUsageStatus`, and additive `harness_usage` `GatewayEventBody` union member in `apps/speckit-web/src/acp/types.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core persistence, credential redaction, bounded CLI runner, and gateway protocol exports that block all user stories.

**⚠️ CRITICAL**: Complete Phase 2 before starting any user story implementation.

- [X] T004 Write failing unit test T9 (secret redaction for Bearer tokens, Anthropic/Google API keys, headers, cookies) in `apps/speckit-acp/test/usage-providers.test.ts` and failing migration test T12 (apply `0003`, upsert/hydrate snapshot as `isStale: true`, run `0003.down.sql`) in `apps/speckit-acp/test/registry.test.ts`
- [X] T005 [P] Implement `scrubSecrets()` redactor in `apps/speckit-acp/src/usage/scrub.ts` to sanitize CLI output, error messages, and log details (`FR-011`, `SC-006`)
- [X] T006 [P] Implement bounded `shell: false` CLI runner (`runUsageCommand`) with stripped `SPECKIT_REST_*` env vars, `256 KiB` stdout / `64 KiB` stderr caps, strict timeout, and `SIGTERM` → `SIGKILL` process cleanup in `apps/speckit-acp/src/usage/exec.ts`
- [X] T007 Add `harnessUsageSnapshots` Drizzle table defining `harness_usage_snapshots.id`, `harness_usage_snapshots.status`, `harness_usage_snapshots.fetched_at`, `harness_usage_snapshots.retry_after_until`, `harness_usage_snapshots.snapshot_json`, `harness_usage_snapshots.created_at`, and `harness_usage_snapshots.updated_at` per `data-model.md §2` in `apps/speckit-acp/src/registry/schema.ts`
- [X] T008 Create reversible Drizzle migration `apps/speckit-acp/drizzle/0003_harness_usage_snapshots.sql`, rollback script `apps/speckit-acp/drizzle/0003_harness_usage_snapshots.down.sql`, and update journal/snapshot metadata under `apps/speckit-acp/drizzle/meta/`
- [X] T009 Implement `HarnessUsageStore` using parameterized explicit-column Drizzle queries (no `SELECT *`, `64 KiB` snapshot cap on `harness_usage_snapshots.snapshot_json`, marking hydrated rows `isStale: true` on reopen) in `apps/speckit-acp/src/usage/store.ts`
- [X] T010 Re-export `HarnessUsageSnapshot` types and add `{ type: "harness_usage"; usage: HarnessUsageSnapshot }` to `GatewayEventBody` in `apps/speckit-acp/src/protocol.ts`

**Checkpoint**: `pnpm --filter @speckit-rest/acp test -- test/registry.test.ts` passes T12 and `scrub.ts` passes T9. Foundation is ready.

---

## Phase 3: User Story 1 - View Real Quota & Reset Windows for the Active Harness (Priority: P1) 🎯 MVP

**Goal**: Collect and display real quota windows, reset countdowns, overflow credits, and local usage stats for **Claude Code**, **Google Antigravity (`agy`)**, and **opencode**, replacing the mock harness usage UI.

**Independent Test**: Run `agy`, `claude`, and `opencode` provider tests (`T1–T8`) and web formatting/panel tests (`T15`), then open the workspace Agent tab with any authenticated harness (or fixture) and verify real pools, `% used` vs `% left` formatting, reset countdowns, and zero mock data/badges.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST and verify they FAIL before implementing.**

- [X] T011 [P] [US1] Write failing unit tests T1–T8 covering `agy usage --json` pool grouping, conditional AI Credits (`0` hidden when quota remains / warning when exhausted / positive shown), Gemini Enterprise empty prepaid wallet, `GEMINI_API_KEY` exit code 2, Claude `claude auth status --json` + `rate_limits` / `/usage-credits` normalization, and `opencode stats` JSON & table parsing (OpenCode Go vs BYOK) in `apps/speckit-acp/test/usage-providers.test.ts`
- [X] T012 [P] [US1] Write failing unit tests T15 for `<24h` / `>=24h` reset countdowns, localized clock labels, relative freshness age, `% used` vs `% left` bar severity, and weekly-cap lockout detection in `apps/speckit-web/src/components/agent/spec-canvas.test.tsx`

### Implementation for User Story 1

- [X] T013 [P] [US1] Implement Google Antigravity collector (`collectAgyUsage`) invoking `agy usage --json` via `runUsageCommand`, grouping Gemini/Partner pools (`UsagePool.*`, `UsageWindow.*` per `data-model.md §1 & §4`), applying conditional AI Credits and empty enterprise prepaid wallet rules (`ExtraAllowance.*`), and detecting `GEMINI_API_KEY` / unauthenticated / not-installed states in `apps/speckit-acp/src/usage/providers/agy.ts`
- [X] T014 [P] [US1] Implement Claude Code collector (`collectClaudeUsage`) and passive `rate_limits` normalizer (`normalizeClaudeRateLimits`) using `claude auth status --json` and `data-model.md §1 & §4` (`UsageWindow.*`, `ExtraAllowance.*` for `/usage-credits`, `HarnessUsageSnapshot.planLabel` & `HarnessUsageSnapshot.status`) in `apps/speckit-acp/src/usage/providers/claude.ts`
- [X] T015 [P] [US1] Implement opencode collector (`collectOpencodeUsage`) invoking `opencode stats --days 7 --models 5` (JSON with deterministic text fallback) populating `LocalUsageSummary` (`LocalUsageSummary.*` per `data-model.md §1 & §4`) plus OpenCode Go pools or BYOK route `ExtraAllowance` in `apps/speckit-acp/src/usage/providers/opencode.ts`
- [X] T016 [US1] Implement core `HarnessUsageService` (`listUsage`, `getUsage`, provider dispatch by normalized harness brand, persistence via `HarnessUsageStore`, structured logging without secrets) in `apps/speckit-acp/src/usage/service.ts`
- [X] T017 [US1] Wire `HarnessUsageService` into `GatewayDeps` / `buildGateway` and mount `GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId` per `contracts/gateway-usage-api.md §A` (with `agentId` validation and `404 agent_not_found`) in `apps/speckit-acp/src/server.ts`
- [X] T018 [P] [US1] Add `getHarnessUsage(options?: { refresh?: boolean })` and `getAgentUsage(agentId: string, options?: { refresh?: boolean })` to `AcpGatewayClient` in `apps/speckit-web/src/acp/gateway-client.ts`
- [X] T019 [P] [US1] Create pure display/metric helpers (`formatUsageWindowValue`, `getUsageBarMetrics`, `formatResetCountdown`, `formatResetClock`, `formatRelativeUpdated`, `hasWeeklyCapReached`, `resolveDefaultHarnessId`) in `apps/speckit-web/src/components/agent/canvas/harness-usage-format.ts`
- [X] T020 [US1] Create `useHarnessUsage` hook loading real snapshots from `AcpGatewayClient` and exposing single-harness refresh state in `apps/speckit-web/src/components/agent/canvas/use-harness-usage.ts`
- [X] T021 [US1] Update `HarnessUsageSection` to render real `HarnessUsageSnapshot` pools, reset countdowns + localized clock labels, weekly-cap warning, conditional `ExtraAllowance` (with `tone` emphasis), and `LocalUsageSummary` (`MetadataList`) without mock hints in `apps/speckit-web/src/components/agent/canvas/harness-usage-section.tsx`
- [X] T022 [US1] Wire `gateway` from `AgentChatPage` → `SpecCanvas` → `ProjectAgentPanel` (`useHarnessUsage`) and remove mock usage state/resets in `apps/speckit-web/src/components/agent/agent-chat-page.tsx`, `apps/speckit-web/src/components/agent/spec-canvas.tsx`, and `apps/speckit-web/src/components/agent/canvas/project-agent-panel.tsx`

**Checkpoint**: User Story 1 MVP works end-to-end — real quota/usage telemetry renders for `claude`, `agy`, and `opencode` with passing gateway and web tests.

---

## Phase 4: User Story 2 - Switch Across All Studio-Supported Harnesses & Scale Beyond Three (Priority: P2)

**Goal**: Keep the right sidebar and Harness usage always visible/clickable (before and after session creation), show every Studio-supported harness with its real SVG logo (or neutral fallback), and auto-adapt the switcher cleanly at 4+ harnesses (`SC-005`).

**Independent Test**: Render `HarnessUsageSection` and `ProjectAgentPanel` with no active session, with 3 harnesses, with 4 harnesses, and with 8 harnesses (including a custom unsupported harness), verifying segmented tabs at `<= 3`, searchable `Selector` at `4+` (`hasSearch` at `7+`), **Active** badge tracking, and zero clipped labels at `300px`.

### Tests for User Story 2 ⚠️

- [X] T023 [P] [US2] Write failing UI tests T16 & T18 verifying always-visible sidebar without active session, `SegmentedControl` at 3 harnesses, adaptive `Selector` at 4 harnesses, `hasSearch` enabled at 7+ harnesses, active-session badge tracking, and neutral fallback icon + unsupported message for custom harnesses in `apps/speckit-web/src/components/agent/spec-canvas.test.tsx`

### Implementation for User Story 2

- [X] T024 [US2] Return `status: "unsupported"` snapshots (with `HarnessUsageSnapshot.harnessId`, `HarnessUsageSnapshot.label`, `HarnessUsageSnapshot.shortLabel`, and clear `statusMessage` per `data-model.md §1`) for unrecognized custom `AgentSpec` entries in `apps/speckit-acp/src/usage/service.ts`
- [X] T025 [US2] Implement adaptive switcher (`<= 3` Astryx `SegmentedControl`, `>= 4` Astryx `Selector` with `startIcon={<HarnessLogo ... />}`, custom `renderOption` with logo + label + **Active** badge, and `hasSearch={harnesses.length > 6}`) in `apps/speckit-web/src/components/agent/canvas/harness-usage-section.tsx`
- [X] T026 [US2] Ensure `ProjectAgentPanel` and `HarnessUsageSection` preserve user-selected harness while tracking active session switches when unpinned, and remain visible/clickable when `session === null` in `apps/speckit-web/src/components/agent/canvas/harness-usage-section.tsx` and `apps/speckit-web/src/components/agent/canvas/project-agent-panel.tsx`

**Checkpoint**: User Stories 1 and 2 both pass independently across 1–8+ harnesses with zero pre-session gating.

---

## Phase 5: User Story 3 - Safe On-Demand Refresh, Coalescing, Backoff & Live Passive Telemetry (Priority: P2)

**Goal**: Protect upstream providers from rate limits via TTL caching, in-flight request coalescing (`10` rapid clicks → `1` lookup), per-harness cooldowns & `retry_after_until` backoff, stale-while-error preservation, and automatic live updates from active ACP sessions (`harness_usage` SSE event).

**Independent Test**: Run `usage-service.test.ts` (`T10–T11`) and `gateway.test.ts` (`T14`) verifying 10 concurrent refreshes invoke the collector once, timeout/rate-limit preserves prior pools with `isStale: true`, and a live `fake-agent.mjs` turn emitting `rate_limits` broadcasts SSE `harness_usage` and updates the cached/persisted Claude snapshot without polling.

### Tests for User Story 3 ⚠️

- [X] T027 [P] [US3] Write failing service tests T10 & T11 for in-flight coalescing (10 concurrent refreshes → 1 lookup), TTL cache hits, manual refresh cooldown (15 s default / 60 s Claude), `retryAfterSeconds` / `retry_after_until` backoff, timeout child-process cleanup, and stale-while-error pool preservation in `apps/speckit-acp/test/usage-service.test.ts`
- [X] T028 [P] [US3] Extend `apps/speckit-acp/test/fixtures/fake-agent.mjs` with an opt-in mode that emits ACP `usage_update` carrying `rate_limits` metadata, and write failing integration test T14 (live session emits `harness_usage` SSE event and updates `GET /v1/acp/usage/claude`) in `apps/speckit-acp/test/gateway.test.ts`

### Implementation for User Story 3

- [X] T029 [US3] Implement per-harness in-flight promise deduplication, freshness TTL, manual refresh cooldowns, `retry_after_until` backoff persistence, stale-while-error pool retention, and `recordPassiveTelemetry()` in `apps/speckit-acp/src/usage/service.ts`
- [X] T030 [US3] Intercept incoming ACP `usage_update` / prompt response `_meta` `rate_limits` payloads in `AgentSession` and invoke optional `onHarnessUsageTelemetry` callback (emitting `{ type: "harness_usage", usage }` when normalized) in `apps/speckit-acp/src/session.ts`
- [X] T031 [US3] Connect `SessionManager` passive usage callback to `HarnessUsageService.recordPassiveTelemetry()` and wire gateway `onClose` cleanup of any in-flight usage lookups in `apps/speckit-acp/src/sessions.ts` and `apps/speckit-acp/src/server.ts`
- [X] T032 [P] [US3] Add `announceHarnessUsage` / `onHarnessUsageAnnounced` lightweight event bus in `apps/speckit-web/src/components/agent/active-session-pointer.ts`
- [X] T033 [US3] Handle incoming SSE `harness_usage` events in `apps/speckit-web/src/acp/use-agent-session.ts` and subscribe in `apps/speckit-web/src/components/agent/canvas/use-harness-usage.ts` so live turns update the usage card immediately without extra polling
- [X] T034 [US3] Display real relative freshness timestamp with exact `fetchedAt` tooltip, `Stale` badge when `isStale === true`, non-blocking refresh spinner preserving last-known pools, and `retryAfterSeconds` backoff guidance in `apps/speckit-web/src/components/agent/canvas/harness-usage-section.tsx`

**Checkpoint**: Rapid refresh coalescing (`SC-003`), restart stale hydration, and live passive Claude Code turn updates all pass deterministically.

---

## Phase 6: User Story 4 - Clear Handling of API-Key, Unauthenticated, Uninstalled, & Read-Only Modes (Priority: P3)

**Goal**: Provide honest, actionable, accessible states for `api_key`, `unauthenticated`, `not_installed`, `unsupported`, `partial` (awaiting first turn), `rate_limited`, and `error` modes — and ensure read-only tokens can inspect usage safely without leaking secrets.

**Independent Test**: Run gateway integration test `T13` (read-only token returns `200`, missing token returns `401`, unknown agent returns `404`) and web UI test `T17` verifying every degraded status renders semantic text + actionable next step with zero fake `0%` bars.

### Tests for User Story 4 ⚠️

- [X] T035 [P] [US4] Write failing gateway HTTP contract test T13 verifying `GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId?refresh=1` succeed (`200`) with a read-only token, reject missing/invalid tokens (`401`), reject malformed IDs (`400`), return `404 agent_not_found` for unknown IDs, and never leak scrubbed secrets (`SC-006`) in `apps/speckit-acp/test/gateway.test.ts`
- [X] T036 [P] [US4] Write failing web UI test T17 verifying `api_key`, `unauthenticated`, `not_installed`, `unsupported`, `partial`, `rate_limited`, and `error` (with & without stale pools) render accessible text + actionable guidance and zero misleading `0%` bars in `apps/speckit-web/src/components/agent/spec-canvas.test.tsx`

### Implementation for User Story 4

- [X] T037 [US4] Ensure `GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId` allow read-only principals, return `not_installed` with `AgentSpec.installHint` when a harness binary is unavailable, and scrub all status/error messages in `apps/speckit-acp/src/server.ts` and `apps/speckit-acp/src/usage/service.ts`
- [X] T038 [US4] Render distinct, WCAG AA accessible status cards/notices (semantic badge + icon + text + `guidance`, plus `localStats` when available in `api_key` mode and `Retry` action on `error`) for all non-ok `HarnessUsageStatus` values in `apps/speckit-web/src/components/agent/canvas/harness-usage-section.tsx`

**Checkpoint**: All 4 user stories and every degraded/auth/read-only state are independently verified.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Remove obsolete mock usage code, update documentation, verify narrow-panel visual polish, and run the full workspace quality gate.

- [X] T039 Delete obsolete mock file `apps/speckit-web/src/components/agent/canvas/mock-harness-usage.ts` and verify zero remaining references across `apps/speckit-web/src/`
- [X] T040 [P] Document `/v1/acp/usage`, `/v1/acp/usage/:agentId`, and `SPECKIT_ACP_USAGE_*` configuration variables in `apps/speckit-acp/README.md`
- [X] T041 Visually verify `HarnessUsageSection` at `300px` panel width in dark and light modes across 3 harnesses, 4+ harnesses (`Selector`), `agy` dual pools, `opencode` local stats, and degraded states (confirming zero clipping/horizontal overflow per `SC-005`) and clean up any temporary preview files
- [X] T042 Run full verification ladder (`pnpm typecheck`, `pnpm build`, `pnpm test`, and `quickstart.md` checks) across the workspace and confirm zero failures or drift

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Starts immediately. `T002` and `T003` run in parallel with `T001`.
- **Phase 2 (Foundational)**: Depends on Phase 1 (`T001`, `T002`). **Blocks all user stories.** Within Phase 2, `T005` (`scrub.ts`) and `T006` (`exec.ts`) run in parallel after `T004`; `T007` → `T008` → `T009` run sequentially for SQLite migration & store.
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2. Tests `T011` and `T012` run first in parallel; collectors `T013` (`agy`), `T014` (`claude`), `T015` (`opencode`) and web helpers `T018`, `T019` can all run in parallel before `T016` → `T017` and `T020` → `T021` → `T022`.
- **Phase 4 (US2 — P2)**: Depends on US1 (`T016`, `T021`, `T022`). Adds custom-harness `unsupported` handling and adaptive `<= 3` / `4+` switcher scaling.
- **Phase 5 (US3 — P2)**: Depends on US1 (`T016`, `T017`, `T020`, `T021`). Adds coalescing/cooldown/backoff and live SSE `harness_usage` push. Can run in parallel with US2 if working on disjoint files (`apps/speckit-acp` vs switcher UI).
- **Phase 6 (US4 — P3)**: Depends on US1 (`T017`, `T021`). Hardens read-only auth, `not_installed` / `api_key` / `unauthenticated` / `rate_limited` / `error` UX and contract tests.
- **Phase 7 (Polish)**: Depends on Phases 3–6 completion.

### Parallel Execution Examples

```bash
# Phase 2 parallel primitives (after T004 failing tests):
T005: apps/speckit-acp/src/usage/scrub.ts
T006: apps/speckit-acp/src/usage/exec.ts

# Phase 3 (US1) parallel provider collectors & web helpers (after T011, T012 failing tests):
T013: apps/speckit-acp/src/usage/providers/agy.ts
T014: apps/speckit-acp/src/usage/providers/claude.ts
T015: apps/speckit-acp/src/usage/providers/opencode.ts
T018: apps/speckit-web/src/acp/gateway-client.ts
T019: apps/speckit-web/src/components/agent/canvas/harness-usage-format.ts

# Phase 5 (US3) parallel test authoring:
T027: apps/speckit-acp/test/usage-service.test.ts
T028: apps/speckit-acp/test/fixtures/fake-agent.mjs + apps/speckit-acp/test/gateway.test.ts
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + Phase 3 / User Story 1)

1. Complete **Phase 1** (config & canonical types) and **Phase 2** (secret scrubber, bounded CLI exec, Drizzle migration `0003`, `HarnessUsageStore`).
2. Complete **Phase 3 (US1)**: real `agy`, `claude`, and `opencode` collectors, `GET /v1/acp/usage` endpoints, `AcpGatewayClient`, `useHarnessUsage`, and real `HarnessUsageSection`.
3. **STOP & VALIDATE**: Verify real quota & local stats render cleanly for all 3 built-in harnesses before layering scaling and live SSE polish.

### Incremental Delivery

1. **MVP (`US1`)**: Real telemetry replaces mock data for Claude Code, `agy`, and `opencode`.
2. **Scaling (`US2`)**: Adaptive `<= 3` segmented / `4+` searchable selector + custom harness fallback, always accessible before or after session start.
3. **Resilience & Live Sync (`US3`)**: Coalescing, rate-limit backoff, restart stale hydration, and live passive ACP `harness_usage` SSE updates.
4. **Full Auth/Error Matrix (`US4`) & Polish**: Complete degraded-state UX, read-only token contract tests, removal of `mock-harness-usage.ts`, docs, and visual/workspace gate verification.

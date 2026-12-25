# Implementation Plan: Real Harness Usage & Quota Telemetry

**Branch**: `007-harness-usage-telemetry` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/007-harness-usage-telemetry/spec.md`

## Summary

Replace the mocked **Harness usage** panel in Spec Kit Studio with real, non-consumptive quota and usage telemetry for **Claude Code**, **Google Antigravity (`agy`)**, and **opencode**, while keeping the right-hand workspace sidebar always accessible and scaling cleanly to 4+ harnesses:

- **Gateway (`apps/speckit-acp`)**:
  - Add a modular `src/usage/` subsystem (`types.ts`, `scrub.ts`, `exec.ts`, `store.ts`, `service.ts`, and per-harness collectors in `providers/agy.ts`, `providers/claude.ts`, `providers/opencode.ts`) behind `GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId` (with optional `?refresh=1`, accessible to read-only tokens).
  - **Google Antigravity (`agy`)**: Run dedicated `agy usage --json` (zero model-quota cost, `shell: false`, 8 s timeout, 256 KiB cap), normalize into Gemini & Partner pools (`% left` + reset times), show AI Credits only when balance `> 0` or baseline quota is exhausted, detect empty Gemini Enterprise prepaid wallets, and classify `GEMINI_API_KEY` mode cleanly.
  - **Claude Code (`claude`)**: Use a **passive-first** strategy — detect auth & plan tier via `claude auth status --json`, ingest live `rate_limits` and `/usage-credits` from active ACP sessions (`AgentSession` `usage_update` / prompt `_meta`) into `HarnessUsageService` + SSE `harness_usage` events, and enforce a cooldown-protected manual Refresh fallback with rate-limit backoff and zero background polling.
  - **opencode**: Run `opencode stats --days 7 --models 5` (JSON with deterministic text fallback) to populate real local token/cost/model stats alongside OpenCode Go hosted quota caps or BYOK route notices.
  - **Persistence & protection**: Persist last-known non-secret snapshots in SQLite (`harness_usage_snapshots` via reversible Drizzle migration `0003_harness_usage_snapshots.sql` / `.down.sql`, `0600` file mode), hydrate on restart as `isStale: true`, coalesce concurrent lookups per harness, scrub credentials from all errors/logs, and preserve last-known pools on transient failures.
- **Web (`apps/speckit-web`)**:
  - Add `HarnessUsageSnapshot` types and `getHarnessUsage` / `getAgentUsage` methods on `AcpGatewayClient`, plus SSE `harness_usage` handling in `useAgentSession`.
  - Delete `mock-harness-usage.ts`; extract pure countdown/severity formatters into `harness-usage-format.ts` and add `use-harness-usage.ts` to manage cached loading, single-harness manual refresh, and live session updates.
  - Upgrade `HarnessUsageSection` to render real data, stale/freshness timestamps, local stats, and all degraded states (`api_key`, `unauthenticated`, `not_installed`, `unsupported`, `rate_limited`, `partial`, `error`), keeping the sidebar always visible/interactive and auto-adapting the switcher (`<= 3` Astryx `SegmentedControl` with real SVG logos; `4+` Astryx `Selector` with `hasSearch` above 6).

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM), Node.js `>= 22` (`apps/speckit-acp`), React 19 + Vite 6 (`apps/speckit-web`)

**Primary Dependencies**: Fastify 5 + `better-sqlite3` + Drizzle ORM + `@agentclientprotocol/sdk` (`apps/speckit-acp`), `@astryxdesign/core` (`SegmentedControl`, `Selector`, `ProgressBar`, `Badge`, `Card`, `Collapsible`, `MetadataList`, `Tooltip`, `IconButton`) (`apps/speckit-web`). **No new third-party dependencies.**

**Storage**: Additive SQLite table `harness_usage_snapshots` in `apps/speckit-acp` (`<stateDir>/sessions.db`, `0700`/`0600` owner-only permissions) via reversible Drizzle migration `0003_harness_usage_snapshots.sql` + `0003_harness_usage_snapshots.down.sql`; `:memory:` automatically when `stateDir` is null in tests. Zero credentials or raw transcripts stored.

**Testing**: Vitest 5 in `apps/speckit-acp` and `apps/speckit-web`. Deterministic unit tests for all three collectors, secret scrubber, coalescing/backoff service, Drizzle `0003` up/down migration, Fastify HTTP/SSE integration tests with `fake-agent.mjs` and injected CLI runners, and web formatting/UI render tests covering `T1–T18` without live network or external accounts.

**Target Platform**: Localhost ACP gateway (`127.0.0.1:8766`) + modern desktop browser (`http://127.0.0.1:5173` / `4173`)

**Project Type**: pnpm monorepo (local ACP gateway service + React web dashboard)

**Performance Goals**: `< 500 ms` warm-cache response (`SC-001`); `< 8 s` cold manual refresh with hard timeout; `10` rapid refreshes within `5 s` coalesce to at most `1` upstream lookup per harness (`SC-003`); `0` model turns or persisted chat sessions created (`SC-004`).

**Constraints**: Strictly read-only observation (no CLI installation, config edits, or LLM turns); `shell: false` allowlisted subprocesses with stripped `SPECKIT_REST_*` env vars, `256 KiB` stdout cap, and guaranteed `SIGTERM` → `SIGKILL` cleanup; `0` credentials in responses/logs/SQLite (`SC-006`); Astryx components/tokens only with WCAG AA accessibility and zero clipping/horizontal overflow at `300px` panel width (`SC-005`).

**Scale/Scope**: 3 built-in harnesses (`claude`, `agy`, `opencode`) + arbitrary custom harnesses registered via `SPECKIT_ACP_AGENTS_FILE`; adaptive switcher supports `1–3` (segmented) and `4–50+` (searchable selector); max `64 KiB` serialized snapshot per harness row.

## Constitution Check

*GATE: Evaluated against [Spec Kit Studio Constitution](../../.specify/memory/constitution.md) v1.0.0 before Phase 0 research and re-checked after Phase 1 design.*

| Principle / Gate | Pre-Design | Post-Design | Notes |
|---|---|---|---|
| **I. Spec-First & Contract-Driven Development** | ✅ Pass | ✅ Pass | `spec.md` ratified with 4 clarifications, 14 FRs, and 6 SCs. Additive HTTP/SSE/UI contracts defined in [contracts/gateway-usage-api.md](./contracts/gateway-usage-api.md) with structured `{ error: { code, message, details? } }` envelopes and accurate status codes (`200`, `400`, `401`, `403`, `404`). (`speckit-rest` OpenAPI / `packages/client` are unaffected because agent harnesses are owned by `speckit-acp`.) |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Protected by existing loopback, `Host`, `Origin`, and bearer verification (`onRequest` hook in `server.ts`); read-only tokens allowed because usage inspection is non-mutating. All CLI probes use allowlisted commands with discrete `argv` arrays and `shell: false`, strip `SPECKIT_REST_*` tokens, validate & size-bound stdout/stderr (`256 KiB` / `64 KiB`), and scrub all credential patterns (`scrub.ts`) before persistence, logging, or HTTP response. Studio never reads raw OAuth keychains/tokens for Claude Code. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | ✅ Pass | ✅ Pass | Verification table `T1–T18` in [contracts/gateway-usage-api.md](./contracts/gateway-usage-api.md) drives red-green-refactor unit, migration, gateway integration, and web UI tests using deterministic fixtures and injected command runners (zero live network or external daemons). |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | ✅ Pass | ✅ Pass | Single additive table `harness_usage_snapshots` (`id` PK, `created_at`, `updated_at`) via `0003_harness_usage_snapshots.sql` paired with reversible `0003_harness_usage_snapshots.down.sql`. Explicit column selection and parameterized Drizzle queries only; stored inside owner-only `0700`/`0600` `sessions.db`. Zero destructive/irreversible actions introduced. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | ✅ Pass | ✅ Pass | Zero new dependencies; no premature shared package. New gateway code is partitioned into small cohesive files (`src/usage/*`, each `< 250` lines) with minimal wiring into `server.ts`, `session.ts`, and `sessions.ts`. Deletes `mock-harness-usage.ts` (zero dead mock code). Web UI reuses Astryx components (`SegmentedControl`, `Selector`, `ProgressBar`, `Badge`, `MetadataList`, `Tooltip`) and design tokens with text + semantic status indicators (never color alone). |
| **VI. Observability, Auditability & Bounded Execution** | ✅ Pass | ✅ Pass | Structured logs record `harnessId`, `status`, `cached`, `coalesced`, `durationMs`, and scrubbed error codes (never raw secrets or CLI payloads). Every subprocess enforces `8_000 ms` timeout, bounded stream buffers, and unconditional `SIGTERM` → `SIGKILL` cleanup on timeout, abort, or gateway shutdown. |

**Post-design re-check**: All gates pass with zero violations. Ready for `/speckit-tasks`.

## Project Structure

### Documentation (this feature)

```text
specs/007-harness-usage-telemetry/
├── plan.md                             # This file (/speckit-plan)
├── research.md                         # Phase 0 research decisions (R1–R8)
├── data-model.md                       # Phase 1 entities, Drizzle migration 0003, normalization rules
├── quickstart.md                       # Phase 1 runnable validation & smoke-test guide
├── contracts/
│   └── gateway-usage-api.md            # Phase 1 HTTP/SSE/UI contracts + verification table (T1–T18)
├── checklists/
│   └── requirements.md                 # Spec quality checklist (16/16 passed)
└── tasks.md                            # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── drizzle/
│   ├── 0003_harness_usage_snapshots.sql        # NEW: additive harness_usage_snapshots table
│   ├── 0003_harness_usage_snapshots.down.sql   # NEW: reversible DROP TABLE rollback
│   └── meta/                                   # CHANGED: drizzle-kit journal & snapshot entry
├── src/
│   ├── config.ts                               # CHANGED: usageTimeoutMs, usageCacheTtlMs, usageCooldownMs
│   ├── protocol.ts                             # CHANGED: re-export HarnessUsageSnapshot & add SSE `harness_usage` event
│   ├── registry/
│   │   └── schema.ts                           # CHANGED: add harnessUsageSnapshots Drizzle table
│   ├── usage/
│   │   ├── types.ts                            # NEW: canonical HarnessUsageSnapshot types & validation/clamping helpers
│   │   ├── scrub.ts                            # NEW: credential/secret redactor for errors & logs
│   │   ├── exec.ts                             # NEW: bounded shell:false CLI runner with timeout & process cleanup
│   │   ├── store.ts                            # NEW: Drizzle repository for harness_usage_snapshots (explicit columns)
│   │   ├── service.ts                          # NEW: HarnessUsageService (TTL cache, coalescing, cooldown/backoff, passive ingest)
│   │   └── providers/
│   │       ├── agy.ts                          # NEW: `agy usage --json` collector + pool grouping + Q1 credits/enterprise rules
│   │       ├── claude.ts                       # NEW: `claude auth status --json` + passive ACP rate_limits normalizer
│   │       └── opencode.ts                     # NEW: `opencode stats` JSON/table parser + Go/BYOK route normalizer
│   ├── session.ts                              # CHANGED: forward passive ACP `rate_limits` / usage metadata to callback
│   ├── sessions.ts                             # CHANGED: bridge passive usage callback from live sessions to HarnessUsageService
│   └── server.ts                               # CHANGED: mount GET /v1/acp/usage & GET /v1/acp/usage/:agentId; wire service & cleanup
└── test/
    ├── usage-providers.test.ts                 # NEW: unit tests for agy, claude, opencode parsers & secret scrubbing (T1–T9)
    ├── usage-service.test.ts                   # NEW: coalescing, TTL, cooldown, backoff, timeout cleanup, stale preservation (T10–T11)
    ├── registry.test.ts                        # CHANGED: verify 0003 migration up/down & restart snapshot hydration (T12)
    ├── gateway.test.ts                         # CHANGED: HTTP/SSE integration tests for /v1/acp/usage & live passive updates (T13–T14)
    └── fixtures/
        └── fake-agent.mjs                      # CHANGED: optional rate_limits emission on usage_update for passive telemetry tests

apps/speckit-web/
└── src/
    ├── acp/
    │   ├── types.ts                            # CHANGED: add HarnessUsageSnapshot types & `harness_usage` GatewayEventBody
    │   ├── gateway-client.ts                   # CHANGED: add getHarnessUsage() & getAgentUsage()
    │   └── use-agent-session.ts                # CHANGED: forward SSE `harness_usage` updates to listeners
    └── components/
        └── agent/
            ├── active-session-pointer.ts       # CHANGED: lightweight bus to broadcast live `harness_usage` updates
            ├── agent-chat-page.tsx             # CHANGED: pass `gateway` + `agents` listing into SpecCanvas
            ├── spec-canvas.tsx                 # CHANGED: pass `gateway` + `agents` down to ProjectAgentPanel
            ├── spec-canvas.test.tsx            # CHANGED: replace mock usage tests with real usage/degraded/4+-harness tests (T15–T18)
            └── canvas/
                ├── mock-harness-usage.ts       # REMOVED: replaced by real gateway telemetry + harness-usage-format.ts
                ├── harness-usage-format.ts     # NEW: pure countdown (`<24h` / `>=24h`), local reset clock, severity, relative age helpers
                ├── use-harness-usage.ts        # NEW: hook fetching cached usage, single-harness refresh, live SSE sync
                ├── harness-usage-section.tsx   # CHANGED: real snapshot rendering, adaptive `<=3` SegmentedControl / `4+` Selector, all degraded states
                └── project-agent-panel.tsx     # CHANGED: wire real useHarnessUsage hook into HarnessUsageSection
```

**Structure Decision**: Keep all backend usage collection, coalescing, credential redaction, and SQLite persistence inside a cohesive `apps/speckit-acp/src/usage/` feature directory (matching `src/registry/` and `src/sandbox/`), and keep all UI formatting, fetching, and adaptive rendering inside `apps/speckit-web/src/components/agent/canvas/` without introducing new workspace packages or third-party dependencies.

## Complexity Tracking

No constitution violations — table not required.

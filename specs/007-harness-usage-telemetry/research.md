# Phase 0 Research: Real Harness Usage & Quota Telemetry

**Feature**: `007-harness-usage-telemetry` | **Date**: 2026-12-02

## R1. Where Harness Usage Collection & Caching Lives

- **Decision**: Implement harness usage collection, normalization, caching, coalescing, and persistence inside `apps/speckit-acp` behind loopback-only REST endpoints (`GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId`), mirroring `/v1/acp/agents` and `/v1/acp/sandbox`.
- **Rationale**:
  - `apps/speckit-acp` already owns the agent registry (`DEFAULT_AGENTS` + `SPECKIT_ACP_AGENTS_FILE`), availability probing (`AgentAvailabilityCache`), live ACP sessions (`AgentSession` / `SessionManager`), and owner-only SQLite persistence (`<stateDir>/sessions.db`).
  - Keeping all subprocess execution, passive ACP telemetry ingestion, and credential scrubbing inside `speckit-acp` satisfies Constitution Principle II (no browser-side credential handling, loopback + `Host` + `Origin` + bearer auth enforcement) and avoids adding cross-service hops to `speckit-rest`.
  - Read-only tokens (`canWrite === false`) are allowed to read usage endpoints (`FR-013`, User Story 4.4), since inspecting quota never mutates project files or launches agent turns.
- **Alternatives considered**:
  - Hosting in `apps/speckit-rest`: rejected because `speckit-rest` does not own ACP agent definitions or live ACP session streams needed for Claude Code's passive `rate_limits` ingestion.
  - Direct browser-to-provider fetches: rejected due to CORS, credential exposure risk (violates Principle II), and lack of CLI access (`agy usage`, `opencode stats`).

## R2. Google Antigravity (`agy`) Real Telemetry Source

- **Decision**: Invoke `agy usage --json` (using the allowlisted binary resolved from the `agy` `AgentSpec.command`, `shell: false`, stripped `SPECKIT_REST_*` env vars, 8 s timeout, 256 KiB output cap) as the primary non-interactive, zero-quota-cost collector.
- **Rationale**:
  - Verified locally against `agy` v1.5.22 (`agy usage --help`): `agy` ships a first-class `agy usage [--json | --output-format text|json|stream-json]` subcommand that reports account quota usage without starting a conversation turn or spending model quota.
  - Structured JSON output (`groups`/`buckets` with `remainingFraction` in `[0, 1]` and UTC ISO `resetTime`, plus optional AI Credits and Gemini Enterprise wallet metadata) allows deterministic grouping into **Gemini Models** and **Partner Models** pools (`displayMode: "remaining"` -> `% left`).
  - Matches Clarification Q1: show Google AI Credits only when balance `> 0` or a baseline pool is exhausted (`remainingFraction === 0`), surface explicit `"Organization prepaid wallet is empty"` notice for Gemini Enterprise accounts, and classify `GEMINI_API_KEY` mode (exit code `2` or explicit API-key message) as `status: "api_key"` directing the user to Google AI Studio.
- **Alternatives considered**:
  - Running `agy -p "/usage" --output-format json`: rejected as primary because `agy usage --json` is faster, dedicated, and avoids print-mode prompt parsing edge cases (kept only as a documented legacy note if an older `agy` binary reports `unknown command`).
  - Scraping internal Language Server RPC endpoints: rejected as brittle, undocumented, and violating security boundaries.

## R3. Claude Code Real Telemetry Strategy (Passive-First + Manual Refresh Fallback)

- **Decision**: Use a two-layer **passive-first** strategy for Claude Code (`claude` v2.1.331 + `claude-agent-acp`):
  1. **Auth & tier inspection (local, zero external rate limits)**: Run `claude auth status --json` (`shell: false`, 5 s timeout) to detect `not_installed`, `unauthenticated` (`loggedIn: false`), `api_key` (`authMethod: "apiKey"` or `ANTHROPIC_API_KEY`), or Claude.ai subscription (`authMethod: "claudeai"` + `subscriptionType` such as Pro / Max / Team / Enterprise).
  2. **Passive live telemetry ingestion**: Inspect incoming ACP `session/update` (`usage_update`) and `session/prompt` response `_meta` payloads on live Claude Code sessions in `AgentSession` for `rate_limits` (`five_hour`, `seven_day`, model-specific weekly windows such as `seven_day_sonnet` / `weekly_sonnet`, and `extra_usage` / `usage_credits` spend limits). Ingest and persist immediately without making any external request.
  3. **Cooldown-protected manual Refresh fallback (`?refresh=1`)**: Enforce a minimum 60 s cooldown per manual refresh (and honor `Retry-After` / exponential backoff on rate limits). Re-check `claude auth status --json`, merge any newly captured passive/local telemetry, and if an optional configured local status/usage provider returns quota windows, normalize them; if no subscription windows have arrived yet, return `status: "partial"` with the real subscription tier and clear guidance (`"Quota windows update automatically after your first Claude Code turn"`).
- **Rationale**:
  - 2026 Claude Code changelogs (`v2.1.80` `rate_limits`, `v2.1.144` `/usage-credits`) moved subscription quota reporting into native turn telemetry specifically because aggressive external polling of `/api/oauth/usage` causes HTTP `429` rate limits across tools.
  - `claude auth status --json` (verified on installed `2.1.331`) gives instant, reliable auth/tier truth with zero secret exposure and zero provider quota pressure.
- **Alternatives considered**:
  - Direct background polling of Anthropic's `/api/oauth/usage` by reading macOS Keychain / `~/.claude/.credentials.json`: rejected because reading raw OAuth access tokens into Studio violates least-privilege security posture (Principle II) and triggers `429` rate-limit errors.
  - Spawning `claude -p "/usage"` on every refresh: rejected because `-p` invocations risk consuming session overhead or hanging in non-TTY mode.

## R4. opencode Real Telemetry Source

- **Decision**: Invoke `opencode stats --days 7 --models 5` (trying `--json` first and falling back cleanly to a deterministic text/table parser if `--json` is rejected by the installed version; `shell: false`, 8 s timeout, 256 KiB cap) to populate `localStats` (7-day tokens, estimated cost, sessions, top models), combined with OpenCode Go / BYOK route detection.
- **Rationale**:
  - OpenCode 2's `opencode stats` reads strictly from OpenCode's local SQLite/stats store — zero network calls, zero model quota spent, works identically for hosted OpenCode Go, Go Teams, free tier, and BYOK setups.
  - When hosted OpenCode Go quota fields are present (or reported via session/stats telemetry), normalize them into `pools` (`5h`, `weekly`, `monthly`) and `extraAllowance` (Extra Usage credit fallback); when using BYOK custom provider keys, clearly populate `extraAllowance` (`"Gateway route": "BYOK / Local"` — `"Custom provider keys bypass OpenCode Go caps"`) alongside real `localStats`.
- **Alternatives considered**:
  - Direct SQLite reads against `~/.local/share/opencode/...`: rejected because internal opencode DB schemas change across major upgrades (`v1` -> `v2`), whereas `opencode stats` is the supported CLI interface.

## R5. Persistence & Owner-Only Storage

- **Decision**: Persist each harness's latest non-secret `HarnessUsageSnapshot` in `apps/speckit-acp`'s existing SQLite database (`<stateDir>/sessions.db`) via a new `harness_usage_snapshots` table added in reversible Drizzle migration `0003_harness_usage_snapshots.sql` / `0003_harness_usage_snapshots.down.sql`.
- **Rationale**:
  - `openRegistryDatabase()` already guarantees `0700` directory / `0600` file permissions (including WAL/SHM sidecars), WAL concurrency, forward-version protection (`assertNotNewer`), and zero-config `:memory:` mode in Vitest tests (`stateDir = null`).
  - Matches Constitution Principle IV (single-column primary key `id`, `created_at` / `updated_at`, explicit column selection, parameterized Drizzle queries, reversible `.down.sql`).
  - On gateway startup, persisted rows hydrate immediately with `isStale: true` until refreshed or updated by a live turn (Clarification Q4).
- **Alternatives considered**:
  - Separate JSON file `<stateDir>/harness-usage.json`: rejected because SQLite + Drizzle is already set up with atomic writes, locking, and migration test coverage in `apps/speckit-acp/test/registry.test.ts`.

## R6. Caching, Request Coalescing & Rate-Limit Backoff

- **Decision**: Implement `HarnessUsageService` with:
  - Per-harness in-memory freshness TTL (`DEFAULT_USAGE_CACHE_TTL_MS = 60_000`, env `SPECKIT_ACP_USAGE_CACHE_TTL_MS`).
  - Per-harness `inFlight: Map<string, Promise<HarnessUsageSnapshot>>` deduplication so concurrent requests (`GET /v1/acp/usage` or rapid manual Refresh clicks) share a single subprocess/lookup (`SC-003`).
  - Per-harness manual refresh cooldown (`15_000 ms` default; `60_000 ms` for Claude Code manual fallback) and persisted `retry_after_until` timestamp for exponential backoff when an upstream provider signals rate limiting (`429` / `retry-after`).
  - Stale-while-error preservation: if a refresh fails, times out, or hits rate-limit backoff, preserve the previous known `pools`, `extraAllowance`, and `localStats` while setting `isStale: true`, `status: "rate_limited" | "error"`, and a scrubbed `statusMessage`.
- **Rationale**: Directly enforces `FR-009`, `FR-010`, and `SC-003` (10 rapid clicks -> at most 1 upstream lookup).
- **Alternatives considered**:
  - Client-only debounce: insufficient when multiple browser tabs or panels are open simultaneously.

## R7. Credential & Output Redaction Boundary

- **Decision**: Introduce a dedicated `src/usage/scrub.ts` redactor applied to all raw CLI stderr/stdout snippets, error messages, and status guidance before logging, persisting, or returning to the browser; strictly validate and clamp all parsed numbers (`usedPercent` in `[0, 100]`, ISO date validation, bounded string lengths and array counts).
- **Rationale**: Satisfies Constitution Principle II and `FR-011` / `SC-006` (zero tokens, `Bearer ...`, `sk-ant-...`, `AIza...`, API keys, or raw HTML error bodies ever leave the gateway).
- **Alternatives considered**:
  - Passing raw CLI stderr directly to UI error banners: rejected as a credential-leak and UX hazard.

## R8. Frontend Scaling & Astryx Component Mapping

- **Decision**:
  - Delete `apps/speckit-web/src/components/agent/canvas/mock-harness-usage.ts` and move pure display/metric formatting helpers into `apps/speckit-web/src/components/agent/canvas/harness-usage-format.ts`.
  - Add `apps/speckit-web/src/components/agent/canvas/use-harness-usage.ts` to fetch `GET /v1/acp/usage` on mount (always accessible, never gated on active session per Clarification Q2), trigger single-harness `GET /v1/acp/usage/:agentId?refresh=1` on manual Refresh, and re-sync when a live chat turn ends (`onTurnFinished` / SSE `harness_usage` event).
  - In `HarnessUsageSection`:
    - Render `<SegmentedControl layout="fill">` with `<HarnessLogo size="xsm" />` when `items.length <= 3`.
    - Automatically switch to `<Selector size="sm" variant="secondary" startIcon={<HarnessLogo ... />} hasSearch={items.length > 6}>` with logo + label + Active indicator in `renderOption` when `items.length >= 4` (`FR-007`, `SC-005`).
    - Render semantic Astryx `ProgressBar`, `Badge`, `Banner` / inline warning `HStack`, `MetadataList` (for `localStats`), `Tooltip` (for exact `fetchedAt` timestamp), and `EmptyState` / concise status cards for `api_key`, `unauthenticated`, `not_installed`, `unsupported`, `rate_limited`, and awaiting-first-turn states — using Astryx tokens only (zero hardcoded hex/px).
- **Rationale**: Keeps the narrow `300–360px` workspace sidebar legible at any harness count while remaining 100% consistent with Astryx design system rules and WCAG AA accessibility (`FR-012`).
- **Alternatives considered**:
  - Always using `Selector`: slightly slower to switch when only the 3 built-in harnesses are present; adaptive `<= 3` segmented / `4+` selector gives the best of both worlds.

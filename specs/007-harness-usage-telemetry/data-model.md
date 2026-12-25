# Phase 1 Data Model: Real Harness Usage & Quota Telemetry

**Feature**: `007-harness-usage-telemetry` | **Date**: 2026-12-02

## 1. Domain Entities (Wire & Gateway Types)

Shared shape emitted by `apps/speckit-acp` (`src/usage/types.ts`) and consumed by `apps/speckit-web` (`src/acp/types.ts`).

### `HarnessUsageStatus`

```ts
export type HarnessUsageStatus =
  | "ok"              // Real quota pools and/or local stats available
  | "partial"         // Authenticated/tier known, awaiting first turn or some fields omitted
  | "api_key"         // Raw API key active; consumer subscription caps do not apply
  | "unauthenticated" // CLI installed, user not signed in or missing usage permission
  | "not_installed"   // Harness CLI binary not found on PATH
  | "unsupported"     // Custom/unrecognized harness with no built-in usage provider
  | "rate_limited"    // Upstream provider asked to back off; last-known data preserved if present
  | "error";          // Timeout or parse/execution failure; last-known data preserved if present
```

### `UsageWindow`

| Field | Type | Validation / Rules |
|---|---|---|
| `id` | `string` | Non-empty stable slug (max 64 chars), unique within pool |
| `label` | `string` | Display label (e.g. `"Current session (5h)"`, `"5-hour rolling pool"`), max 120 chars |
| `kind` | `"5h" \| "weekly" \| "monthly" \| "model" \| "credits"` | Semantic window category; `weekly` drives weekly-cap lockout detection |
| `usedPercent` | `number` | Integer clamped to `[0, 100]` (`Math.round(Math.max(0, Math.min(100, raw)))`) |
| `displayMode` | `"used" \| "remaining"` | `"used"` for Claude Code & opencode caps (`38% used`); `"remaining"` for `agy` (`72% left`) |
| `resetsAt` | `string \| null` | Optional ISO-8601 UTC timestamp; client derives relative countdown (`in 2h 44m`, `in 3d 13h`) and local clock label (`Today 10:45 PM`, `Mon 9:00 AM`) |
| `valueText` | `string \| undefined` | Optional formatted override (e.g. `"$14.60 / $20.00"`); max 64 chars |

### `UsagePool`

| Field | Type | Validation / Rules |
|---|---|---|
| `id` | `string` | Non-empty slug (max 64 chars), unique within snapshot |
| `label` | `string \| undefined` | Optional pool heading (e.g. `"Gemini Models"`, `"Partner Models"`), max 80 chars |
| `subtitle` | `string \| undefined` | Optional model list summary (e.g. `"Neon · Hydrogen"`, `"Claude · GPT-OSS"`), max 120 chars |
| `windows` | `UsageWindow[]` | 1–16 validated windows per pool |

### `ExtraAllowance`

| Field | Type | Validation / Rules |
|---|---|---|
| `label` | `string` | Heading (e.g. `"Usage credits"`, `"Google AI Credits"`, `"Gateway route"`, `"Organization prepaid wallet"`), max 80 chars |
| `value` | `string` | Concise amount/state (e.g. `"$4.20 / $50.00"`, `"1,250 credits"`, `"BYOK · Local"`, `"Empty"`), max 80 chars |
| `detail` | `string` | Contextual explanation (max 200 chars), scrubbed of any credentials |
| `tone` | `"neutral" \| "warning" \| "error" \| undefined` | Semantic emphasis (e.g. `"warning"` for low credits, `"error"` for empty enterprise prepaid wallet or spend limit reached) |

### `LocalUsageModelEntry` & `LocalUsageSummary`

| Field | Type | Validation / Rules |
|---|---|---|
| `periodLabel` | `string` | E.g. `"Last 7 days"` (max 64 chars) |
| `sessions` | `number \| undefined` | Non-negative integer count of sessions in period |
| `inputTokens` | `number \| undefined` | Non-negative integer |
| `outputTokens` | `number \| undefined` | Non-negative integer |
| `totalTokens` | `number \| undefined` | Non-negative integer |
| `estimatedCostUsd` | `number \| undefined` | Non-negative finite number |
| `topModels` | `{ model: string; tokens?: number; costUsd?: number }[]` | Max 5 models, sorted descending by tokens/cost |

### `HarnessUsageSnapshot`

| Field | Type | Validation / Rules |
|---|---|---|
| `harnessId` | `string` | Matches `AgentSpec.id` (`^[a-z0-9][a-z0-9-]{0,39}$`) |
| `label` | `string` | Display name from `AgentSpec.label` (e.g. `"Claude Code"`, `"Google Antigravity"`, `"opencode"`) |
| `shortLabel` | `string` | Compact switcher label (e.g. `"Claude"`, `"agy"`, `"opencode"`, else `AgentSpec.id`) |
| `status` | `HarnessUsageStatus` | Current normalized status |
| `planLabel` | `string \| null` | Optional plan/tier (e.g. `"Max 5x"`, `"Google AI Pro"`, `"OpenCode Go"`, `"API Key"`) |
| `sourceLabel` | `string \| null` | Telemetry source hint (e.g. `"/usage"`, `"agy usage"`, `"opencode stats"`) |
| `fetchedAt` | `string \| null` | ISO-8601 UTC timestamp of last successful capture (null if never captured yet) |
| `isStale` | `boolean` | `true` when loaded from disk after restart, older than freshness TTL, or preserved across a failed/rate-limited refresh |
| `retryAfterSeconds` | `number \| null` | Optional non-negative integer countdown when `status === "rate_limited"` |
| `statusMessage` | `string \| null` | Scrubbed, human-readable status headline for degraded/non-ok states (max 240 chars) |
| `guidance` | `string \| null` | Actionable next step (e.g. `"View usage in Google AI Studio"`, `"Run claude auth login"`, install hint; max 300 chars) |
| `pools` | `UsagePool[]` | 0–8 pools (never fake `0%` bars when real quota is unknown) |
| `extra` | `ExtraAllowance \| null` | Optional overflow credits, enterprise wallet notice, or BYOK/gateway summary |
| `localStats` | `LocalUsageSummary \| null` | Optional local activity aggregate (opencode stats or API-key local usage) |

## 2. Relational Persistence (`apps/speckit-acp` SQLite / Drizzle)

Follows Constitution Principle IV: single-column primary key (`id`), `created_at` / `updated_at`, explicit column selection (no `SELECT *`), parameterized queries only, owner-only `0600` file via `openRegistryDatabase`, and reversible `.down.sql` migration.

### Table: `harness_usage_snapshots`

| Column | SQL Type | Constraints | Notes |
|---|---|---|---|
| `id` | `TEXT` | `PRIMARY KEY` | Canonical `agentId` (e.g. `"claude"`, `"agy"`, `"opencode"`) |
| `status` | `TEXT` | `NOT NULL` | Last persisted `HarnessUsageStatus` |
| `fetched_at` | `TEXT` | `NULL` | ISO-8601 UTC timestamp of last successful telemetry capture |
| `retry_after_until` | `TEXT` | `NULL` | ISO-8601 UTC timestamp until which upstream lookups back off |
| `snapshot_json` | `TEXT` | `NOT NULL` | Validated, secret-scrubbed JSON serialization of `HarnessUsageSnapshot` (max `64 KiB`) |
| `created_at` | `TEXT` | `NOT NULL` | Row creation ISO-8601 UTC timestamp |
| `updated_at` | `TEXT` | `NOT NULL` | Row last update ISO-8601 UTC timestamp |

### Migration Pair (`0003_harness_usage_snapshots`)

- **Up (`apps/speckit-acp/drizzle/0003_harness_usage_snapshots.sql`)**:
  - `CREATE TABLE harness_usage_snapshots (...)` with `PRIMARY KEY (id)`.
- **Down (`apps/speckit-acp/drizzle/0003_harness_usage_snapshots.down.sql`)**:
  - `DROP TABLE IF EXISTS harness_usage_snapshots;`

## 3. State & Freshness Transitions

```text
[cold / no row]
   ├─► GET /v1/acp/usage (warm/default)
   │     ├─ agy / opencode: run coalesced collector → persist & cache (isStale: false)
   │     └─ claude (passive-first): run fast `claude auth status --json` → status="partial" ("Updates after first turn") or "api_key" / "unauthenticated" / "not_installed"
   ├─► Passive live turn telemetry (Claude / ACP rate_limits)
   │     └─► merge pools + extra → persist & cache (status: "ok", isStale: false) → emit SSE `harness_usage`
   ├─► Gateway restart
   │     └─► load persisted row from `harness_usage_snapshots` → serve immediately with `isStale: true`
   └─► Manual Refresh (`?refresh=1`)
         ├─ within cooldown or `now < retry_after_until` → return current cached snapshot without spawning subprocess
         ├─ in-flight lookup exists → await shared Promise (coalesced, 1 upstream lookup)
         ├─ collector succeeds → update cache + persist (isStale: false, clear retry_after_until)
         ├─ collector reports rate limit → set `retry_after_until`, keep previous `pools`/`extra`/`localStats`, set `status: "rate_limited"`, `isStale: true`
         └─ collector times out / fails → keep previous `pools`/`extra`/`localStats`, set `status: "error"`, `isStale: true`, scrubbed `statusMessage`
```

## 4. Harness-Specific Normalization Rules

1. **Google Antigravity (`agy`)**:
   - `usedPercent = clampPercent(100 - remainingFraction * 100)`, `displayMode = "remaining"`.
   - Group `gemini*` buckets under pool `agy-gemini` (`"Gemini Models"`) and `3p*` / Claude / GPT buckets under pool `agy-partner` (`"Partner Models"`). Unknown extra groups remain preserved under their `displayName`.
   - **AI Credits visibility (Clarification Q1)**:
     - If `prepaidWalletEmpty === true` (Gemini Enterprise): emit `extra` with `label: "Organization prepaid wallet"`, `value: "Empty"`, `detail: "Your organization's prepaid balance is insufficient. Contact your administrator to add funds."`, `tone: "error"`.
     - Else if `creditsBalance > 0`: emit `extra` with `label: "Google AI Credits"`, `value: "<formatted> credits"`, `detail: "Available for overages past baseline cap (/credits)"`, `tone: "neutral"`.
     - Else if `creditsBalance === 0` AND any baseline pool has `usedPercent >= 100` (exhausted): emit `extra` with `label: "Google AI Credits"`, `value: "0 credits"`, `detail: "Baseline quota exhausted and AI credits balance is too low to continue."`, `tone: "warning"`.
     - Else (`creditsBalance === 0` while normal quota remains): omit `extra` (no false alarm).
2. **Claude Code (`claude`)**:
   - `displayMode = "used"`, `sourceLabel = "/usage"`.
   - Map `five_hour` -> `"Current session (5h)"` (`kind: "5h"`), `seven_day` -> `"Current week (all models)"` (`kind: "weekly"`), optional `seven_day_sonnet` / `weekly_sonnet` -> `"Current week (Sonnet only)"` (`kind: "model"`), optional higher-tier weekly window -> `"Current week (<tier>)"` (`kind: "model"`).
   - Map `extra_usage` / `usage_credits` when enabled -> `extra` (`label: "Usage credits"`, `value: "$X.XX / $Y.YY"`, `tone: spendLimitReached ? "error" : "neutral"`).
3. **opencode (`opencode`)**:
   - Always populate `localStats` when `opencode stats` returns activity (`periodLabel: "Last 7 days"`).
   - When hosted OpenCode Go quota pools are present, map `5h` / `weekly` / `monthly` windows with `displayMode: "used"` and `sourceLabel: "opencode.ai/go"`.
   - When no hosted Go caps apply (BYOK / custom provider), set `sourceLabel: "opencode stats"` and `extra: { label: "Gateway route", value: "BYOK · Local", detail: "Custom provider keys bypass OpenCode Go caps." }`.

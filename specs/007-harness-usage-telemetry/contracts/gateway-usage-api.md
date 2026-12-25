# Contract: Gateway Harness Usage API, SSE & UI Behavior

**Feature**: `007-harness-usage-telemetry` | **Service**: `apps/speckit-acp` + `apps/speckit-web` | **Date**: 2026-12-02

All endpoints are served by `apps/speckit-acp` on loopback (`127.0.0.1:8766`), guarded by existing `Host`, `Origin`, and `Authorization: Bearer <token>` middleware. **Read-only tokens are permitted** (`FR-013`). All errors use the standard envelope `{ error: { code, message, details? } }`.

---

## §A. HTTP Endpoints

### 1. `GET /v1/acp/usage`

Return current usage snapshots for all harnesses registered in the gateway (in `AgentSpec` registration order).

- **Query parameters**:
  - `refresh`: optional `"1"` or `"true"`. When omitted/false, returns cached/persisted snapshots (triggering coalesced collection only for cold harnesses that support eager non-consumptive reads, i.e. `agy` and `opencode`; Claude Code remains passive-first per Clarification Q3). When `"1"`/`"true"`, requests a cooldown-protected refresh across registered harnesses.
- **Auth**: Any valid `speckit-rest` bearer token (read-only or writable).
- **Success Response (`200 OK`)**:

```json
{
  "harnesses": [
    {
      "harnessId": "claude",
      "label": "Claude Code",
      "shortLabel": "Claude",
      "status": "ok",
      "planLabel": "Max 5x",
      "sourceLabel": "/usage",
      "fetchedAt": "2026-12-02T14:20:00.000Z",
      "isStale": false,
      "retryAfterSeconds": null,
      "statusMessage": null,
      "guidance": null,
      "pools": [
        {
          "id": "claude-shared",
          "windows": [
            {
              "id": "claude-5h",
              "label": "Current session (5h)",
              "kind": "5h",
              "usedPercent": 38,
              "displayMode": "used",
              "resetsAt": "2026-12-02T17:04:00.000Z"
            }
          ]
        }
      ],
      "extra": {
        "label": "Usage credits",
        "value": "$4.20 / $50.00",
        "detail": "Monthly overflow cap (/usage-credits)",
        "tone": "neutral"
      },
      "localStats": null
    }
  ]
}
```

- **Error Responses**:
  - `401 unauthorized`: missing or invalid bearer token.
  - `403 bad_host` / `bad_origin`: non-loopback `Host` or disallowed `Origin`.

---

### 2. `GET /v1/acp/usage/:agentId`

Return the current usage snapshot for one registered harness (used by the single-harness **Refresh** button and focused lookups).

- **Path parameters**:
  - `agentId`: must match `^[a-z0-9][a-z0-9-]{0,39}$` and exist in `deps.agents`.
- **Query parameters**:
  - `refresh`: optional `"1"` or `"true"` — requests a coalesced, cooldown-protected manual refresh for `:agentId`.
- **Success Response (`200 OK`)**:

```json
{
  "usage": {
    "harnessId": "agy",
    "label": "Google Antigravity",
    "shortLabel": "agy",
    "status": "ok",
    "planLabel": "Google AI Pro",
    "sourceLabel": "agy usage",
    "fetchedAt": "2026-12-02T14:21:00.000Z",
    "isStale": false,
    "retryAfterSeconds": null,
    "statusMessage": null,
    "guidance": null,
    "pools": [],
    "extra": null,
    "localStats": null
  }
}
```

- **Error Responses**:
  - `400 invalid_input`: malformed `agentId`.
  - `401 unauthorized`: missing or invalid bearer token.
  - `404 agent_not_found`: `agentId` is not registered in the gateway.

---

## §B. Passive Live Session Telemetry & SSE Event

Additive variant on `GatewayEventBody` (`apps/speckit-acp/src/protocol.ts` and `apps/speckit-web/src/acp/types.ts`):

```ts
| { type: "harness_usage"; usage: HarnessUsageSnapshot }
```

- Emitted on an active session's SSE stream whenever passive telemetry (e.g., Claude Code `rate_limits` in `usage_update` or prompt `_meta`) produces an updated `HarnessUsageSnapshot` for that session's harness.
- The gateway simultaneously updates `HarnessUsageService`'s in-memory cache and persists the snapshot to `harness_usage_snapshots` so all open panels see the fresh data without an extra external poll.

---

## §C. Gateway Configuration & Bounds (`apps/speckit-acp/src/config.ts`)

| Env Var | Default | Purpose |
|---|---|---|
| `SPECKIT_ACP_USAGE_TIMEOUT_MS` | `8_000` | Hard per-lookup subprocess timeout (`< 10 s`, strict positive integer) |
| `SPECKIT_ACP_USAGE_CACHE_TTL_MS` | `60_000` | Freshness window before cached snapshots are considered stale |
| `SPECKIT_ACP_USAGE_COOLDOWN_MS` | `15_000` | Minimum interval between manual refreshes for non-passive harnesses (`claude` enforces `>= 60_000 ms`) |

- Subprocess output cap: `256 KiB` stdout / `64 KiB` stderr.
- Process cleanup: `SIGTERM` followed by `SIGKILL` after grace period on timeout, cancellation, or gateway shutdown.
- Secret scrubbing: all error messages, status guidance, and log details pass through `scrubSecrets()` (redacting `Bearer ...`, `sk-ant-...`, `AIza...`, `x-api-key`, `Authorization:`, `cookie:`, `token=`).

---

## §D. Web UI Contract (`apps/speckit-web`)

1. **Always visible & accessible**: Right sidebar (`SpecCanvas`) and `HarnessUsageSection` stay visible and interactive before and after session creation (`FR-007`).
2. **Adaptive harness switcher (`FR-007`, `SC-005`)**:
   - `<= 3` harnesses: Astryx `<SegmentedControl size="sm" layout="fill">` with `<HarnessLogo size="xsm" />` per item.
   - `>= 4` harnesses: Astryx `<Selector size="sm" variant="secondary">` with `startIcon={<HarnessLogo size="xsm" />}`, custom `renderOption` showing logo + label + Active badge, and `hasSearch={harnesses.length > 6}`.
3. **Active session tracking (`FR-008`)**: Defaults to the active session's harness (badged **Active**) and tracks session switches unless the user manually picks another harness.
4. **Freshness & stale indicators (`FR-010`)**: Shows relative age (`Just now`, `2m ago`, etc.) with exact localized timestamp tooltip; shows a clear `Stale` badge when `snapshot.isStale` is true; keeps previous pools visible while refreshing or after transient error/rate-limit.
5. **Degraded & non-ok states (`FR-002`, `FR-012`)**:
   - `api_key`: clear info notice explaining subscription caps do not apply + provider console guidance, plus `localStats` if available.
   - `unauthenticated` / `not_installed` / `unsupported`: clear status badge + actionable CLI/install guidance, zero fake `0%` bars.
   - `partial` (e.g. Claude Code before first turn): shows real plan label + `"Quota windows update automatically after your first turn"` + manual Refresh button.
   - `rate_limited`: warning notice with `retryAfterSeconds` guidance while preserving last known pools.
   - `error`: concise scrubbed error notice with manual Retry button while preserving last known pools.
6. **No mock chrome on Harness usage**: Removes `"Simulate telemetry refresh"` tooltip and mock data generator (`mock-harness-usage.ts`); manual Refresh button calls `GET /v1/acp/usage/:agentId?refresh=1`.

---

## §E. Verification Case Table (Drives TDD Implementation)

| ID | Scope | Scenario | Expected Result |
|---|---|---|---|
| T1 | Unit (`agy`) | `agy usage --json` returns Gemini + Partner pools with `remainingFraction` & `resetTime` | Normalized into 2 pools (`displayMode: "remaining"`), exact `% left` clamped `[0, 100]`, UTC `resetsAt` preserved |
| T2 | Unit (`agy`) | `agy` returns `creditsBalance: 0` with remaining quota vs exhausted quota vs positive balance | Hidden when `0` & quota remains; warning shown when `0` & quota exhausted; neutral balance shown when `> 0` |
| T3 | Unit (`agy`) | `agy` reports Gemini Enterprise empty prepaid wallet | `extra.tone === "error"` with administrator funds notice |
| T4 | Unit (`agy`) | `agy` exits with code 2 / `GEMINI_API_KEY` message | `status: "api_key"`, zero pools, Google AI Studio guidance |
| T5 | Unit (`claude`) | `claude auth status --json` returns `claudeai` Max subscription before any turn | `status: "partial"`, `planLabel: "Max"`, awaiting-first-turn message, zero fake `0%` bars |
| T6 | Unit (`claude`) | Passive ACP telemetry delivers `rate_limits` (`five_hour`, `seven_day`, `weekly_sonnet`, `extra_usage`) | `status: "ok"`, `displayMode: "used"`, all windows + `/usage-credits` normalized and persisted |
| T7 | Unit (`claude`) | `claude auth status --json` reports `apiKey` or `loggedIn: false` | `status: "api_key"` (Anthropic Console guidance) or `status: "unauthenticated"` (`claude auth login`) |
| T8 | Unit (`opencode`) | `opencode stats` returns JSON or table output (BYOK vs OpenCode Go) | `localStats` populated (tokens, cost, top models); BYOK route note shown when hosted caps absent; Go pools shown when present |
| T9 | Unit (`scrub`) | CLI error output contains `Bearer eyJ...`, `sk-ant-api03-...`, `AIzaSy...` | All credential patterns redacted to `[REDACTED]` before logging or returning (`SC-006`) |
| T10 | Unit (`service`) | 10 concurrent refreshes for same harness within cooldown window | Exactly 1 subprocess invocation (`SC-003`), shared result returned to all callers |
| T11 | Unit (`service`) | Upstream rate-limit (`429` / `Retry-After`) or timeout (`> timeoutMs`) with prior snapshot | Child process killed cleanly, prior `pools` preserved, `isStale: true`, `status: "rate_limited" \| "error"`, backoff enforced |
| T12 | DB (`registry`) | Apply migration `0003` up, upsert snapshot, reopen DB, and run `0003.down.sql` | Persisted snapshot survives restart and loads as `isStale: true`; `.down.sql` drops table cleanly |
| T13 | Integration (`gateway`) | `GET /v1/acp/usage` and `GET /v1/acp/usage/:agentId?refresh=1` with read-only token, missing token, unknown agent | `200` for read-only token, `401` without token, `404 agent_not_found` for unknown id, `status: "unsupported"` for custom agent |
| T14 | Integration (`gateway`) | Live fake-agent session emits `usage_update` with `rate_limits` | Gateway emits SSE `harness_usage` event and `GET /v1/acp/usage/claude` immediately returns updated pools |
| T15 | Web (`format`) | Reset countdown & bar severity helpers (`<24h`, `>=24h`, `used` vs `remaining`, weekly cap) | Formats `in 2h 44m` / `in 3d 13h`, picks `warning`/`error`/`success`/`accent`, detects weekly cap lockout |
| T16 | Web (`ui`) | `HarnessUsageSection` with 3 harnesses vs 4 harnesses vs 8 harnesses | Renders `SegmentedControl` at 3; switches to `Selector` at 4; enables `hasSearch` at 7+ (`SC-005`) |
| T17 | Web (`ui`) | Render all degraded states (`api_key`, `unauthenticated`, `not_installed`, `unsupported`, `rate_limited`, `partial`, `error` with stale data) | Each renders accessible text + guidance, zero fake `0%` bars, stale badge shown when stale |
| T18 | Web (`ui`) | `ProjectAgentPanel` & `SpecCanvas` without active session vs with active session | Always visible and interactive; active session harness badged **Active**; zero mock usage text remains |

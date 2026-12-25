# Quickstart & Validation Guide: Real Harness Usage & Quota Telemetry

**Feature**: `007-harness-usage-telemetry` | **Date**: 2026-12-02

Use this guide to validate the implementation deterministically via automated tests and interactively against local CLIs (`claude`, `agy`, `opencode`).

## Prerequisites

- Node.js `>= 22`, pnpm `10+`
- Workspace dependencies installed (`pnpm install`)
- Optional for live smoke checks: any subset of `claude` (`2.1+`), `agy` (`1.5.22+`), or `opencode` (`2.x`) on `PATH`

## 1. Automated Verification (Deterministic, No Network / Live Daemons)

Run the full verification ladder covering [verification cases T1–T18](./contracts/gateway-usage-api.md#e-verification-case-table-drives-tdd-implementation):

```bash
# Gateway unit, provider parser, SQLite migration 0003 + rollback, and Fastify HTTP/SSE integration tests
pnpm --filter @speckit-rest/acp test

# Web formatting, adaptive switcher (3 vs 4+ harnesses), degraded states, and SpecCanvas tests
pnpm --filter @speckit-rest/web test

# Full workspace typecheck, build, and tests
pnpm typecheck
pnpm build
pnpm test
```

## 2. Live Local Smoke Test (Optional, Uses Real Host Harnesses)

1. Start the Studio stack (`speckit-rest`, `speckit-acp`, `speckit-web`):
   ```bash
   pnpm dev
   ```
2. Query the gateway directly with a read-only or writable `speckit-rest` bearer token (replace `<TOKEN>` with your local token):
   ```bash
   # Cached / default view across all registered harnesses
   curl -sS -H "Authorization: Bearer <TOKEN>" http://127.0.0.1:8766/v1/acp/usage | jq .

   # Single-harness manual refresh for agy
   curl -sS -H "Authorization: Bearer <TOKEN>" "http://127.0.0.1:8766/v1/acp/usage/agy?refresh=1" | jq .

   # Single-harness manual refresh for opencode
   curl -sS -H "Authorization: Bearer <TOKEN>" "http://127.0.0.1:8766/v1/acp/usage/opencode?refresh=1" | jq .
   ```
3. Verify each user journey in the web dashboard (`http://127.0.0.1:5173`):
   - **Always-visible sidebar (User Story 2)**: Open a project's Agent page *before* starting any chat session → open the right sidebar's **Agent** tab → confirm **Harness usage** is visible, clickable, and shows all Studio-supported harnesses with their real SVG logos.
   - **Real `agy` quota (User Story 1 / Q1)**: Select `agy` → verify grouped Gemini / Partner pools with `% left` and reset countdowns; confirm `0` AI Credits is hidden when normal quota remains, and API-key mode (`GEMINI_API_KEY`) renders the Google AI Studio notice cleanly.
   - **Claude Code passive-first (User Story 1 & 3 / Q3)**: Select `Claude` before running a turn → confirm real auth/plan tier and either the last persisted snapshot (marked stale) or `"Quota windows update automatically after your first turn"` with zero fake `0%` bars; run a Claude Code turn and verify the card updates automatically via SSE `harness_usage`.
   - **opencode local stats & BYOK (User Story 1)**: Select `opencode` → confirm real 7-day local usage stats (tokens, cost, top models) and BYOK or OpenCode Go quota status.
   - **Coalescing & restart persistence (User Story 3 / Q4)**: Click **Refresh** rapidly several times → confirm only one lookup runs within the cooldown window; restart `speckit-acp` and reload the browser → confirm last-known snapshots render immediately marked as stale until refreshed.
   - **4+ harnesses scaling (User Story 2)**: Add 2+ custom entries to a test `SPECKIT_ACP_AGENTS_FILE` → reload → confirm the switcher automatically switches from segmented tabs to a compact selector with logos and search filtering (`> 6` harnesses), and custom harnesses render the neutral fallback icon + `"Unsupported"` message.
   - **Visual & Astryx check**: Confirm zero clipped text or horizontal overflow at `300px` canvas panel width in both light and dark modes, and run `pnpm --filter @speckit-rest/web astryx doctor --built dist` if available.

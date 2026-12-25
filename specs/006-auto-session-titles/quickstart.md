# Quickstart & Validation Guide: Automatic Meaningful Session Sidebar Titles

**Feature**: `006-auto-session-titles`  
**Date**: 2026-12-01  
**Spec**: [spec.md](./spec.md) | **Contracts**: [gateway-titles-api.md](./contracts/gateway-titles-api.md) | **Data Model**: [data-model.md](./data-model.md)

Use this guide to validate the feature end-to-end after implementation.

---

## Prerequisites

- Node.js `>= 22` and `pnpm` installed
- Dependencies installed at workspace root (`pnpm install`)
- Optional for live smoke testing: at least one configured ACP agent (`claude-agent-acp`, `opencode`, or `agy`) available on `PATH`

---

## 1. Automated Verification Ladder

Run the full deterministic verification suite (no external network or live agent daemons required):

```bash
# 1. Typecheck entire workspace
pnpm typecheck

# 2. Build all apps and packages
pnpm build

# 3. Run gateway unit + integration tests (includes titles.test.ts, title-generator.test.ts, gateway.test.ts, registry.test.ts)
pnpm --filter speckit-acp test

# 4. Run web unit + component tests (includes settings, session menu, sidebar title sync)
pnpm --filter speckit-web test

# 5. Verify Astryx component & token compliance on built bundle
pnpm --filter speckit-web exec astryx doctor --built dist

# 6. Run full workspace test suite (including CLI drift check)
pnpm test
```

**Expected outcomes**:
- All tests pass with zero skipped assertions and zero leaked subprocesses/timers.
- `astryx doctor --built dist` reports zero errors.
- SQLite migration `0002_session_title_source.sql` applies cleanly on fresh and existing databases, and `0002_session_title_source.down.sql` cleanly reverses it in registry tests.

---

## 2. Live Local Smoke Test Scenarios

Start the Studio services in separate terminals (or via the workspace dev script):

```bash
pnpm --filter speckit-rest dev
pnpm --filter speckit-acp dev
pnpm --filter speckit-web dev
```

### Scenario A: Non-disruptive automatic title on a noisy first prompt (US1 + US2)
1. Open Studio in the browser and start a new Agent session on any registered project.
2. Send a noisy first prompt (e.g., `/speckit-specify ` followed by a multi-sentence description or pasted stack trace).
3. **Verify**:
   - The agent begins streaming immediately with no delay.
   - The sidebar immediately shows a cleaned provisional title (command/code clutter stripped, `<= 60` chars).
   - Within ~10 seconds, the sidebar item and Agent header update in place to a concise 3–7 word topic title without scrolling, stealing focus, or adding any extra message to the conversation transcript.
   - Reload the browser page (`⌘R` / `F5`): the generated short title remains intact.

### Scenario B: Trivial greeting followed by a substantive task (US3)
1. Start a new Agent session and send `"Hello"`.
2. **Verify**: The sidebar shows `"Hello"` without burning a background title call.
3. Send a substantive follow-up prompt (e.g., `"Investigate why sidebar badges flicker on reload"`).
4. **Verify**: The sidebar title refines automatically once to describe the task and remains stable on turn 3+.

### Scenario C: Manual rename precedence (US3)
1. Start a new Agent session and send a substantive prompt.
2. Immediately open the session `⋮` menu in the sidebar, click **Rename**, and save `"My custom title"`.
3. **Verify**: The sidebar stays `"My custom title"` even after the turn finishes and any delayed native/background updates settle.

### Scenario D: Settings opt-out & on-demand "Regenerate title" (US4)
1. Open **Settings** and toggle **Automatic session titles** off.
2. Start a new session and send a prompt.
3. **Verify**: The session displays the cleaned local provisional title and never triggers automatic replacement.
4. Open the session's `⋮` menu and click **Regenerate title** (including while a turn is actively streaming).
5. **Verify**: The sidebar title updates to a fresh short title without disrupting the active turn or adding transcript clutter.
6. Re-enable **Automatic session titles** in Settings.

### Scenario E: Failure resilience & sandbox boundary (US2 + US4)
1. In an automated or fault-injected test (or with `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS=50`), send a first prompt.
2. **Verify**: The active agent turn completes normally with no error banner, the session retains its cleaned local provisional title, and clicking **Regenerate title** under timeout shows a brief non-blocking toast while preserving the existing title.
3. For a sandboxed session, verify background title generation executes inside the session's running Docker sandbox and never falls back to host execution if the sandbox is stopped.

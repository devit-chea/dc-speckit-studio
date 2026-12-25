# Feature Specification: Real Harness Usage & Quota Telemetry

**Feature Branch**: `007-harness-usage-telemetry`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "let implement this harneses usage also do quick search in internet of latest changelog of each harnes."

## Clarifications

### Session 2026-12-02

- Q: How should Google Antigravity (`agy`) quota details from `agy usage` be organized and displayed in the Harness usage card? → A: Option A — Group models into pools (Gemini / Partner) with `% left` and reset times, show AI Credits only when balance > 0 or baseline quota is exhausted, and display an explicit notice when a Gemini Enterprise prepaid wallet is empty.
- Q: Should the right sidebar or Harness usage be hidden/disabled before a session exists, and which harnesses should be shown? → A: Do not hide or disable the right sidebar or Harness usage; keep it always accessible and show all harnesses supported by Studio (defaulting to the active session's harness, using segmented tabs for up to 3 harnesses and adapting to a searchable selector for 4+).
- Q: How should Studio obtain Claude Code quota when no Claude Code chat turn has run yet in the current Studio session? → A: Option A — Passive-first with cooldown-protected manual Refresh fallback: show the last saved snapshot immediately (or an "Updates after first turn" prompt if none exists), update automatically from live Claude Code turns, and allow an explicit cooldown-protected manual Refresh lookup.
- Q: Should Studio persist each harness's last known usage snapshot across gateway/app restarts, or keep cached snapshots in memory only? → A: Option A — Persist last-known non-secret usage snapshots locally (owner-only access, flagged as stale until refreshed or updated by a live turn).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - View Real Quota & Reset Windows for the Active Harness (Priority: P1)

A developer working in Spec Kit Studio opens the **Harness usage** section in the right-hand workspace sidebar (always accessible, whether or not a chat session has started) to see real, current quota consumption and reset countdowns for their coding agent harness (**Claude Code**, **Google Antigravity (`agy`)**, or **opencode**) instead of static placeholder data. The panel defaults to the active chat session's harness (marking it **Active** when a session is running), displays the harness's authentic brand mark, plan/tier label, each real usage window with progress and human-readable reset countdown plus local reset time, and any overflow/credit allowance relevant to that harness.

**Why this priority**: Accurate visibility into remaining session, weekly, and model-pool quotas prevents unexpected mid-task rate-limit interruptions—the core user value of replacing the mock harness usage UI.

**Independent Test**: Open the workspace Agent tab with an authenticated harness configured (or simulated via local test fixtures) and verify that the Harness usage card loads real quota metrics, displays the harness's native window structure and percentage convention (`% used` vs `% left`), shows reset countdowns and clock times, and never displays placeholder/mock badges or fabricated numbers.

**Acceptance Scenarios**:

1. **Given** an active **Claude Code** subscription session (Pro, Max, Team, or Enterprise), **When** the user views Harness usage, **Then** the panel shows Claude Code's plan/tier, rolling 5-hour session usage (`% used` with countdown and local reset time), 7-day weekly all-models usage, any model-specific weekly cap reported by the harness (such as Sonnet-only or higher-tier model windows), and overflow usage credits (`/usage-credits`) spend/cap when enabled.
2. **Given** an active **Google Antigravity (`agy`)** consumer subscription (Google AI Pro or Ultra), **When** the user views Harness usage, **Then** the panel groups reported models into pools (such as Gemini Models and Partner Models) with independent 5-hour rolling and 7-day weekly remaining quotas (`% left` with countdown and reset time), displays Google AI Credits only when the balance is positive or baseline plan quota is exhausted (avoiding false "out of credits" warnings while normal quota remains), and displays a distinct administrator notice if a Gemini Enterprise organization's prepaid wallet is empty.
3. **Given** an active **opencode** setup, **When** the user views Harness usage, **Then** the panel shows real local usage statistics (recent period tokens, estimated spend, and top models used) and, when signed into an OpenCode Go or Go Teams hosted subscription, any available burst/weekly/monthly quota caps and Extra Usage credit fallback status; when using BYOK/custom provider keys, it clearly indicates that provider keys bypass OpenCode Go caps while still showing local usage stats.
4. **Given** a harness hits a critical threshold (warning threshold such as >=75% used / <=25% remaining, or critical threshold such as >=90% used / <=10% remaining, or 100% weekly cap reached), **When** the user views Harness usage, **Then** the affected meter displays both semantic visual emphasis and explicit text guidance (including a clear warning when a weekly cap pauses 5-hour refreshes or an overflow spend limit is reached).

---

### User Story 2 - Switch Across All Studio-Supported Harnesses & Scale Beyond Three (Priority: P2)

A developer who uses multiple coding agent harnesses across projects can always open the right-hand workspace sidebar (without hiding or disabling controls before a session starts) to inspect quota status across every harness supported by Spec Kit Studio, and the switcher stays clean and legible whether Studio supports 3 or 8+ harnesses.

**Why this priority**: Developers frequently compare remaining quotas across harnesses before choosing which agent to start a session with, and adaptive scaling avoids label truncation in the narrow workspace sidebar as Studio adds more harnesses.

**Independent Test**: Open Harness usage both before and after starting a chat session, verify all Studio-supported harnesses are selectable with their official logos (segmented tabs for `<= 3` harnesses, automatically adapting to a compact searchable selector for `4+` harnesses), and verify no label clips or overflows horizontally at `300px` width.

**Acceptance Scenarios**:

1. **Given** the user is on the Agent landing page (no session or message created yet) or inside an active chat, **When** they open the right-hand workspace sidebar, **Then** all sidebar tabs and the Harness usage section remain visible and clickable with all Studio-supported harnesses available to inspect.
2. **Given** up to 3 Studio-supported harnesses, **When** the user views Harness usage, **Then** a compact horizontal segmented switcher displays each harness with its official brand logo and short name, defaulting to the active session's harness (marked **Active**) when a session exists.
3. **Given** 4 or more Studio-supported harnesses, **When** the user views Harness usage, **Then** the switcher automatically adapts to a compact dropdown selector showing each harness's logo, name, and active indicator (with search filtering when more than 6 harnesses exist) so labels never clip or overflow the panel.
4. **Given** a custom or unrecognized harness registered in Studio without a built-in usage provider, **When** the user selects it, **Then** it appears with a neutral fallback icon and a clear message stating that automated usage reporting is not supported for this harness yet.

---

### User Story 3 - Safe On-Demand Refresh & Rate-Limit Protection (Priority: P2)

A developer wants up-to-date usage numbers after a heavy coding turn without accidentally triggering provider rate limits or wasting model quota to check quota.

**Why this priority**: Recent harness behavior shows that aggressive background polling of provider usage endpoints triggers HTTP 429 rate-limit errors, and querying quota through interactive agent turns wastes conversation context and tokens. Safe caching, request coalescing, and non-consumptive collection are essential for reliability.

**Independent Test**: Trigger rapid consecutive refreshes and verify only one upstream lookup runs per harness within the cooldown window, the card displays an accurate "Updated X ago" timestamp, stale cached data remains visible during refresh or transient failure, and checking usage consumes zero chat turns.

**Acceptance Scenarios**:

1. **Given** usage data was fetched recently (within a short freshness window), **When** the user opens or switches back to the panel, **Then** cached usage displays immediately with its true relative freshness timestamp (such as "Just now" or "2m ago") without issuing redundant upstream checks.
2. **Given** the user clicks the **Refresh** action, **When** an update is requested, **Then** the panel fetches fresh telemetry for the selected harness (coalescing concurrent clicks into a single check), shows a non-blocking loading indicator while preserving the last known values, and updates the timestamp on completion.
3. **Given** a live session for the harness emits fresh usage or rate-limit telemetry during a turn, **When** the turn completes, **Then** the Harness usage panel reflects the updated metrics automatically without requiring an extra external poll.
4. **Given** an upstream provider temporarily rate-limits usage queries, **When** a refresh is attempted, **Then** Studio backs off automatically, keeps the last known snapshot visible with a clear stale/rate-limited notice and retry-after guidance, and never enters a tight retry loop.

---

### User Story 4 - Clear Handling of API-Key, Unauthenticated, Uninstalled, & Read-Only Modes (Priority: P3)

A developer running a harness via a raw API key, without being signed in, without the harness CLI installed, or while viewing Studio in read-only mode gets an honest, actionable explanation instead of a perpetual spinner, blank card, or raw error stack.

**Why this priority**: Real developer setups vary widely (raw `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`, BYOK opencode, logged-out CLI, or missing binary), and recent 2026 harness updates explicitly reject subscription quota queries when a raw API key is active.

**Independent Test**: Run each harness in API-key mode, logged-out mode, and not-installed mode (via test fixtures) and verify each renders a distinct, human-readable status with a concrete next step (such as where to check billing or how to sign in/install) and leaks no secrets.

**Acceptance Scenarios**:

1. **Given** a harness is authenticated with a raw pay-as-you-go API key (such as `GEMINI_API_KEY` for `agy` or `ANTHROPIC_API_KEY` for Claude Code) rather than a subscription account, **When** the user views Harness usage, **Then** the card clearly states that subscription quota windows do not apply in API-key mode and directs the user to the provider's console (e.g., Google AI Studio or Anthropic Console) while still displaying any locally available session/cost metrics.
2. **Given** a harness CLI is not installed on the host, **When** the user views its usage tab, **Then** the card shows a clear "Not installed" state with the harness's install guidance rather than an error crash.
3. **Given** a harness is installed but not signed in or lacks usage permissions, **When** the user views its usage tab, **Then** the card shows a clear "Sign in required" state explaining how to authenticate via the harness's own CLI without Studio asking for or storing credentials itself.
4. **Given** Studio is accessed in read-only mode, **When** the user opens Harness usage, **Then** the user can still inspect cached/read-only usage metrics (since viewing quota does not mutate project files or run agent turns).

---

### Edge Cases

- What happens when a harness CLI hangs or takes too long to answer a usage check? The lookup MUST time out within a bounded period (under 10 seconds), terminate any child process cleanly, preserve the last known snapshot if one exists, and surface a concise timeout message with a manual retry button.
- What happens when a harness updates its CLI output format or omits optional fields (such as model-specific caps, credit balance, or exact reset timestamps)? Studio MUST degrade gracefully—showing all fields it could reliably parse and omitting unavailable rows instead of failing the entire card.
- What happens when the user switches active chat sessions from one harness to another (e.g., Claude Code -> `agy`)? If the user has not manually pinned another harness in the switcher, the panel follows the active session's harness automatically.
- What happens when a harness has no prior activity yet (fresh install, zero sessions or before the first API response for live rate-limit data)? The card displays an informative empty/awaiting-data state (e.g., "No usage recorded yet" or "Quota updates after your first turn") rather than showing misleading `0%` bars when real quota is unknown.
- What happens when multiple browser tabs or panels request usage at the same time? Requests for the same harness are deduplicated so only one check executes at a time.
- What happens if raw CLI output or error text accidentally contains an auth header, bearer token, or API key? Sensitive credential patterns MUST be scrubbed before logging or returning any error detail to the browser.
- What happens in narrow panels or compact viewports when plan labels, source hints, or long reset labels sit beside the refresh control? Text wraps or truncates cleanly without overlapping icons or triggering horizontal scrollbars.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide real usage and quota telemetry for all three built-in harnesses (**Claude Code**, **Google Antigravity (`agy`)**, and **opencode**) and replace the placeholder "Mock UI" usage data and simulated refresh behavior in the Harness usage panel.
- **FR-002**: System MUST normalize each harness's telemetry into a unified, harness-aware snapshot containing: harness identity, availability/auth state (`available`, `api-key-only`, `unauthenticated`, `not-installed`, `unsupported`, `rate-limited`, `error`), optional plan/tier label, telemetry source indicator, capture timestamp, zero or more usage pools (each with one or more quota windows), optional extra allowance / credit / billing summary, and optional local aggregate activity summary (such as recent tokens, cost, and top models).
- **FR-003**: Each quota window MUST preserve the harness's native display semantics: percentage consumed (`% used`) for Claude Code and opencode hosted caps, percentage remaining (`% left`) for Google Antigravity pools, or formatted monetary/credit amounts (such as `$4.20 / $50.00` or `1,250 credits`), along with relative reset countdown and localized reset clock/date when provided by the harness.
- **FR-004**: For **Claude Code**, the system MUST collect real subscription quota windows (5-hour rolling session limit, 7-day weekly all-models limit, and any model-specific weekly limits reported) plus overflow usage credits (`/usage-credits` / extra usage) when active using a passive-first strategy: display the last saved snapshot immediately on open (or an "Updates after first turn" prompt if none exists), update automatically from live Claude Code session telemetry, allow an explicit cooldown-protected manual Refresh fallback without background polling, and distinguish subscription accounts from raw API-key usage.
- **FR-005**: For **Google Antigravity (`agy`)**, the system MUST collect real quota data via `agy`'s dedicated non-interactive usage facility (zero model-quota cost), group reported models into pools (such as Gemini Models and Partner Models) with independent 5-hour rolling and 7-day weekly remaining percentages (`% left`) and reset countdowns, display Google AI Credits only when the credit balance is positive or baseline plan quota is exhausted, surface an explicit organization-prepaid-wallet-empty notice for Gemini Enterprise accounts when applicable, and recognize API-key-only mode (directing users to Google AI Studio without hanging or misreporting a crash).
- **FR-006**: For **opencode**, the system MUST collect real local usage statistics (tokens, cost, and model breakdown over a recent window) from the harness's local stats facility, AND surface OpenCode Go / hosted gateway quota and Extra Usage status when available while clearly indicating BYOK / custom-provider routing when hosted caps do not apply.
- **FR-007**: System MUST keep the right sidebar and Harness usage section always visible and interactive (regardless of whether a chat session has started), display every harness supported/registered by Studio with its official SVG brand mark (or a neutral fallback icon for unrecognized harnesses), and automatically adapt from a horizontal segmented switcher (up to 3 harnesses) to a compact selector (4 or more harnesses, with search filtering above 6 harnesses) so labels stay readable at `300px` panel width.
- **FR-008**: System MUST default the selected usage view to the active chat session's harness (marking it **Active** when a session exists) while allowing the user to switch to and inspect any other Studio-supported harness without disrupting the active conversation.
- **FR-009**: System MUST persist each harness's last known non-secret usage snapshot locally (with owner-only access permissions) across restarts, cache snapshots with a bounded freshness TTL, coalesce concurrent requests for the same harness, enforce per-harness refresh cooldowns/backoff on upstream rate limits, and never run aggressive background polling.
- **FR-010**: System MUST display the real last-updated timestamp (formatted as relative freshness with exact time in tooltip), show any persisted last-known snapshot immediately on reopen (marked stale when older than the freshness window or after a restart until refreshed or updated by a live turn), and retain it during refresh or transient failures.
- **FR-011**: System MUST validate and size-bound all data parsed from external harness tools or providers, enforce strict execution timeouts, clean up any spawned helper processes on timeout or cancellation, and never expose raw credentials, OAuth tokens, API keys, or session secrets in responses, logs, or UI error details.
- **FR-012**: System MUST convey quota pressure, warnings, weekly cap lockouts, and degraded states using both semantic indicators and accessible text (never color alone), meeting WCAG AA contrast and full keyboard operability.
- **FR-013**: System MUST treat checking harness usage as a strictly read-only, non-destructive observation: it MUST never install CLIs, modify user auth/config files, send prompt turns to an LLM, or consume model quota.
- **FR-014**: Automated verification MUST be able to test all harness states (normal, warning, weekly cap reached, API-key mode, unauthenticated, not-installed, rate-limited, timeout, and 4+ harnesses scaling) deterministically without live network access or live provider accounts.

### Key Entities

- **HarnessUsageSnapshot**: Point-in-time telemetry record for one harness, including `harnessId`, `status` (`ok` | `partial` | `api_key` | `unauthenticated` | `not_installed` | `unsupported` | `rate_limited` | `error`), `planLabel`, `sourceLabel`, `fetchedAt`, `isStale`, `retryAfterSeconds` (optional), `pools`, `extraAllowance` (optional), `localStats` (optional), and user-facing `statusMessage` / `guidance` (optional).
- **UsagePool**: Logical grouping of quota windows for a harness (e.g., Claude shared subscription pool, Antigravity Gemini Models pool, Antigravity Partner Models pool, OpenCode Go gateway pool), with optional `label` and `subtitle`.
- **UsageWindow**: Single quota meter within a pool, with `id`, `label`, `kind` (`5h` | `weekly` | `monthly` | `model` | `credits`), `usedPercent` (0–100), `displayMode` (`used` | `remaining`), optional formatted `valueText`, and optional `resetsAt` timestamp (from which relative countdown and localized clock time are derived).
- **ExtraAllowance**: Optional overage/credit or billing summary attached to a harness (e.g., Claude `/usage-credits` monthly overflow cap, Google AI Credits balance, OpenCode Extra Usage / BYOK route status).
- **LocalUsageSummary**: Optional local activity aggregate (period label such as "Last 7 days", total tokens, estimated cost, session count, and top models) used when a harness exposes local stats (such as opencode or API-key sessions).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can view real, current quota or usage telemetry for any installed and authenticated built-in harness (`Claude Code`, `agy`, `opencode`) within 3 seconds of opening the Harness usage section on a warm cache (under 500 milliseconds) or within 8 seconds on a cold manual refresh.
- **SC-002**: 100% of built-in harness auth/availability states (`ok`, `api_key`, `unauthenticated`, `not_installed`, `rate_limited`, `timeout`) render an accurate, human-readable status message with zero unhandled crashes or infinite loading spinners.
- **SC-003**: Triggering 10 rapid refresh actions within 5 seconds results in at most 1 upstream lookup per harness, preventing Studio-induced provider rate-limit errors.
- **SC-004**: Checking or refreshing usage across all supported harnesses consumes 0 model conversation turns and creates 0 persisted chat sessions.
- **SC-005**: The Harness usage panel remains legible with zero clipped labels or horizontal overflow at `300px` panel width for both 3 harnesses and 8+ Studio-supported harnesses.
- **SC-006**: 0 credentials, OAuth tokens, or API keys appear in usage responses, error messages, or server logs across all normal and error paths.

## Assumptions

- **Telemetry sources reflect current 2026 harness capabilities**:
  - **Claude Code** exposes subscription rate-limit windows (5-hour and 7-day, plus model-specific tiers where applicable) via native session/statusline `rate_limits` telemetry and `/usage`, and tracks pay-as-you-go overflow under `/usage-credits` (formerly `/extra-usage`). Direct aggressive polling of OAuth usage endpoints is rate-limited by Anthropic, so Studio will prefer native/passive telemetry and strictly cached/coalesced on-demand reads.
  - **Google Antigravity (`agy`)** provides a dedicated non-interactive `agy usage` facility (supporting structured output without spending model quota), groups models into Gemini and Partner pools with `remainingFraction` (`% left`) across 5-hour and 7-day windows, hides `0` AI Credits warnings while normal quota remains, surfaces distinct Gemini Enterprise prepaid-wallet-empty notices, and explicitly reports unsupported consumer quota (directing users to Google AI Studio) when running with a raw `GEMINI_API_KEY`.
  - **opencode** (OpenCode 2) exposes structured local usage statistics (`opencode stats` with JSON output for tokens, cost, and models across periods/projects) for all setups, while hosted OpenCode Go / Go Teams quotas and Extra Usage caps apply only to hosted Go subscriptions and are bypassed by BYOK provider keys.
- **Scope boundary**: This feature covers reading and displaying harness usage/quota telemetry in Spec Kit Studio. Purchasing credits, changing subscription plans, configuring provider billing caps, or signing into third-party accounts remain outside Studio and are performed in each harness's CLI or vendor console.
- **Multi-agent alignment**: The list of harnesses displayed in Harness usage derives from all harnesses supported/registered in Studio's agent registry and stays always accessible without pre-session gating, adapting its switcher layout cleanly as more harnesses are supported.
- **Existing mock UI replacement**: The mock usage badge/reset controls on the Harness usage card will be replaced by real telemetry freshness and error/stale states; unrelated mock sections (such as mock MCP server catalog or mock Skills registry) remain out of scope for this feature.

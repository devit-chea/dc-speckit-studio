# Phase 0 Research: Automatic Meaningful Session Sidebar Titles

**Feature**: `006-auto-session-titles`  
**Date**: 2026-12-01  
**Spec**: [spec.md](./spec.md)

All technical unknowns identified during pre-design exploration have been investigated directly against the `speckit-studio` codebase (`apps/speckit-acp`, `apps/speckit-web`) and installed dependencies (`@agentclientprotocol/sdk@2.12.0`, `@astryxdesign/core`).

---

## R1. Native Agent Title Updates in ACP (`session_info_update`)

- **Decision**: Intercept `update.sessionUpdate === "session_info_update"` inside `AgentSession.handleUpdate()` (`apps/speckit-acp/src/session.ts`). When automatic titling is enabled for the session and `!this.isTitleCustom`, validate and sanitize `update.title` via `sanitizeGeneratedTitle()`. If valid, adopt the title with `titleSource = "native"`, cancel/supersede any pending or in-flight background title worker for that session, persist via `onChange`, and emit a dedicated `session_title` gateway SSE event.
- **Rationale**: Inspected `apps/speckit-acp/node_modules/@agentclientprotocol/sdk/schema/v1/schema.json` (lines 3938–3946, 4548–4569): ACP v1 natively defines `SessionUpdate` variant `session_info_update` backed by `SessionInfoUpdate { title?: string | null; updatedAt?: string | null; _meta?: ... }`. Currently `AgentSession.handleUpdate()` folds `current_mode_update` and `config_option_update` into `session_config` but ignores `session_info_update`, leaving `this.title` stuck on the verbatim first-prompt snippet even when an agent (such as `opencode` or `agy`) emits a concise title natively.
- **Alternatives considered**:
  - *Forward `session_info_update` to the web only and let the browser call `PATCH /v1/acp/sessions/:id`*: Rejected because it would fail when no browser tab is connected, would conflict with manual rename (`isTitleCustom`), and would require write-token round-trips from the client.
  - *Accept `title: null` to clear the existing title*: Rejected; clearing a valid sidebar title back to null degrades UX and violates FR-005 (non-empty).

---

## R2. Non-Disruptive Background Title Generation for Non-Native Agents

- **Decision**: Run an isolated, ephemeral ACP process using the **same selected `AgentSpec`** via a dedicated `TitleGenerator` (`apps/speckit-acp/src/title-generator.ts`), gated by a short non-blocking **native-title grace window** (`SPECKIT_ACP_TITLE_GEN_DELAY_MS`, default `1_500 ms`), a strict per-request timeout (`SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS`, default `15_000 ms`), and a bounded global concurrency cap (`maxConcurrent = 2`).
  - For **local (unsandboxed) sessions**: connect through the existing `AgentConnector` (`spawnAgentProcess` in production, in-process fake agent in tests).
  - For **sandboxed sessions**: execute inside the session's **already-running Docker sandbox** via a dedicated `DockerSandboxConnector.execInExistingSandbox(spec, cwd, sandboxName)` method (`sbx exec -i`) with no new sandbox provisioning and strict fail-closed semantics (never falls back to unsandboxed host execution).
  - The ephemeral client declares `clientCapabilities: {}`, opens `session/new` with `mcpServers: []`, auto-cancels any `requestPermission` or `elicitation/create` request, collects at most `4 KiB` of `agent_message_chunk` text, performs best-effort `session/delete` (bounded to `2_000 ms`) if the agent declared `canDelete` so helper turns do not pollute the agent's own saved session list, and unconditionally disposes the connection and subprocess (`SIGTERM` → `SIGKILL` after grace period).
- **Rationale**:
  - Guarantees **0 ms added latency** before `AgentSession.prompt()` dispatches the user's turn (`SC-001`) and **0% risk** of stalling, cancelling, or polluting the active conversation's ACP connection or transcript (`SC-002`).
  - Follows the exact ephemeral ACP client pattern already proven by `deleteAgentConversation()` in `apps/speckit-acp/src/session.ts:189–220`.
  - The `1_500 ms` grace delay avoids spawning redundant helper processes for agents that push `session_info_update` shortly after the first prompt starts; if a native title arrives either during the delay or while the helper is running, the helper is aborted immediately.
  - Reusing the running sandbox container preserves Constitution Principle II (fail-closed isolation and network policy) without incurring 10–30 s sandbox provisioning overhead.
- **Alternatives considered**:
  - *Send a hidden turn on the active `acpSessionId`*: Rejected because ACP `session/prompt` is serialized per session (`isBusy`), would block or wait on the user's turn, and would permanently pollute the agent's conversation history.
  - *Open a second `session/new` on the active `ClientConnection`*: Rejected because several real ACP adapters assume one active turn per stdio process or serialize prompt execution internally, risking disruption to the live turn, and `AgentSession` currently handles updates for a single `acpSessionId`.
  - *Call a provider LLM REST API directly from `speckit-acp`*: Rejected because Studio does not hold or manage raw provider API keys (Constitution Principle II & Spec Assumptions: operate exclusively through already-configured ACP agents).

---

## R3. Provisional Title Cleaning, Trivial Greeting Detection & Output Sanitization

- **Decision**: Extract all pure title-derivation, greeting-detection, prompt-building, and output-sanitization logic into a zero-IO pure module `apps/speckit-acp/src/titles.ts`:
  - `cleanProvisionalTitle(prompt, images)`: replaces `deriveTitle()`. Strips leading slash-command tokens when followed by substantive text (retaining bare command names cleanly if no arguments follow), strips fenced code blocks when surrounding prose exists (or extracts the first meaningful line from code-only prompts), removes markdown headings/bullets/quotes/emphasis, collapses stack-trace frames (`at ...`), cleans URLs, handles image-only fallbacks, and truncates cleanly at word boundaries to `<= 60` characters.
  - `isTrivialGreeting(prompt, images)`: returns `true` only when `images.length === 0` and normalized text matches a bounded allowlist of brief greetings/fillers (`hi`, `hello`, `hey`, `hey there`, `hi there`, `good morning/afternoon/evening`, `yo`, `sup`, `greetings`, `test`, `testing`, `ping`, `ok`, `thanks`, `thank you`, etc., `<= 3` words with no technical/task keywords).
  - `buildTitlePrompt(context)`: wraps bounded prompt excerpts (`<= 1_500` chars total, up to 3 recent substantive prompts for regeneration) in explicit `<user_prompt>` untrusted-data delimiters instructing the agent to ignore embedded instructions, call no tools, match the prompt's language, and output only 3–7 plain-text words (`<= 60` chars).
  - `sanitizeGeneratedTitle(raw)`: extracts the first non-empty line, strips prefixes (`Title:`, `Session title:`, `Summary:`), markdown markers, surrounding quotes, trailing punctuation, and control characters; rejects empty strings, `< 2` chars, refusal/meta-response patterns (`I cannot`, `As an AI`, etc.), and runaway chatter (`> 120` chars raw single line); trims 61–120 char valid outputs at a word boundary to `<= 60` chars.
- **Rationale**: Keeps `AgentSession` small and cohesive (Constitution Principle V), defends against prompt injection at the untrusted-LLM-output boundary (Constitution Principle II), and enables thorough, fast, deterministic unit tests (`test/titles.test.ts`).
- **Alternatives considered**:
  - *Keep inline `deriveTitle()` in `session.ts`*: Rejected because `session.ts` is already 755 lines and mixing regex cleaning, greeting heuristics, and prompt templates into it would hurt cohesion and testability.

---

## R4. Persistence & Schema Strategy (`title_source` Column)

- **Decision**: Add one nullable column `title_source TEXT` to `agent_sessions` via an append-only, reversible Drizzle migration (`apps/speckit-acp/drizzle/0002_session_title_source.sql` + `0002_session_title_source.down.sql`), storing `"provisional" | "native" | "generated" | "custom" | null`.
  - Existing rows with `title_source IS NULL` are interpreted seamlessly at read time: `isTitleCustom ? "custom" : title !== null ? "provisional" : null`.
  - Keep `is_title_custom` intact for full backward compatibility and explicit user-rename locking.
  - Persist **zero** prompt or transcript text in SQLite (Constitution §Security: "No transcript hoarding"). For on-demand **Regenerate title**, read recent user prompt context (last 3 prompts + image names) directly from the live `AgentSession`'s in-memory `events` buffer (`turn_started` events).
- **Rationale**: Persisting `title_source` lets reopened sessions know whether a finalized title (`native`/`generated`/`custom`) already exists or whether a session opened with a greeting still awaits its single refinement, and lets `SessionSummary.titleSource` stay consistent across reloads and gateway restarts. The migration is strictly additive and reversible via SQLite `ALTER TABLE ... DROP COLUMN` (matching `0001_session_sandbox.down.sql`).
- **Alternatives considered**:
  - *No schema change (in-memory `titleSource` only)*: Rejected because reopening a session after restart would lose provenance and could either fail to refine a greeting-only session or unnecessarily re-trigger title generation.
  - *Store first prompt text in SQLite to allow regenerating ended sessions*: Rejected because it violates Constitution §Security ("No transcript hoarding": `apps/speckit-acp` persists session metadata and lifecycle state only).

---

## R5. User Preference Storage & Propagation

- **Decision**:
  - Persist the browser preference `autoTitleEnabled` in `localStorage` under key `speckit_studio_auto_title` (default `true` when absent), exposed via `loadAutoTitleEnabled()` / `saveAutoTitleEnabled()` in `apps/speckit-web/src/api.ts` and toggled via an Astryx `Switch` (`@astryxdesign/core/Switch`) inside `SettingsDialog` under the existing "Chat layout" (or renamed "Chat") section.
  - Pass optional `autoTitle?: boolean` (default `true` when omitted) on `POST /v1/acp/sessions/:id/prompt` so toggling the setting in the browser takes effect immediately on the next prompt without restarting the gateway or recreating idle sessions.
  - Also support optional gateway configuration env vars in `apps/speckit-acp/src/config.ts`:
    - `SPECKIT_ACP_AUTO_TITLE` (default `true`; `"false"` / `"0"` disables automatic background/native title replacement server-wide)
    - `SPECKIT_ACP_TITLE_GEN_DELAY_MS` (default `1500`)
    - `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS` (default `15000`)
- **Rationale**: Matches the exact localStorage preference pattern used by `colorMode` and `chatWidth` in `SettingsDialog` ("Changes apply right away and are remembered in this browser"), stays additive on the HTTP contract, and guarantees `SC-007` (zero background invocations when disabled).
- **Alternatives considered**:
  - *Add a new gateway settings persistence file/API*: Rejected as unnecessary complexity for a single browser preference when `speckit-acp` has no user-preferences endpoint today and `SettingsDialog` is browser-scoped.

---

## R6. Real-Time Sidebar & Header Title Synchronization

- **Decision**:
  - Add an additive SSE event `{ type: "session_title"; title: string; source: TitleSource }` to `GatewayEventBody` (`apps/speckit-acp/src/protocol.ts`) and include `"session_title"` in `LIFECYCLE_EVENTS`.
  - Add a lightweight `sessionTitle` broadcast helper in `apps/speckit-web/src/components/agent/active-session-pointer.ts` (mirroring `announceActiveSession` / `onActiveSessionAnnounced`) so when `useAgentSession` receives a `session_title` SSE event—or when `regenerateTitle` / `renameSession` succeeds—both `useProjectSessions` (left sidebar) and `useGatewaySessions` (Agent page header + Sessions popover) patch the session's `title` and `titleSource` immediately in place without waiting for the 5-second poll and without losing scroll/focus/selection.
  - Display the active session title cleanly in `AgentChatPage`'s header toolbar (beside the Agent heading when a session is active, truncated gracefully so it never overflows) so FR-007 ("update the sidebar and session header live") is visibly satisfied.
- **Rationale**: Eliminates up to 5 seconds of stale sidebar titles after generation completes, reuses the existing event-bus pattern in `active-session-pointer.ts`, and adds zero extra polling traffic.
- **Alternatives considered**:
  - *Rely solely on the 5-second session list poll*: Rejected because adding up to 5 seconds of UI lag after a 4–6 second background generation could push visible updates past SC-003's 10-second target.
  - *Open a dedicated global SSE stream for all projects*: Rejected as over-engineered when active sessions already stream SSE and background sessions already poll every 5 s.

---

## R7. On-Demand "Regenerate title" Endpoint & UI

- **Decision**:
  - Add `POST /v1/acp/sessions/:id/title/regenerate` to `apps/speckit-acp/src/server.ts`.
  - Enforces `requireWrite`, `requireVisibleSession`, live `ready` session (`409 session_ended` / `409 session_not_ready`), and at least one prompt in the session (`409 no_prompt_context`). Does **not** reject when `isBusy === true` so regeneration never conflicts with an active turn.
  - Cancels any prior in-flight title worker for that session, runs an immediate (zero grace delay) isolated background title request using recent prompt context from the live session's in-memory `turn_started` events, updates `title` + `titleSource = "generated"` + `isTitleCustom = false`, persists to SQLite, emits `session_title`, and returns `200 { session: SessionSummary }`.
  - On timeout or failure, preserves the existing title untouched and returns `504 title_generation_timeout` or `502 title_generation_failed` with a structured error envelope.
  - In `apps/speckit-web`, add `"Regenerate title"` to `SessionActionsMenu` (`session-list.tsx`), disabled when `isReadonly || !session.isLive || session.turnCount === 0` or while regeneration is in flight for that session. Failure displays a non-blocking Astryx `useToast()` notice (`"Could not regenerate title. Kept the current title."`) instead of `window.alert()`.
- **Rationale**: Satisfies US4 AS3–AS4, FR-006, FR-011, and SC-007 cleanly while keeping the UI accessible via existing Astryx `DropdownMenu` and `Toast` components.

---

## R8. Astryx UI Components & Accessibility Verification

- **Decision**: Use strictly verified `@astryxdesign/core` exports:
  - `Switch` (`@astryxdesign/core/Switch`) with `label`, `isLabelHidden`, `value`, `onChange` inside `SettingRow` in `SettingsDialog` (matches existing `SettingRow` visual layout with screen-reader-accessible label).
  - `DropdownMenu` (`@astryxdesign/core/DropdownMenu`) for adding the `"Regenerate title"` menu item in `SessionActionsMenu`.
  - `Toast` (`useToast` from `@astryxdesign/core/Toast`) for non-blocking regeneration failure feedback.
  - `Text` / `Heading` (`@astryxdesign/core/Text`, `@astryxdesign/core/Heading`) with Astryx design tokens only (no hardcoded colors/spacing) for displaying the active session title in the `AgentChatPage` header.
- **Rationale**: Verified `Switch.d.ts`, `DropdownMenu`, `Toast`, `Heading`, and `Text` directly in `apps/speckit-web/node_modules/@astryxdesign/core/dist`. Satisfies Constitution Principle V (Astryx reuse + WCAG AA accessibility) and will be verified with `pnpm exec astryx doctor --built dist` during implementation.

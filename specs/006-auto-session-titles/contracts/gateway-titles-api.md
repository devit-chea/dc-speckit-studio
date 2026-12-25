# Interface Contracts: Automatic Meaningful Session Sidebar Titles

**Feature**: `006-auto-session-titles`  
**Date**: 2026-12-01  
**Service**: `apps/speckit-acp` (HTTP/SSE Gateway) ↔ `apps/speckit-web` (Studio Dashboard)

All changes are **strictly additive** and backward-compatible with existing clients and stored sessions. (`apps/speckit-rest` OpenAPI and `packages/client` are unaffected because Agent sessions are served exclusively by `apps/speckit-acp`.)

---

## A. Shared Wire Types (`apps/speckit-acp/src/protocol.ts` & `apps/speckit-web/src/acp/types.ts`)

### A.1 `TitleSource`
```ts
export type TitleSource = "provisional" | "native" | "generated" | "custom";
```

### A.2 `SessionSummary` (Additive Field)
```ts
export interface SessionSummary {
  // ...existing fields unchanged...
  title: string | null;
  /** Provenance of `title`; omitted/null until a title exists. */
  titleSource?: TitleSource | null;
}
```

### A.3 SSE `GatewayEventBody` (Additive Event Variant)
Emitted on `GET /v1/acp/sessions/:id/events` (`event: gateway`) whenever a live session's title changes (provisional refinement, native agent update, background generation, explicit regeneration, or manual rename):

```ts
| { type: "session_title"; title: string; source: TitleSource }
```

- Included in `LIFECYCLE_EVENTS` so every `session_title` event updates the persisted SQLite row via `onChange`.
- Does **not** alter the conversation transcript (`transcript.items` in `apps/speckit-web/src/acp/transcript.ts` ignores `session_title` as a message item).
- Does **not** advance `lastActivityAt` for automatic updates (`provisional`, `native`, `generated`) so sidebar sort order stays stable; manual rename continues to update `lastActivityAt`.

---

## B. HTTP Endpoints (`apps/speckit-acp/src/server.ts`)

All endpoints enforce existing loopback binding, `Host`/`Origin` CSRF checks, bearer authentication, `requireWrite` (403 on read-only tokens), and `requireVisibleSession` (404 on unknown/unauthorized sessions).

### B.1 `POST /v1/acp/sessions/:id/prompt` (Additive Request Field)

**Request body**:
```json
{
  "text": "string (optional if images present, <= maxPromptChars)",
  "images": [/* optional PromptImageInput[] */],
  "autoTitle": true
}
```

| Field | Type | Default | Validation |
|---|---|---|---|
| `autoTitle` *(new, optional)* | `boolean` | `true` | If provided and not a boolean, return `400 invalid_input` (`"autoTitle must be a boolean"`). |

**Behavior**:
- Returns `202 { "accepted": true }` immediately with **0 ms added blocking latency** before dispatching `session/prompt` to the active agent.
- Immediately sets a cleaned local provisional title via `cleanProvisionalTitle(text, images)` when the session has no title yet (or is refining a trivial greeting on its first substantive follow-up).
- When effective auto-titling is enabled (`config.autoTitleEnabled && body.autoTitle !== false`) and `!isTitleCustom`:
  - If turn 1 is a trivial greeting (`isTrivialGreeting(text, images)`), sets `awaitingGreetingRefinement = true` and does **not** spawn a background title job yet.
  - Otherwise (first substantive prompt, or first substantive follow-up after a greeting), schedules an isolated background title job after `config.titleGenDelayMs` (default `1_500 ms`).
- When effective auto-titling is disabled (`!config.autoTitleEnabled || body.autoTitle === false`):
  - Sets/keeps the cleaned local provisional title only.
  - Does **not** schedule background title generation and does **not** apply automatic native `session_info_update` title replacements for that session.

### B.2 `POST /v1/acp/sessions/:id/title/regenerate` (New Endpoint)

Generates a fresh concise title on demand for a live session using an isolated ephemeral agent request (zero grace delay), without interrupting or delaying any active turn (`isBusy` is permitted).

**Request body**: None (empty body or `{}`).

**Success response (`200 OK`)**:
```json
{
  "session": {
    "id": "uuid",
    "title": "Fix OAuth refresh race",
    "titleSource": "generated",
    "...": "..."
  }
}
```
- Updates `title`, sets `titleSource = "generated"`, clears `isTitleCustom = false`, persists to SQLite, and emits `{ type: "session_title", title, source: "generated" }` on the session SSE stream.

**Error responses** (structured `{ "error": { "code", "message", "details?" } }`):

| HTTP | Code | When | Side effects on existing title |
|---|---|---|---|
| `401` | `unauthorized` | Missing/invalid bearer token | None |
| `403` | `forbidden` | Read-only token | None |
| `404` | `session_not_found` | Session does not exist or belongs to an invisible project | None |
| `409` | `session_ended` | Session is not currently live (must reopen first) | None |
| `409` | `session_not_ready` | Live session is still starting or failed | None |
| `409` | `no_prompt_context` | Session has `turnCount === 0` or no recorded prompt context | None |
| `409` | `sandbox_not_running` | Sandboxed session's sandbox is stopped/removed (fail closed; never falls back to host) | None |
| `502` | `title_generation_failed` | Ephemeral agent errored or returned unusable output after sanitization | Preserves existing title untouched |
| `504` | `title_generation_timeout` | Ephemeral agent exceeded `titleGenTimeoutMs` | Preserves existing title untouched |

### B.3 `PATCH /v1/acp/sessions/:id` (Existing Rename Endpoint — Behavior Note)
- Existing request `{ "title": "..." }` validation (`1–120` chars, single line, no control chars) is unchanged.
- In addition to setting `isTitleCustom = true`, sets `titleSource = "custom"`, immediately aborts any in-flight background title job for that session, and (when live) emits `{ type: "session_title", title, source: "custom" }`.

---

## C. Configuration Environment Variables (`apps/speckit-acp/src/config.ts`)

| Env Var | Type | Default | Constraints |
|---|---|---|---|
| `SPECKIT_ACP_AUTO_TITLE` | boolean (`"true"`/`"false"`/`"1"`/`"0"`) | `true` | `"false"` or `"0"` disables automatic title generation & native replacement server-wide |
| `SPECKIT_ACP_TITLE_GEN_DELAY_MS` | non-negative int | `1500` | Grace window waiting for native `session_info_update` before spawning background job |
| `SPECKIT_ACP_TITLE_GEN_TIMEOUT_MS` | positive int | `15000` | Hard wall-clock deadline per background title generation attempt |

---

## D. Web UI Contracts (`apps/speckit-web`)

1. **`SettingsDialog`** (`apps/speckit-web/src/components/shell/settings-dialog.tsx`):
   - Adds a setting row inside the Chat section:
     - Title: `"Automatic session titles"`
     - Description: `"Generate short, meaningful sidebar titles in the background without interrupting your agent."`
     - Control: Astryx `Switch` (`@astryxdesign/core/Switch`) with `label="Automatic session titles"`, `isLabelHidden`, `value={props.isAutoTitleEnabled}`, `onChange={props.onAutoTitleEnabledChange}`.
2. **`SessionActionsMenu`** (`apps/speckit-web/src/components/agent/session-list.tsx`):
   - Adds `"Regenerate title"` item directly after `"Rename"`.
   - `isDisabled`: `isReadonly || !session.isLive || session.turnCount === 0 || isRegenerating`.
   - On failure/timeout: shows a non-blocking Astryx toast (`"Could not regenerate title. Kept the current title."`) and leaves the existing title unchanged.
3. **Real-Time Title Broadcast** (`apps/speckit-web/src/components/agent/active-session-pointer.ts`):
   - `announceSessionTitle({ projectId, sessionId, title, titleSource })` / `onSessionTitleAnnounced(listener)`
   - Invoked by `useAgentSession` on SSE `session_title` events and by `useSidebarSessionActions` / `useGatewaySessions` on rename/regenerate completion.
   - Consumed by `useProjectSessions` (left sidebar) and `useGatewaySessions` (Agent page header + Sessions popover) to patch the matching session in place immediately.
4. **Session Header Display** (`apps/speckit-web/src/components/agent/agent-chat-page.tsx`):
   - When an active session has a title, renders the live session title cleanly in the Agent chat header toolbar using Astryx `Text` / `Heading` tokens with single-line ellipsis truncation so long titles never overflow.

---

## E. Deterministic Verification Case Table (T1–T18)

Tests MUST be written before implementation (Constitution Principle III) covering every case below:

| Case | Layer | Scenario | Expected Result |
|---|---|---|---|
| **T1** | Pure (`titles.test.ts`) | Slash command + text: `"/speckit-specify Fix login timeout on mobile"` | Provisional: `"Fix login timeout on mobile"` |
| **T2** | Pure (`titles.test.ts`) | Bare slash command: `"/speckit-plan"` | Provisional: `"speckit-plan"` |
| **T3** | Pure (`titles.test.ts`) | Prompt with fenced code block + prose | Code block stripped; prose kept and word-truncated `<= 60` chars |
| **T4** | Pure (`titles.test.ts`) | Pasted stack trace with `at Foo (a.ts:1)` frames | First meaningful error line extracted, frames omitted, `<= 60` chars |
| **T5** | Pure (`titles.test.ts`) | Image-only prompt (1 named, 1 unnamed, 3 images) | Clean filename or `"Image attachment"` / `"shot.png (+2 more)"`, `<= 60` chars |
| **T6** | Pure (`titles.test.ts`) | Trivial greetings (`"hi"`, `"Hello!"`, `"hey there"`, `"ping"`) vs task prompts (`"hi fix login bug"`, `"hello"` + image) | Greetings return `isTrivialGreeting = true`; task prompts and image prompts return `false` |
| **T7** | Pure (`titles.test.ts`) | Sanitizer cleans quotes, `Title:` prefix, markdown bold/headers, newlines, trailing period | Returns clean single-line string `<= 60` chars |
| **T8** | Pure (`titles.test.ts`) | Sanitizer rejects empty, 1-char, refusal (`"I cannot summarize..."`, `"As an AI..."`), >120-char chatter | Returns `null` |
| **T9** | Pure (`titles.test.ts`) | Prompt builder wraps user text in `<user_prompt>` delimiters and bounds length to `<= 1_500` chars | Contains injection-defense instructions; truncated safely |
| **T10** | Gateway (`gateway.test.ts`) | Native `session_info_update` arrives before grace delay elapses | Title adopted with `titleSource: "native"`, SSE `session_title` emitted, persisted in SQLite, **0** background helper spawns |
| **T11** | Gateway (`gateway.test.ts`) | Non-native agent sends first substantive prompt | `POST /prompt` returns 202 immediately; active turn completes with zero extra transcript items; isolated helper generates title (`titleSource: "generated"`), emits `session_title`, persists, disposes helper + calls `session/delete` |
| **T12** | Gateway (`gateway.test.ts`) | Native `session_info_update` arrives while background helper is already running | Native title wins (`titleSource: "native"`), background helper is aborted and disposed, late result ignored |
| **T13** | Gateway (`gateway.test.ts`) | Turn 1 is `"hello"`, Turn 2 is `"Investigate slow SQLite queries"` | Turn 1 sets provisional `"Hello"` with 0 background spawns; Turn 2 triggers 1 background generation and updates title; Turn 3 does NOT trigger again |
| **T14** | Gateway (`gateway.test.ts`) | User renames session manually while background job is in flight (and later agent sends `session_info_update`) | Manual title (`titleSource: "custom"`) wins immediately; background job aborted; late native update ignored |
| **T15** | Gateway (`gateway.test.ts`) | Background helper times out, errors, or returns refusal text | Active turn unaffected; provisional fallback title retained; helper disposed (0 leaked processes); structured log excludes raw prompt text |
| **T16** | Gateway (`gateway.test.ts`) | Session closed or deleted while background helper is in flight | Helper aborted immediately; no registry write error; deleted session stays deleted |
| **T17** | Gateway (`gateway.test.ts`) | `POST /prompt` with `{ text, autoTitle: false }` (and `SPECKIT_ACP_AUTO_TITLE=false`) | Provisional cleaned title set; 0 background helper spawns; native `session_info_update` ignored |
| **T18** | Gateway (`gateway.test.ts`) | `POST /v1/acp/sessions/:id/title/regenerate` while `isBusy === true`, on read-only (403), on ended session (409), on 0-turn session (409), and on helper failure (502 keeps old title) | All status codes match §B.2; succeeds concurrently with active turn without polluting transcript; sandboxed session uses sandbox exec and fails closed (`409 sandbox_not_running`) when stopped |

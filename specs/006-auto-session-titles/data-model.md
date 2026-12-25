# Data Model: Automatic Meaningful Session Sidebar Titles

**Feature**: `006-auto-session-titles`  
**Date**: 2026-12-01  
**Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

---

## 1. Core Value Types & Constants

### `TitleSource`
Identifies the provenance of a session's current display title:

```ts
export type TitleSource = "provisional" | "native" | "generated" | "custom";
```

| Value | Meaning | Auto-titling allowed later? |
|---|---|---|
| `"provisional"` | Cleaned local fallback derived from user prompt/images | Yes (awaiting native/background title, or awaiting post-greeting refinement) |
| `"native"` | Adopted from ACP agent `session_info_update` | No (finalized; manual rename or explicit regenerate still allowed) |
| `"generated"` | Produced by Studio's isolated background `TitleGenerator` | No (finalized; manual rename or explicit regenerate still allowed) |
| `"custom"` | Explicitly entered by the user via `PATCH /v1/acp/sessions/:id` | Never overwritten automatically; only explicit "Regenerate title" or another manual rename can change it |

### Bounds & Limits

| Constant | Value | Purpose |
|---|---|---|
| `GENERATED_TITLE_MAX_CHARS` | `60` | Maximum length for provisional, native, and auto-generated titles (FR-005, SC-003) |
| `TITLE_MAX_CHARS` (existing) | `120` | Maximum length for manual user renames (unchanged) |
| `TITLE_MIN_CHARS` | `2` | Rejects 0- or 1-character noise from model output |
| `TITLE_RAW_MAX_CHARS` | `120` | Raw single-line model responses longer than this are rejected as prose/chatter rather than truncated |
| `TITLE_PROMPT_CONTEXT_MAX_CHARS` | `1_500` | Upper bound on prompt excerpts embedded in a background title request |
| `TITLE_PROMPT_MAX_TURNS` | `3` | Maximum recent substantive user prompts included for on-demand regeneration |
| `TITLE_COLLECT_MAX_BYTES` | `4_096` | Cap on streamed text buffered from the ephemeral title agent process |
| `DEFAULT_TITLE_GEN_DELAY_MS` | `1_500` | Native-title grace window before spawning an ephemeral background process |
| `DEFAULT_TITLE_GEN_TIMEOUT_MS` | `15_000` | Hard wall-clock deadline for one background title generation attempt |
| `TITLE_DELETE_CLEANUP_TIMEOUT_MS` | `2_000` | Bounded best-effort `session/delete` cleanup on the ephemeral helper session |
| `MAX_CONCURRENT_TITLE_JOBS` | `2` | Maximum simultaneous ephemeral background title workers across the gateway |

---

## 2. Relational Persistence (`apps/speckit-acp` SQLite)

### Table: `agent_sessions` (Additive Migration `0002_session_title_source`)

| Column | SQL Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `title` *(existing)* | `TEXT` | Yes | `NULL` | Current display title (`<= 120` chars; `<= 60` for auto-generated) |
| `is_title_custom` *(existing)* | `INTEGER` (boolean) | No | `0` (`false`) | `true` iff `title_source === "custom"`; kept in sync for backward compatibility |
| `title_source` *(new)* | `TEXT` | Yes | `NULL` | One of `"provisional"`, `"native"`, `"generated"`, `"custom"`, or `NULL` |

**Legacy row normalization (read path)**:
- When `row.titleSource` is non-null and valid, use it.
- When `row.titleSource` is `null`:
  - If `row.isTitleCustom` is `true` → `"custom"`
  - Else if `row.title !== null` → `"provisional"`
  - Else → `null`

**Reversibility**:
- Forward migration: `apps/speckit-acp/drizzle/0002_session_title_source.sql` (`ALTER TABLE agent_sessions ADD title_source text;`)
- Rollback migration: `apps/speckit-acp/drizzle/0002_session_title_source.down.sql` (`ALTER TABLE agent_sessions DROP COLUMN title_source;`)

**Explicit non-persistence**:
- No prompt text, image names, or conversation transcripts are written to SQLite (Constitution §Security: "No transcript hoarding").

---

## 3. In-Memory Runtime State (`AgentSession` & `SessionManager`)

### Per-Session Title Lifecycle State (on `AgentSession`)

| Field | Type | Initial Value | Meaning |
|---|---|---|---|
| `title` | `string \| null` | `restore?.title ?? null` | Current title |
| `isTitleCustom` | `boolean` | `restore?.isTitleCustom ?? false` | Strict manual-rename lock |
| `titleSource` | `TitleSource \| null` | Normalized from `restore` or `null` | Provenance of current title |
| `autoTitleEligible` | `boolean` | `false` (evaluated per prompt) | Set to `false` if prompt requested `autoTitle: false` or once finalized |
| `awaitingGreetingRefinement` | `boolean` | `false` | `true` when turn 1 was a trivial greeting (`isTrivialGreeting === true`) and no substantive prompt has refined it yet |

### Active Background Title Job (managed by `SessionManager` / `TitleGenerator`)

Keyed by Studio `sessionId` (`Map<string, ActiveTitleJob>`):

```ts
export interface ActiveTitleJob {
  sessionId: string;
  generationId: number; // Monotonic per-session sequence to discard stale completions
  reason: "initial" | "refinement" | "regenerate";
  controller: AbortController;
  delayTimer: NodeJS.Timeout | null;
  startedAtMs: number;
}
```

**Invariants**:
1. At most **one** `ActiveTitleJob` exists per `sessionId` at any time; scheduling a new job (e.g., on-demand regenerate or greeting refinement) immediately aborts and clears any prior job for that `sessionId`.
2. Any of the following events immediately aborts and removes the session's `ActiveTitleJob`:
   - User manual rename (`rename()`)
   - Valid native `session_info_update` adopted
   - Session `close()`, `archive()`, `remove()`, or agent process exit
   - Gateway `preClose` shutdown (`closeAll()`)
3. Before applying a completed generated title, the session checks:
   - `job.generationId` matches the latest generation for `sessionId`
   - The session still exists and is not deleted
   - For `"initial"` / `"refinement"`: `!session.isTitleCustom && session.titleSource === "provisional"`
   - For `"regenerate"`: the user did not manually rename the session *after* the regenerate request started (checked via monotonic rename version / `generationId`)

---

## 4. State Transitions

```mermaid
stateDiagram-v2
    [*] --> Untitled: Session created (title = null)

    Untitled --> ProvisionalGreeting: Turn 1 is trivial greeting (autoTitle on)
    Untitled --> ProvisionalPending: Turn 1 is substantive (autoTitle on)
    Untitled --> ProvisionalFinal: Turn 1 sent (autoTitle off)
    Untitled --> Custom: User manual rename

    ProvisionalGreeting --> ProvisionalPending: Substantive follow-up prompt (autoTitle on)
    ProvisionalGreeting --> Native: Agent pushes valid session_info_update
    ProvisionalGreeting --> Custom: User manual rename

    ProvisionalPending --> Native: Agent pushes valid session_info_update (aborts bg job)
    ProvisionalPending --> Generated: Isolated bg job returns valid title
    ProvisionalPending --> ProvisionalFinal: Bg job fails, times out, or invalid output
    ProvisionalPending --> Custom: User manual rename (aborts bg job)

    ProvisionalFinal --> Generated: Explicit Regenerate title succeeds
    ProvisionalFinal --> Custom: User manual rename

    Native --> Generated: Explicit Regenerate title succeeds
    Native --> Custom: User manual rename

    Generated --> Generated: Explicit Regenerate title succeeds
    Generated --> Custom: User manual rename

    Custom --> Generated: Explicit Regenerate title succeeds
    Custom --> Custom: User manual rename
```

---

## 5. Browser Preference (`apps/speckit-web`)

### `AutoTitlePreference`
- **Storage**: `localStorage` key `speckit_studio_auto_title`
- **Values**: `"true"` | `"false"` (absent or any value other than `"false"` resolves to `true`, i.e., **enabled by default** per FR-011)
- **Helpers**: `loadAutoTitleEnabled(): boolean` and `saveAutoTitleEnabled(enabled: boolean): void` in `apps/speckit-web/src/api.ts`
- **Runtime propagation**: Read by `useAgentChat` / `AgentChatPage` and passed as `autoTitle` in `POST /v1/acp/sessions/:id/prompt`.

---

## 6. Validation Rules Summary

1. **Provisional title (`cleanProvisionalTitle`)**:
   - Strip fenced code blocks when prose exists outside them; otherwise take the first meaningful non-punctuation line inside the fence.
   - Strip leading slash command tokens (`/^\/[a-z0-9._:-]+(?:\s+|$)/i`) when substantive text follows; for a bare slash command, strip the leading `/` and keep the command name.
   - Strip leading markdown headers (`#+`), list markers (`- `, `* `, `1. `), blockquotes (`>`), and inline emphasis/backticks.
   - Skip stack-trace frame lines (`^\s*at\s+`) when preceding error/message lines exist.
   - Strip control characters (`[\u0000-\u001f\u007f]`), collapse whitespace to single spaces, trim.
   - Word-boundary truncate to `<= 60` chars with `…` if exceeded.
   - Image-only fallback: cleaned first filename (or `"Image attachment"` / `"<N> image attachments"`), capped at `60` chars.
2. **Generated / native title (`sanitizeGeneratedTitle`)**:
   - Take first non-empty line; strip control characters and leading prefixes (`Title:`, `Session title:`, `Summary:`).
   - Strip markdown syntax (`#`, `*`, `_`, `` ` ``) and matching surrounding quotes (`"..."`, `'...'`, `“...”`).
   - Trim trailing terminal punctuation (`.`, `:`, `;`, `!`) while preserving `?` only if meaningful or stripping trailing punctuation consistently; collapse whitespace.
   - Reject (`return null`) if empty, length `< 2`, matches refusal/meta-response patterns (`/^i (cannot|can't|am unable|apologize|sorry)\b/i`, `/^as an ai\b/i`, `/^no (title|context|prompt)\b/i`), or raw single-line length `> 120`.
   - Word-boundary truncate to `<= 60` chars if between 61 and 120 chars.
3. **Manual rename (`titleField` in `server.ts`, unchanged)**:
   - `1–120` chars after trimming, no control characters (`[\u0000-\u001f\u007f]`). Sets `isTitleCustom = true` and `titleSource = "custom"`.

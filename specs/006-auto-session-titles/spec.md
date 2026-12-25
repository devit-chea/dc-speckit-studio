# Feature Specification: Automatic Meaningful Session Sidebar Titles

**Feature Branch**: `006-auto-session-titles`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Right now every agent when init first message alaway use first user messaged as session sidebar title, I don't think it a great way to do it, let explore the difference way to handle short meaning sidebar title auto generate from agent without distruct current agent running flow."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Receive a short, meaningful sidebar title without interrupting the active agent (Priority: P1)

When a user starts a new agent session and sends a first prompt—whether it is a long multi-paragraph request, a pasted error log, a slash command, or an image-only prompt—the session appears immediately in the project sidebar with a cleaned provisional title so the user can recognize it right away, while the agent begins working on the user's request immediately. Without delaying, cancelling, or injecting visible clutter into the ongoing conversation, the session sidebar title updates to a concise, human-readable summary that describes what the session is actually about (for example, "Fix login timeout on mobile" instead of "hey can you check why when I click login after 5 minutes it shows...").

**Why this priority**: Replacing noisy verbatim first-message snippets with concise, meaningful titles is the core problem to solve, and guaranteeing zero disruption to the running agent flow is a hard constraint.

**Independent Test**: Start a new session, submit a long or noisy first message, observe that the agent streams its response normally with no extra messages or interruptions in the conversation transcript, and verify the sidebar title updates to a concise, topic-descriptive title and persists across page reloads.

**Acceptance Scenarios**:

1. **Given** a newly created session with automatic title generation enabled and no custom title, **When** the user sends a long first message describing a bug or feature, **Then** the agent immediately begins processing the user's message with no added wait time before work starts, and the conversation transcript shows only the user's prompt and the agent's normal response.
2. **Given** an active session whose first turn is underway or recently completed, **When** a meaningful short title becomes available from the agent or background title generation, **Then** the sidebar item and session header update in place to display the short title without losing scroll position, focus, or active session selection.
3. **Given** a session whose sidebar title was automatically updated, **When** the user reloads the workspace or reopens the session later, **Then** the generated short title remains preserved in the sidebar and session header.

---

### User Story 2 - Prefer native agent titles and seamlessly handle agents without native titles (Priority: P2)

Studio supports multiple coding agents with different capabilities: some agents automatically generate and push concise session titles on their own during a conversation, while others never emit titles. Users expect consistent, short, meaningful sidebar titles regardless of which agent they choose, without needing extra setup or knowing which agents support native titling.

**Why this priority**: Studio is a multi-agent environment; a solution that only works for one agent leaves the sidebar inconsistent whenever users switch agents.

**Independent Test**: Start one session with an agent that emits native title updates and one session with an agent that does not; verify both sessions end up with concise, meaningful sidebar titles and neither disrupts the active conversation turn.

**Acceptance Scenarios**:

1. **Given** a session running with an agent that emits its own session title updates, **When** the agent sends a title update for an unrenamed session with automatic title generation enabled, **Then** Studio adopts that title (cleaned to a single readable line within display length bounds) and cancels or skips any redundant background title generation for that session.
2. **Given** a session running with an agent that does not emit native title updates, **When** the user sends their first prompt, **Then** Studio runs an isolated, silent background title-summarization request using the same selected agent—separate from the active conversation so it neither blocks the active turn nor appears in chat history—and falls back to a cleaned local title if that request fails or times out.
3. **Given** a session running inside an isolated sandbox environment, **When** automatic title generation runs, **Then** the background title request runs within the same selected agent and environment trust boundary and never sends prompt content to unconfigured external services.

---

### User Story 3 - Preserve user ownership, show clean provisional titles, and refine trivial greetings (Priority: P3)

Users remain in full control of how their sessions are named. Immediately upon sending a first message, the sidebar shows a cleaned, shortened provisional snippet so the session is instantly identifiable rather than blank or generic. Once the meaningful short title arrives, it replaces the provisional title once and stops changing—except when the first message was merely a brief greeting (such as "hello" or "hi"), in which case Studio refines the title once the user sends a substantive task message. If the user manually renames a session at any time—even while title generation is still in flight—the manual title always wins.

**Why this priority**: Losing a manually chosen name to a late-arriving background update breaks user trust, while locking a session forever to "Hello" defeats the goal of meaningful titles.

**Independent Test**: (a) Start a new session, rename it manually while the first turn is still running, let background title generation and native updates finish, and confirm the manual title remains intact; (b) start a separate session with "hello", then send a substantive follow-up task message, and confirm the title refines once to reflect the task.

**Acceptance Scenarios**:

1. **Given** a new session where the user has just sent their first message and an automatic title is not yet ready, **When** the user views the sidebar, **Then** the session immediately displays a cleaned, shortened provisional title derived from the first message (with formatting clutter removed) and smoothly replaces it in place when the generated short title arrives.
2. **Given** a session whose first prompt was a brief greeting with no task intent (such as "hi" or "hello") and the user has not manually renamed the session, **When** the user sends the next substantive message describing an actual task, **Then** Studio performs one automatic title refinement based on the substantive prompt and then stops auto-updating.
3. **Given** a session whose first prompt was substantive and already received a meaningful automatic title, **When** the user sends subsequent messages in the conversation, **Then** the sidebar title stays stable and does not keep shifting on every turn.
4. **Given** a session where automatic title generation is still in flight, **When** the user manually renames the session, **Then** the manual title takes effect immediately and any subsequent native or in-flight automatic title updates for that session are ignored.
5. **Given** a session that already has a manually customized title, **When** the user sends additional messages or reopens the session, **Then** the manual title never changes automatically.

---

### User Story 4 - Stay resilient on failure and give users predictable control (Priority: P4)

Automatic title generation is an enhancement, never a failure point. If background title generation times out, fails, or produces unusable text, the session continues running normally with its cleaned local fallback title. Users who want to avoid extra background agent calls can disable automatic title generation in Studio settings, and any user who wants a fresh auto-generated title (for instance, after a conversation pivots to a new topic) can trigger "Regenerate title" directly from the session menu.

**Why this priority**: Background helpers must fail silently and safely without degrading core agent workflows, and giving users both an opt-out toggle and an on-demand regenerate action balances convenience with cost and topic-drift control.

**Independent Test**: (a) Simulate a title-generation failure and timeout during an active first turn and verify the turn completes normally with a clean fallback title and no blocking errors; (b) toggle automatic title generation off in settings and verify a new session keeps its cleaned local title without spawning background title generation; (c) invoke "Regenerate title" on an existing session and verify the sidebar title updates without disrupting the session.

**Acceptance Scenarios**:

1. **Given** a session where background title generation fails or exceeds its time limit, **When** the failure occurs during an active turn, **Then** the active agent turn continues uninterrupted, no blocking error is shown to the user, and the session keeps its cleaned local fallback title.
2. **Given** a user in Studio settings, **When** they inspect the automatic title generation preference, **Then** it is enabled by default; turning it off persists the preference and prevents new sessions from running background title generation or replacing cleaned local titles automatically.
3. **Given** an existing non-read-only session that has at least one user prompt, **When** the user selects "Regenerate title" from the session menu, **Then** Studio runs an isolated background title request using the session's context and updates the sidebar title when ready without disrupting an active turn or adding messages to the conversation transcript.
4. **Given** a session where the user manually invoked "Regenerate title" and the regeneration fails or times out, **Then** the existing session title remains unchanged and the user receives a brief, non-blocking notification that title regeneration could not complete.

---

### Edge Cases

- **First message is an image with no text**: When a user sends only one or more attached images without accompanying text, the provisional and fallback titles produce a concise descriptive label (such as the cleaned image filename or attachment summary) rather than an empty string or raw data, and background generation still produces a meaningful short title when image context is available.
- **First message is a slash command or pasted stack trace**: Prompts beginning with command syntax (e.g., `/speckit-specify ...`), long code blocks, URLs, or multi-line error logs strip formatting and command noise for the provisional title and yield a short plain-language topic title from automatic generation rather than raw syntax noise or truncated punctuation.
- **First message is a trivial greeting ("hello", "hi", "hey there")**: Studio detects low-information greetings and allows a single automatic refinement when the user sends a substantive follow-up prompt, while never repeatedly churning titles on later turns.
- **Native title arrives while background title generation is in flight**: Studio adopts the native agent title immediately and cancels or discards the in-flight background title request so the title does not flicker twice.
- **Session closed, archived, or deleted while title generation is in flight**: Any pending title generation is cancelled immediately and its late result is discarded without reviving the session, logging noisy errors, or writing to a deleted session.
- **Concurrent sessions starting simultaneously**: Starting multiple sessions at the same time generates independent titles for each session without cross-contaminating titles between sessions or exhausting local resources.
- **Unusable or unsafe generated output**: Generated titles containing surrounding quotes, markdown formatting, line breaks, control characters, excessive length, or refusal/error boilerplate (such as "I cannot..." or "As an AI...") are sanitized or rejected in favor of the cleaned fallback title.
- **Regenerate title requested on an empty session or in read-only mode**: "Regenerate title" is disabled or hidden when a session has no user prompts yet or when Studio is in read-only mode.
- **Regenerate title requested while another title generation is already running**: Duplicate requests for the same session are coalesced or the older in-flight request is cancelled so only the latest request can update the title.
- **Offline or rate-limited agent**: If the background title request cannot run due to rate limits or temporary unavailability, it fails cleanly and leaves the fallback title intact without aggressive retries.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST decouple session title generation from the active conversation flow so that generating or updating a title never delays starting a turn, blocks streaming responses, cancels an active turn, or adds visible prompt/response entries to the user's conversation transcript.
- **FR-002**: System MUST adopt concise, sanitized session title updates emitted natively by an agent whenever automatic title generation is enabled and the session does not have a user-customized title, cancelling or superseding any in-flight background title generation for that session.
- **FR-003**: When automatic title generation is enabled and the agent has not already emitted a native session title, System MUST run an isolated, silent background title-summarization request using the same selected agent—separate from the live conversation so it never blocks the active turn or pollutes chat history—and fall back to a cleaned local title if the request fails, times out, or returns unusable text.
- **FR-004**: Immediately upon the first user message, System MUST display a cleaned, shortened provisional sidebar title derived locally from that message, then replace it in place once the meaningful short title arrives. Once a meaningful automatic title is set for a substantive prompt, System MUST stop automatic title updates for that session; if the first message was only a brief greeting with no task intent, System MUST allow one automatic title refinement on the next substantive user message.
- **FR-005**: System MUST format and validate every automatically obtained title before applying it: single line, stripped of surrounding quotes, markdown markers, and control characters, concise (target 3 to 7 words, hard maximum 60 characters for auto-generated titles, within the existing 120-character session title limit), non-empty, and rejecting refusal/meta-response text.
- **FR-006**: System MUST preserve manual user renames with strict precedence: once a user manually sets a custom title, neither native agent title updates nor in-flight or subsequent automatic title generation may overwrite it unless the user later explicitly triggers "Regenerate title".
- **FR-007**: System MUST update the sidebar and session header live when a generated, native, or regenerated title arrives, and persist the updated title so it survives workspace reloads and session reopens.
- **FR-008**: System MUST enforce strict execution bounds for background title generation: an explicit timeout, at most one active background title request per session, and automatic cancellation and resource cleanup when the session closes, archives, deletes, receives a native title, or is manually renamed.
- **FR-009**: System MUST fail gracefully when automatic background title generation fails, times out, or produces unusable output: retain the cleaned local fallback title, record structured diagnostic metadata without logging raw sensitive prompt contents, and never interrupt or fail the user's active conversation.
- **FR-010**: System MUST keep automatic title generation within the session's configured local or sandbox agent trust boundary and MUST NOT transmit session prompts to unconfigured third-party services.
- **FR-011**: System MUST provide user controls for automatic titling:
  - A persisted Studio preference toggle for automatic title generation, **enabled by default**; when disabled, new sessions keep their cleaned local titles without spawning background title generation or applying automatic title replacements.
  - A **"Regenerate title"** action in the session menu (unavailable in read-only mode or before any prompt has been sent) that triggers a fresh isolated background title request on demand, replaces the session's title upon success without disrupting active turns, and shows a brief non-blocking notice while preserving the existing title if regeneration fails.
- **FR-012**: System MUST produce clean provisional and fallback titles for noisy or non-text first messages—including image-only prompts, slash-command prompts, code blocks, URLs, and pasted stack traces—by stripping syntax/formatting clutter before shortening.

### Key Entities *(include if feature involves data)*

- **Session Title State**: Tracks a session's current display title, its source (provisional/fallback, agent-native, auto-generated, or user-customized), whether automatic generation is pending, completed, awaiting post-greeting refinement, or locked by a manual rename.
- **Title Generation Request**: A bounded, cancellable background unit of work tied to a single session and its selected agent that summarizes initial (or current, for on-demand regeneration) conversation intent into a short plain-text label without altering the primary conversation history.
- **Auto-Title Preference**: A persisted user setting controlling whether automatic title generation is active (default: enabled).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Starting a first prompt incurs zero perceptible delay (0 ms added blocking latency before the active agent begins processing the user's message) compared to the current flow.
- **SC-002**: 100% of active agent turns remain completely unaffected by automatic title generation—zero extra user/assistant turns appear in the conversation transcript, and zero active turns fail or cancel due to title-generation errors, timeouts, or on-demand regenerations.
- **SC-003**: For at least 90% of newly started sessions with substantive prompts (including long prompts, pasted logs, and slash commands), the sidebar displays a concise, topic-accurate title of 60 characters or fewer within 10 seconds of sending the prompt without manual renaming.
- **SC-004**: 100% of sessions whose first prompt is a brief greeting followed by a substantive task prompt refine their title automatically once to reflect the task prompt rather than remaining labeled with the greeting.
- **SC-005**: 100% of manually renamed sessions retain their user-defined title even when renamed while automatic title generation or native agent updates are still in flight.
- **SC-006**: 100% of title-generation failures, timeouts, or cancelled/deleted sessions leave zero orphaned background processes and retain a readable fallback sidebar title.
- **SC-007**: Users can disable automatic title generation in settings or trigger "Regenerate title" from the session menu in 2 clicks or fewer, with 100% of disabled sessions producing zero background title-generation invocations.

## Assumptions

- Studio's existing manual session rename capability and 120-character single-line title storage remain supported and unchanged for user-authored titles.
- Existing sessions created before this feature keep their already-stored titles untouched (no retroactive bulk renaming of historical sessions).
- Generated titles should match the primary language of the user's prompt when clear (e.g., an English prompt yields an English title; a prompt in another language yields a concise title in that language).
- Automatic title generation operates exclusively through the user's already-configured and available agent in Studio, without requiring separate API keys unless the user explicitly configures an agent that uses them.
- In read-only mode, existing titles render normally and manual rename and "Regenerate title" actions remain disabled or hidden.
- For on-demand "Regenerate title", using the session's recent substantive prompt context (or initial prompt context when only one turn exists) is sufficient without needing to persist full conversation transcripts outside the agent runtime.

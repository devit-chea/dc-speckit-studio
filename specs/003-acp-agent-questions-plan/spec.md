# Feature Specification: Answer Agent Questions & Follow Agent Task Plans

**Feature Branch**: `003-acp-agent-questions-plan`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "Currently our ACP and web has no way to handle original harness task todo or questions prompt from agent to respond to it yet. Let's check the specification of ACP to implement in our speckit-studio." (Screenshot: a Google Antigravity session in Spec Kit Studio where the agent runs `ask_question` with four numbered options and the tool call spins indefinitely with no way to answer.)

## Context: What exists today

- **Permission requests** (agent asks "may I run this tool?") already reach the web chat and can be answered.
- **Agent task plans** (the agent's to-do list) are received, but they only show inside the Spec Canvas side panel. When the canvas is collapsed they are invisible, and the conversation never shows them.
- **Agent questions** are not supported. The Agent Client Protocol defines a way for an agent to ask the user a structured question: a short form (free text, number, yes/no, pick one, pick several) or a request to visit a link. Studio never tells agents it can answer such questions, so agents either can't ask or fall back to their own tools, which then hang. That is the stuck `ask_question` in the screenshot.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Answer a multiple-choice question from the agent (Priority: P1)

While working, the agent needs a decision ("What kind of middleware would you like me to code?") and offers options. The user sees the question in the conversation, picks an option (or types their own answer when allowed), submits, and the agent continues with that answer.

**Why this priority**: Without it the agent blocks indefinitely and the session is effectively dead. This is the exact failure in the report.

**Independent Test**: Start a session with an agent that asks a structured single-choice question. Verify the question appears with its options, that submitting one resumes the agent, and that the agent's next output reflects the chosen option.

**Acceptance Scenarios**:

1. **Given** a running session, **When** the agent asks a question with a list of choices, **Then** the conversation shows the question text and every choice as a selectable option, with any option the agent marks as recommended visibly flagged.
2. **Given** a question with choices is displayed, **When** the user selects one and submits, **Then** the answer is delivered to the agent, the question is shown as answered with the chosen value, and the agent resumes.
3. **Given** a question is displayed, **When** the user chooses "Skip" (decline), **Then** the agent is told the user declined and the question is shown as declined.
4. **Given** a question is displayed, **When** the user cancels the turn, **Then** the pending question is closed as cancelled and the agent is informed.
5. **Given** a question is pending, **When** the user reloads the page or opens the session in another tab, **Then** the same pending question is shown and can still be answered exactly once.

---

### User Story 2 - Answer a multi-field question form (Priority: P2)

The agent asks for several pieces of information at once, such as a feature name (text), a target port (number), "include tests?" (yes/no) and which platforms to support (pick several). The user fills in the form, sees clear validation errors for missing required fields or out-of-range values, and submits.

**Why this priority**: Covers the rest of the protocol's question types. It's less common than a single choice but needed for full protocol support.

**Independent Test**: Trigger a question containing one field of each supported type, including required and optional fields with constraints. Verify each renders with the correct input, validation blocks invalid submission, and the agent receives correctly typed values.

**Acceptance Scenarios**:

1. **Given** a question with multiple fields, **When** it is displayed, **Then** each field shows its label, description, default value (if any), and a required marker where applicable.
2. **Given** a required field is empty or a value violates a stated limit (length, min/max, pattern, number of selections), **When** the user tries to submit, **Then** submission is blocked and the specific field shows an explanatory message.
3. **Given** valid input, **When** the user submits, **Then** the agent receives each value in its declared type (text, number, true/false, or list of choices).

---

### User Story 3 - See the agent's task plan in the conversation (Priority: P2)

As the agent works through a multi-step task, the user sees its to-do list (pending / in progress / done, with priority) in the conversation, updated live, without needing to open the Spec Canvas.

**Why this priority**: The data is already arriving and only shows in a side panel. Making it visible gives the user oversight of long runs at low cost.

**Independent Test**: Run a session where the agent publishes and then updates a plan, with the canvas collapsed. Verify the plan is visible from the conversation and reflects each update.

**Acceptance Scenarios**:

1. **Given** the agent publishes a plan, **When** the canvas is collapsed, **Then** the plan is still visible from the conversation view, showing progress (e.g., "2 of 5 done") and the current in-progress item.
2. **Given** the agent sends an updated plan, **When** it arrives, **Then** the displayed plan is replaced entirely by the new one (no stale entries remain).
3. **Given** a session is reopened from history, **When** it loads, **Then** the most recent plan for that session is shown.

---

### User Story 4 - Complete a "visit this link" request (Priority: P3)

The agent needs the user to do something outside Studio, such as signing in to a service or authorizing access, and sends a link with an explanation. The user sees the destination clearly, opens it deliberately, and then confirms done, declines or cancels.

**Why this priority**: Rare in today's harnesses, but part of the protocol. It's also the safe path for anything sensitive, which must never be collected through a form.

**Independent Test**: Trigger a link request and verify the destination domain is displayed before opening, that opening only happens on explicit user action, and that accept, decline and cancel each reach the agent.

**Acceptance Scenarios**:

1. **Given** a link request, **When** displayed, **Then** the user sees the agent's message and the full destination domain, and nothing opens automatically.
2. **Given** the user opens the link and finishes, **When** the agent reports completion, **Then** the request is marked complete without further user action.
3. **Given** the link is not a secure web address, **When** displayed, **Then** it is shown as unsafe and cannot be opened from Studio.

---

### Edge Cases

- **Agent stops waiting**: the agent withdraws or times out the question, or the session ends or the agent process exits while a question is pending. The question is shown as closed and can no longer be submitted.
- **Several questions pending at once**: each is shown separately and answered independently, in arrival order.
- **Double submission**: two tabs answer the same question. Only the first answer counts, and the second tab sees "already answered" plus the recorded value.
- **Unknown question type or field type**: shown as unsupported with only Decline/Cancel available, so the agent is never left hanging.
- **Question tied to a specific tool call**: shown next to that tool call rather than detached.
- **Agent uses its own question tool instead of the protocol** (the screenshot case): out of scope. Studio supports only the standard protocol question and relies on harnesses using it once Studio advertises support. Harness-specific tools (e.g., Antigravity's `ask_question`) are still shown as ordinary tool calls. Planning MUST verify whether Antigravity switches to the standard question once support is advertised; if it doesn't, that gap becomes a follow-up feature.
- **Empty plan**: an empty plan update clears the displayed plan.
- **Very long plans** (e.g., 50+ entries): the display stays readable, with the current item easy to find.

## Requirements *(mandatory)*

### Functional Requirements

**Questions (structured prompts from the agent)**

- **FR-001**: Studio MUST tell connected agents during session setup that it can answer structured questions, both form questions and link requests.
- **FR-002**: Studio MUST show each agent question in the session's conversation at the moment it is asked, including the agent's message.
- **FR-003**: Studio MUST support these field types: free text (including email, web address, date and date-time formats), number, whole number, yes/no, single choice from a list (with optional labels per choice), and multiple choice from a list.
- **FR-004**: Studio MUST enforce the constraints the agent declares (required, min/max length, pattern, min/max value, min/max number of selections) before allowing submission, and pre-fill declared defaults.
- **FR-005**: Users MUST be able to respond with exactly one of: **Submit** (with values), **Decline**, or **Cancel**. Each outcome is delivered to the agent.
- **FR-006**: A question MUST be answerable at most once. Later attempts get a clear "already answered/closed" result.
- **FR-007**: Pending questions MUST survive page reloads and be visible from any open view of the same session.
- **FR-008**: When the agent withdraws a question, finishes a link request, or the session ends, Studio MUST mark the question closed and disable input.
- **FR-009**: After resolution, the conversation MUST keep a record of the question and its outcome (answered with values / declined / cancelled / closed by agent).
- **FR-010**: For link requests, Studio MUST show the destination domain, MUST only open the link on explicit user action, and MUST refuse to open non-secure addresses.
- **FR-011**: Questions of unknown or malformed type MUST still be closeable (Decline/Cancel) so the agent is never blocked by Studio.
- **FR-012**: The session list MUST show when a session is waiting on the user (question or permission pending), so the user can find blocked sessions.

**Task plans**

- **FR-013**: The agent's current plan MUST be visible from the conversation view regardless of whether the Spec Canvas is open.
- **FR-014**: The plan display MUST show each entry's text, status (pending / in progress / completed) and priority, plus overall progress.
- **FR-015**: Each plan update MUST fully replace the previous plan.
- **FR-016**: When a session is reopened and the agent replays its history, the latest replayed plan MUST be shown. *(Amended during planning, 2026-11-28: Studio stores no conversation content (feature 002), so agents that only resume without replay show no plan until they send a new one. See research R6a.)*

### Key Entities

- **Agent Question**: a request from the agent for user input. Attributes: id, session, optional related tool call, kind (form or link), message, fields (for forms), destination (for links), state (pending, answered, declined, cancelled, closed-by-agent), response values, created/resolved time.
- **Question Field**: one input within a form question. Attributes: key, type, title, description, required, default, constraints, choices.
- **Agent Plan**: the agent's current to-do list for a session. It's an ordered list of **Plan Entries** (content, status, priority), replaced wholesale on each update.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of sessions where an agent asks a standard question, the user can answer it and the agent resumes. Zero sessions stay stuck on a question the user cannot respond to.
- **SC-002**: A question appears in the conversation within 1 second of the agent asking it, under normal local conditions.
- **SC-003**: A user can answer a single-choice question in 2 interactions or fewer (select, submit).
- **SC-004**: Every supported field type round-trips with the correct value type in a test matrix covering all types and constraints.
- **SC-005**: With the Spec Canvas collapsed, the user can still see the plan's progress and the current in-progress item from the conversation view.
- **SC-006**: After a page reload, 100% of pending questions are still shown and answerable.

## Assumptions

- The standard to follow is the Agent Client Protocol's user-elicitation capability (form and link modes, with accept/decline/cancel responses) as shipped in the protocol library version Studio already uses. This part of the protocol is marked **unstable**, so it may change and support should be easy to update.
- Plans use the protocol's existing plan update, which Studio already receives. This feature only changes where and how plans are shown.
- Permission requests already work and are out of scope, apart from the shared "waiting on you" indicator (FR-012).
- Studio never asks for passwords, tokens or other secrets through form questions. Agents are expected to use link requests for sensitive flows, per protocol guidance. Form answers are stored with the session transcript like ordinary messages.
- Questions are answered only by the user operating the session. There is no multi-user assignment.
- Only the standard protocol question mechanism is supported. No per-harness detection of custom question tools and no generic "reply in chat" fallback (decided 2026-11-28).
- Notifications outside the browser (desktop or email alerts for pending questions) are out of scope.

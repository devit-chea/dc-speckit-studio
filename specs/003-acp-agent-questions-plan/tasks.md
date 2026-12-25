---

description: "Task list for feature 003: answer agent questions & follow agent task plans"
---

# Tasks: Answer Agent Questions & Follow Agent Task Plans

**Input**: Design documents from `/specs/003-acp-agent-questions-plan/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/gateway-questions-api.md, quickstart.md

**Tests**: Included. The plan's Constitution Check (user's global SWE 2.0 rules) requires failing tests first. Within each story, write the tests, watch them fail, then implement.

**Organization**: Tasks are grouped by user story, so each story can be built and verified on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on incomplete tasks)
- **[Story]**: US1–US4 map to spec.md user stories 1–4
- Field constraints are cited as `data-model.md Entity.field` and are not restated

## Path Conventions

- Gateway: `apps/speckit-acp/src/`, tests in `apps/speckit-acp/test/`
- Web: `apps/speckit-web/src/`, tests co-located as `*.test.ts`
- Validation case table: `contracts/gateway-questions-api.md` §B "Validation rules: the shared case table" (cases #1–#15)

---

## Phase 1: Setup

**Purpose**: Settle the one open unknown (research R2) before building on it.

- [X] T001 Run the agy spike (quickstart.md step 0). In `apps/speckit-acp/src/session.ts`, change the `initialize` call to send `clientCapabilities: { elicitation: { form: {}, url: {} } }`. Run `agy acp` through Studio with the prompt `code me the code of middleware`. Record whether `elicitation/create` arrives, or only an `ask_question` tool call, in `specs/003-acp-agent-questions-plan/research.md` R2. Keep the capability change.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: Shared types, events, error shape and test fixtures that every question story needs.

**⚠️ CRITICAL**: US1, US2 and US4 depend on this phase. US3 (plans) does not and can start right after Phase 1.

- [X] T002 [P] Add the question types to `apps/speckit-acp/src/protocol.ts`:
  - `Question`, `QuestionField`, `QuestionOutcome`, `QuestionResponse`, per `data-model.md` §1–§3. Cover every field of `Question` and `QuestionField` with the listed types and unions, e.g. `data-model.md Question.mode`, `QuestionField.kind`, `QuestionField.format`.
  - The `question_request` and `question_resolved` bodies on `GatewayEventBody` (`data-model.md` §5).
  - `pendingQuestions: number` on `SessionSummary` (`data-model.md SessionSummary.pendingQuestions`).
- [X] T003 [P] Add an optional `details?: Record<string, unknown>` to `GatewayError` in `apps/speckit-acp/src/sessions.ts`, and set `pendingQuestions: 0` on history-row summaries (around `sessions.ts:305`). Pass `details` through `sendError` in `apps/speckit-acp/src/server.ts`, so errors become `{ error: { code, message, details? } }` (contract §B).
- [X] T004 [P] Mirror the T002 types in `apps/speckit-web/src/acp/types.ts`: `Question`, `QuestionField`, `QuestionOutcome`, `QuestionResponse`, the two new `GatewayEvent` variants, and `SessionSummary.pendingQuestions`.
- [X] T005 [P] Add a `respondQuestion(sessionId, questionId, response: QuestionResponse)` method to `apps/speckit-web/src/acp/gateway-client.ts`. It POSTs `/v1/acp/sessions/:id/questions/:questionId` the same way `respondPermission` does, and surfaces `error.code` and `error.details` to callers (contract §C).
- [X] T006 Extend `apps/speckit-acp/test/fixtures/fake-agent.mjs`:
  - When the prompt contains `ask <scenario>`, call `ctx.client.request(methods.client.elicitation.create, …)` with a fixture for that scenario:
    - `choice`: one single-choice field with 4 `oneOf` options, one titled "(Recommended) …";
    - `form`: one field of every kind;
    - `url`: `https://example.com/auth`;
    - `http`: `http://example.com`;
    - `withdraw`: abort its own request via `cancellationSignal` after 50 ms;
    - `weird`: `mode: "_custom"`.
  - Echo the response as `elicitation: <action> <JSON content>` in the reply text.
  - For `url` after accept, send `elicitation/complete`.
  - Advertise nothing new on the agent side.
- [X] T007 Add the question plumbing to `apps/speckit-acp/src/session.ts`, without per-kind logic yet:
  - `pendingQuestions` and `resolvedQuestions` maps (state per `data-model.md` §4).
  - `"question_request"` and `"question_resolved"` added to `LIFECYCLE_EVENTS`.
  - `pendingQuestions` in `summary()`.
  - `cancel()` and `close()` answer every pending question with `{ action: "cancel" }`. Emit outcome `cancelled` on cancel and `closed` on close.
  - A `resolveQuestion(questionId, response)` method that returns `"ok" | "not_found" | "closed" | "unsupported"` or field errors.

**Checkpoint**: The types compile in both apps, and the fake agent can ask questions. Story work can begin.

---

## Phase 3: User Story 1 — Answer a multiple-choice question (Priority: P1) 🎯 MVP

**Goal**: An agent's single-choice question appears in the chat and can be submitted, declined or cancelled exactly once. Its answer reaches the agent. It survives reloads and works across tabs, and the session list shows "needs you" while it waits.

**Independent Test**: With the fake agent, prompt `ask choice`. Pick an option and submit, and the agent reply echoes it. Repeat with Decline, Stop, a reload while pending, and two tabs (quickstart §2 rows 1, plus the pending-question bullets).

### Tests for User Story 1 ⚠️ (write first, must fail)

- [X] T008 [P] [US1] Add tests to the new `apps/speckit-acp/test/questions.test.ts`:
  - `normalizeElicitation` maps an `enum` and a `oneOf` string property to `single_choice` with `choices` (`data-model.md QuestionField.choices`).
  - It keeps `toolCallId` (`data-model.md Question.toolCallId`).
  - It truncates nothing but marks the request `unsupported` when `message` is over its limit, when there are more than 200 choices, or when the mode is unknown (`data-model.md Question.message`, `Question.mode`, `Question.unsupportedReason`).
  - Validation cases #1, #11, #12, #14 and #15.
- [X] T009 [P] [US1] Add question tests to `apps/speckit-acp/test/gateway.test.ts`:
  - **ask choice**: accept → 200 → the agent echoes `accept {"choice":…}`, then `question_resolved` with outcome `accepted` and content.
  - **Decline** → `decline`.
  - **Cancel turn** → the agent gets `cancel`, with outcome `cancelled`.
  - **Second answer** → `409 question_closed` with `details.outcome`.
  - **Unknown questionId** → `404 question_not_found`.
  - **ask withdraw** → outcome `withdrawn`, and a later POST gets 409.
  - **Close the session while pending** → outcome `closed`.
  - **ask weird** → accept gets `409 question_unsupported`, while decline gets 200.
  - **Read-only token** → 403.
  - **Reconnect with `?after=0`** → the pending question is replayed and still answerable.
  - **Summary** → `pendingQuestions` is 1 while pending and 0 after.
- [X] T010 [P] [US1] Add tests to `apps/speckit-web/src/acp/transcript.test.ts`:
  - `question_request` appends a `question` item.
  - `question_resolved` sets `resolution` with outcome and content.
  - Replaying the same seq is a no-op (`data-model.md` §7).
- [X] T011 [P] [US1] Add tests to `apps/speckit-web/src/acp/session-activity.test.ts`: `pendingQuestions > 0` with no pending permissions gives `"needs-you"`.
- [X] T012 [P] [US1] Add tests to the new `apps/speckit-web/src/acp/question-form.test.ts`:
  - `initialValues(question)` uses defaults that pass their field's rules and drops invalid ones (`data-model.md QuestionField.defaultValue`).
  - `validateAnswer` passes cases #1, #11, #12, #14 and #15.

### Implementation for User Story 1

- [X] T013 [US1] Create `apps/speckit-acp/src/questions.ts` (pure, no I/O):
  - `normalizeElicitation(request): Question` with a `questionId` from `crypto.randomUUID()` (`data-model.md Question.questionId`).
  - Handle form mode with `single_choice` fields from `enum` or `oneOf` (`data-model.md QuestionField.key`, `QuestionField.title`, `QuestionField.isRequired`, `QuestionField.choices`).
  - Mark anything else `unsupported` with a reason. This includes other field kinds until US2, URL mode until US4, unknown modes, and the research R7 size limits (`data-model.md Question.message`, `Question.fields`).
  - `validateAnswer(question, response)` returns `{ content } | { fieldErrors }` for the US1 rules (data-model §3 rules 1, 3, 4, and the single_choice part of 5).
- [X] T014 [US1] Wire elicitation into `apps/speckit-acp/src/session.ts`:
  - Register `.onRequest(methods.client.elicitation.create, (ctx) => this.askQuestion(ctx))`.
  - `askQuestion` normalizes the request, stores the resolver, and emits `question_request`.
  - On `ctx.signal` abort: if the question is still pending, mark it `withdrawn` (or `closed` when the session is closing) and emit `question_resolved`.
  - `resolveQuestion` validates through `questions.ts`, answers the agent, and emits `question_resolved`, including `content` only for accepted form answers (`data-model.md` §5).
  - Never log answer content (research R10).
- [X] T015 [US1] Add `POST /v1/acp/sessions/:id/questions/:questionId` to `apps/speckit-acp/src/server.ts`:
  - Apply `requireWrite` and `requireVisibleSession`.
  - Parse the body: `action` ∈ accept/decline/cancel, `content` an optional plain object, body ≤ 256 KB.
  - Map `resolveQuestion` results to 200, `400 invalid_answer` (with `details.fields`), `404 question_not_found`, `409 question_closed` (with `details.outcome`), and `409 question_unsupported` (contract §B table).
- [X] T016 [P] [US1] Create `apps/speckit-web/src/acp/question-form.ts` (pure):
  - `initialValues(question)` and `validateAnswer(question, values) → { content, fieldErrors }`, mirroring T013's rules for `single_choice`, required and unknown keys.
  - Empty optional values are omitted from `content`.
- [X] T017 [US1] Reduce the new events in `apps/speckit-web/src/acp/transcript.ts`:
  - Add `{ kind: "question"; id; question; resolution }` to `TranscriptItem`.
  - `question_request` appends the item; `question_resolved` updates it by `questionId` (`data-model.md` §7).
- [X] T018 [P] [US1] Make `sessionActivity` in `apps/speckit-web/src/acp/session-activity.ts` return `"needs-you"` when `pendingPermissions + pendingQuestions > 0` (FR-012, contract §C).
- [X] T019 [US1] Add a `respondQuestion(questionId, response)` action to `apps/speckit-web/src/acp/use-agent-session.ts`, following `respondPermission`:
  - Call `gatewayClient.respondQuestion`.
  - Return the error so the card can show `invalid_answer` field messages.
  - Show `question_closed` as "Already answered".
- [X] T020 [P] [US1] Create `apps/speckit-web/src/components/agent/question-fields.tsx`. Render a `single_choice` field as an Astryx `RadioList` with a label, a description and a required marker inside `Field`. Use option titles verbatim; "(Recommended)" comes from the agent (research R3). Other kinds are added in US2.
- [X] T021 [US1] Create `apps/speckit-web/src/components/agent/question-card.tsx`:
  - **Pending form**: `Banner` with the message (plain text), `QuestionFields`, and Submit / Decline / Cancel buttons. Validate on submit with `validateAnswer` and show field errors. Disable everything when `isReadonly` or while submitting.
  - **Unsupported**: the `unsupportedReason`, with Decline and Cancel only.
  - **Resolved**: a one-line `ChatSystemMessage`, e.g. "Answered: <choice labels>", "Declined", "Cancelled", "Withdrawn by the agent" or "Closed" (FR-009).
  - Keyboard: Enter submits and every control is focusable.
- [X] T022 [US1] Render `question` items in `apps/speckit-web/src/components/agent/conversation-view.tsx`. Add `"question"` to `ReplyPart`'s kinds, render `QuestionCard`, and thread `onRespondQuestion` from `agent-chat-page.tsx`, the same way `onRespond` is threaded for permissions.

**Checkpoint**: The MVP works. Run `pnpm --filter speckit-acp test` and `pnpm --filter @speckit-rest/web test`, then quickstart §2 row `ask choice` and the pending-question bullets.

---

## Phase 4: User Story 2 — Answer a multi-field question form (Priority: P2)

**Goal**: Every field type renders and is validated in both places, and the agent receives correctly typed values.

**Independent Test**: Prompt `ask form`. Submitting empty or out-of-range values shows per-field errors. Valid input reaches the agent as text, number, boolean and string[] (quickstart §2 row `ask form`).

### Tests for User Story 2 ⚠️

- [X] T023 [P] [US2] Extend `apps/speckit-acp/test/questions.test.ts`:
  - Normalization of `text` (with `format`), `number`, `integer`, `boolean` and `multi_choice` (plain and titled items).
  - A pattern that won't compile is dropped (`data-model.md QuestionField.pattern`).
  - `maxLength` is capped at 10,000 (`data-model.md QuestionField.maxLength`).
  - All 15 validation cases.
- [X] T024 [P] [US2] Extend `apps/speckit-web/src/acp/question-form.test.ts` with all 15 validation cases.
- [X] T025 [P] [US2] Add an `ask form` test to `apps/speckit-acp/test/gateway.test.ts`: an invalid accept gets `400 invalid_answer` with `details.fields`, and a valid accept reaches the agent with JSON-typed values.

### Implementation for User Story 2

- [X] T026 [US2] Extend `normalizeElicitation` and `validateAnswer` in `apps/speckit-acp/src/questions.ts` to the kinds `text`, `number`, `integer`, `boolean` and `multi_choice` (data-model §3 rules 4–5). The constraints are:
  - `data-model.md QuestionField.format`
  - `QuestionField.minLength`, `QuestionField.maxLength`
  - `QuestionField.pattern` (research R5: `new RegExp(p, "u")`; check length before testing the regex; log only session id and field key when a pattern fails to compile)
  - `QuestionField.minimum`, `QuestionField.maximum`
  - `QuestionField.minItems`, `QuestionField.maxItems`
  - `QuestionField.defaultValue`
  - Enforce the 50-field limit (research R7).
- [X] T027 [P] [US2] Mirror the T026 rules in `apps/speckit-web/src/acp/question-form.ts`.
- [X] T028 [US2] Extend `apps/speckit-web/src/components/agent/question-fields.tsx` with one Astryx control per kind:
  - `text`: `TextInput`; `TextArea` when `maxLength` is over 200 or absent; `DateInput` for `date`; `DateTimeInput` for `date-time`.
  - `number` / `integer`: `NumberInput`, with step 1 for integer and min/max set.
  - `boolean`: `Switch`.
  - `multi_choice`: `CheckboxList`.

  Each sits in a `Field` with its label, description, required marker and error text.
- [X] T029 [US2] Update `apps/speckit-web/src/components/agent/question-card.tsx`:
  - Show the form `title` and `description` (`data-model.md Question.title`, `Question.description`).
  - Show per-field errors returned by the gateway (`invalid_answer` `details.fields`) as well as local ones.
  - In the resolved summary, show "key: value" pairs for multi-field answers.

**Checkpoint**: US1 and US2 pass their tests and quickstart rows.

---

## Phase 5: User Story 3 — See the agent's task plan in the conversation (Priority: P2)

**Goal**: The plan is visible above the composer whether or not the Spec Canvas is open, with progress, the current item, and each entry's status and priority.

**Independent Test**: Collapse the Spec Canvas and prompt `plan`. The strip shows "Plan · 1 of 3" and the current item, and updates live (quickstart §2 row `plan`).

**Depends on**: Phase 1 only. It can run in parallel with Phase 2–4.

### Tests for User Story 3 ⚠️

- [X] T030 [P] [US3] Add tests to `apps/speckit-web/src/acp/transcript.test.ts`:
  - A second `plan` update replaces the first entirely.
  - An empty `plan` update clears it (`data-model.md` §8, FR-015).
- [X] T031 [P] [US3] Add tests to the new `apps/speckit-web/src/acp/plan-progress.test.ts`. `planProgress(entries)` returns `doneCount` and `currentEntry`: the first `in_progress` entry, else the first `pending`, else null (`data-model.md` §8, `PlanEntry.status`).

### Implementation for User Story 3

- [X] T032 [P] [US3] Create `apps/speckit-web/src/acp/plan-progress.ts`, the pure helper T031 tests.
- [X] T033 [US3] Create `apps/speckit-web/src/components/agent/agent-plan.tsx` by moving `AgentPlan` out of `spec-canvas.tsx`.
  - Make it a `Collapsible` strip:
    - **Collapsed** reads "Plan · {done} of {total}" plus the current entry text.
    - **Expanded** shows the full list, with a status icon *and* status text label (not color alone), a "high" priority `Badge` (`data-model.md PlanEntry.priority`), and strikethrough on completed entries.
  - Use a `ScrollableArea` with a max height for plans of 50+ entries.
  - Render nothing when the plan is empty.
- [X] T034 [US3] Mount `AgentPlan` above the composer in `apps/speckit-web/src/components/agent/agent-chat-page.tsx`, fed by `chat.live.transcript.plan`, and remove the `plan` prop passed to `SpecCanvas`.
- [X] T035 [US3] Remove the `AgentPlan` function, the `plan` prop and the now-unused imports from `apps/speckit-web/src/components/agent/spec-canvas.tsx`. Check with `pnpm --filter @speckit-rest/web typecheck`.
- [X] T036 [US3] Add a `plan` prompt to `apps/speckit-acp/test/fixtures/fake-agent.mjs` that sends two `plan` session updates (1 of 3 done, then 2 of 3), so quickstart §2 can be checked manually. A gateway test isn't needed, because plan updates already pass through untouched.

**Checkpoint**: The plan is visible with the canvas collapsed. Reopening a `replay`-mode session shows the last replayed plan (amended FR-016).

---

## Phase 6: User Story 4 — Complete a "visit this link" request (Priority: P3)

**Goal**: The user sees the link's domain, opens it deliberately (https only), and the agent gets accept, decline or cancel. The card then shows "Completed" when the agent confirms.

**Independent Test**: The `ask url` and `ask http` rows in quickstart §2.

### Tests for User Story 4 ⚠️

- [X] T037 [P] [US4] Extend `apps/speckit-acp/test/questions.test.ts`:
  - URL normalization sets `urlHost` and `isUrlSafe` (https → true; http, malformed or over 2,048 chars → false/unsupported) (`data-model.md Question.url`, `Question.urlHost`, `Question.isUrlSafe`, `Question.elicitationId`).
  - Accept with non-empty `content` is rejected (data-model §3 rule 2).
- [X] T038 [P] [US4] Add tests to `apps/speckit-acp/test/gateway.test.ts`:
  - `ask url`: accept → the agent gets `accept` → `elicitation/complete` → outcome `completed`.
  - `elicitation/complete` with an unknown id is ignored.
  - `ask http`: accept → `409 question_unsupported`, and decline → 200.
- [X] T039 [P] [US4] Add a test to `apps/speckit-web/src/acp/transcript.test.ts`: `accepted` followed by `completed` for the same `questionId` leaves the final resolution as `completed`.

### Implementation for User Story 4

- [X] T040 [US4] Add URL mode to `normalizeElicitation` and `validateAnswer` in `apps/speckit-acp/src/questions.ts` (research R8), covering the T037 fields.
- [X] T041 [US4] Handle URL mode in `apps/speckit-acp/src/session.ts`:
  - Register `.onNotification(methods.client.elicitation.complete, …)`. It finds the question by `elicitationId`; if its state is `accepted`, it sets the state to `completed` and emits `question_resolved`. Unknown ids are ignored.
  - Keep accepted URL questions in the state map until completed (`data-model.md` §4).
- [X] T042 [US4] Add the URL view to `apps/speckit-web/src/components/agent/question-card.tsx`:
  - Show the message and the `urlHost` prominently.
  - **Open**: calls `window.open(url, "_blank", "noopener,noreferrer")` and then `respondQuestion(accept)`. Nothing opens automatically.
  - **Unsafe**: show "Unsafe link (not https)"; Open is disabled.
  - **Accepted**: show "Waiting for the agent…"; **completed**: show "Completed".

**Checkpoint**: All four stories work on their own.

---

## Phase 7: Polish & cross-cutting

- [X] T043 [P] Document the elicitation capability, `POST …/questions/:questionId`, the `question_*` events, the in-memory-only answers and no-logging rule (research R10), and the rollback note (plan.md) in `apps/speckit-acp/README.md`.
- [X] T044 [P] Line-count check. `apps/speckit-acp/src/session.ts` should grow by no more than about 40 lines; if it grows more, move the question bookkeeping into `questions.ts`. `question-card.tsx` and `question-fields.tsx` should each stay at or under about 300 lines (plan Constitution Check).
- [ ] T045 Run the full ladder:
  1. `pnpm typecheck && pnpm test` at the repo root;
  2. quickstart §2, all rows plus the pending-question bullets;
  3. quickstart §3 with a live agent, if T001 showed one sends `elicitation/create`.

  Record anything that couldn't be verified in the PR description.
  - *Status (2026-11-28)*: step 1 passed per app (`tsc` + `vitest` in `apps/speckit-acp` and `apps/speckit-web`; root `pnpm` couldn't start in the agent shell). Step 3 passed: real `agy` 1.5.18 sent `elicitation/create`, the answer went through `AgentSession.answerQuestion`, and agy replied with the chosen option. **Step 2 (browser walkthrough) is still open**: the running gateway on :8766 predates this change and has to be restarted first.
- [X] T046 Self-review the diff against the plan's "Flagged for the user" items and the security gates. Check that no answer content appears in any log call (`grep -n "content" apps/speckit-acp/src/session.ts apps/speckit-acp/src/questions.ts`), and that URLs only open from a click handler.

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (T001)**: no dependencies; do it first.
- **Phase 2 (T002–T007)**: after T001. It blocks US1, US2 and US4.
- **US1 (Phase 3)**: after Phase 2. This is the MVP.
- **US2 (Phase 4)**: after US1. It extends `questions.ts`, `question-form.ts`, `question-fields.tsx` and `question-card.tsx`.
- **US3 (Phase 5)**: after T001 only. It's independent of the question work and touches different files, except `fake-agent.mjs` (T036; do it after T006) and `transcript.test.ts` (T030; coordinate with T010 and T039).
- **US4 (Phase 6)**: after US1. It's independent of US2, but both edit `questions.ts` and `question-card.tsx`, so run them one after the other, not in parallel.
- **Polish (Phase 7)**: after the stories you intend to ship.

### Within each story

The tests come first and must fail. Then the order is: gateway pure logic (`questions.ts`), then gateway wiring (`session.ts`, `server.ts`), then web pure logic, then the web UI.

### Task-level dependencies

| Task | Depends on |
|---|---|
| T007 | T002, T003 |
| T013 | T002 |
| T014 | T007, T013 |
| T015 | T003, T014 |
| T016, T017 | T004 |
| T019 | T005 |
| T020 | T016 |
| T021 | T019, T020 |
| T022 | T017, T021 |

## Parallel Opportunities

- **Phase 2**: T002, T003, T004 and T005 run in parallel (four different files). T006 can run in parallel with them.
- **US1 tests**: T008–T012 all run in parallel.
- **US1 implementation**: the gateway track (T013 → T014 → T015) runs in parallel with the web logic track (T016, T017, T018 [P]). The UI (T020 → T021 → T022) follows T016 and T019.
- **Across stories**: US3 (T030–T035) can be done by a second person or agent alongside Phases 2–4.

### Parallel example: User Story 1

```text
# Tests, all at once:
T008 apps/speckit-acp/test/questions.test.ts
T009 apps/speckit-acp/test/gateway.test.ts
T010 apps/speckit-web/src/acp/transcript.test.ts
T011 apps/speckit-web/src/acp/session-activity.test.ts
T012 apps/speckit-web/src/acp/question-form.test.ts

# Then two tracks:
Gateway: T013 → T014 → T015
Web:     T016 ∥ T017 ∥ T018 → T019 → T020 → T021 → T022
```

## Implementation Strategy

### MVP first (US1 only)

1. T001: the spike tells us whether agy benefits right away.
2. Phase 2, then Phase 3.
3. **Stop and validate**: quickstart `ask choice` plus the reload, two-tab and Stop checks. Any agent that sends single-choice questions is now unblocked.

### Incremental delivery

1. MVP (US1): questions with choices work, and other forms show as unsupported and can be declined.
2. Add US3 (plan strip). It's low risk and can ship alongside or right after the MVP.
3. Add US2 (all field types).
4. Add US4 (link requests).

Each step is an atomic commit or PR (`feat(acp): …`, `feat(web): …`) that leaves `main` deployable.

# Implementation Plan: Answer Agent Questions & Follow Agent Task Plans

**Branch**: `003-acp-agent-questions-plan` (spec dir; git is still on `002-agent-session-registry`) | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-acp-agent-questions-plan/spec.md`

## Summary

Agents can't ask Studio users questions today. The gateway tells agents during `initialize` that it can't answer them (`clientCapabilities: {}`), and the web has no UI for questions. Agent plans arrive, but they're only visible in the Spec Canvas.

This feature implements ACP **elicitation** end to end:

- **Gateway**:
  - Advertise `elicitation.form` and `elicitation.url`.
  - Handle `elicitation/create` and `elicitation/complete`.
  - Normalize each request into a `Question`.
  - Validate answers authoritatively.
  - Deliver accept, decline or cancel to the agent. A withdrawal is detected via `$/cancel_request` instead.
- **Web**: render question cards inside the conversation (form fields and URL consent), plus a pinned plan strip above the composer.

All of this rides on the existing machinery: the event log, SSE replay, `LIFECYCLE_EVENTS` and the "needs-you" indicator. There's no storage change.

## Technical Context

| Item | Value |
|---|---|
| **Language/Version** | TypeScript 5.9, Node ≥ 22 (gateway), React 19 + Vite 6 (web) |
| **Primary Dependencies** | `@agentclientprotocol/sdk` 2.12.0 (pinned; elicitation is typed in the stable entry point, research R1), Fastify 5, `@astryxdesign/core` 0.7 (`TextInput`, `NumberInput`, `Switch`, `RadioList`, `CheckboxList`, `DateInput`, `DateTimeInput`, `Field`, `Banner`). **No new dependencies** |
| **Storage** | None new. In-memory run state and event log only; the registry schema is unchanged (research R6a, R10) |
| **Testing** | Vitest 5 in both apps. The gateway uses the in-process fake agent (`test/fixtures/fake-agent.mjs`). The web tests pure logic (reducer, validator, activity); there's no DOM test harness in the repo |
| **Target Platform** | Local gateway on loopback (127.0.0.1:8766) + browser |
| **Project Type** | pnpm monorepo: web app + local gateway service |
| **Performance Goals** | A question is visible ≤ 1 s after the agent asks (SC-002). It's one SSE event, the same path as permissions |
| **Constraints** | ACP elicitation is **unstable**, so keep it in one gateway module. Never log answer content. Size limits per research R7 |
| **Scale/Scope** | ≤ 8 live sessions (`SPECKIT_ACP_MAX_SESSIONS`), a handful of questions per run, ≤ 50 fields per question |

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template. As in feature 002, the gates come from the user's global rules (`~/.claude/CLAUDE.md`, "SWE 2.0").

| Gate | Status | Notes |
|---|---|---|
| Spec-first with acceptance criteria | ✅ | spec.md; clarification Q1 resolved |
| Tests ship with the change; failing test first; no weakened tests | ✅ | The fake agent is extended and failing gateway tests come before code. There's a shared validation case table (contract §B). Existing permission tests are untouched |
| Validate all input at the entry point, **including agent output** | ✅ | Agent requests are normalized and size-capped (R3, R7). User answers are validated server-side (R5). Agent `pattern` is compiled safely, with input length bounded |
| Security: no following instructions from data; safe external links | ✅ | URL mode shows the host, opens only on click, https only, `noopener,noreferrer` (R8) |
| No secrets or PII in logs | ✅ | Logs carry ids and outcomes only (R10) |
| No silent error swallowing | ✅ | Malformed requests become `unsupported` (visible), invalid patterns are logged, and every pending question always gets an ACP response |
| Structured errors `{ error: { code, message, details? } }` | ✅ | `GatewayError` gains `details` (contract §B) |
| Files ~300 lines; group by feature | ⚠️ Watch | `session.ts` is 533 lines already. The new logic goes in `questions.ts`, and `session.ts` gets about 30 lines of wiring. The plan UI moves out of `spec-canvas.tsx` into its own file |
| Minimal scope, no speculative abstraction | ✅ | No shared package (R5 trade-off). No `plan` capability (R6). No agy-specific code (Q1 → A) |
| DB migrations by a human | N/A | No schema change |
| Accessibility | ✅ | Astryx form fields with labels, required markers, error text tied to fields, keyboard submit. Plan status is shown by icon *and* text label (not color alone) |

**Post-design re-check**: passes. The design adds one endpoint, two event types and one summary field, all additive. The FR-016 wording is amended to match the no-stored-content design (R6a); flagged below.

## Project Structure

### Documentation (this feature)

```text
specs/003-acp-agent-questions-plan/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── gateway-questions-api.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
apps/speckit-acp/
├── src/
│   ├── questions.ts          # NEW: normalize elicitation → Question, validateAnswer, size limits, URL safety (pure)
│   ├── question-desk.ts       # NEW (added during implementation): per-run pending/resolved questions and ACP responses,
│   │                         #   so session.ts only wires it in (+33 lines)
│   ├── session.ts            # CHANGED: advertise elicitation; onRequest(elicitation.create) / onNotification(elicitation.complete);
│   │                         #   pending + resolved question maps; resolveQuestion(); cancel()/close() answer pending with cancel;
│   │                         #   ctx.signal abort → withdrawn; pendingQuestions in summary; LIFECYCLE_EVENTS += question_*
│   ├── protocol.ts           # CHANGED: Question types, question_request / question_resolved events, pendingQuestions
│   ├── server.ts             # CHANGED: POST /v1/acp/sessions/:id/questions/:questionId
│   ├── sessions.ts           # CHANGED: GatewayError.details; pendingQuestions: 0 for history rows
│   └── (README.md)           # CHANGED: document questions + capability
└── test/
    ├── questions.test.ts     # NEW: normalization + shared validation table
    ├── gateway.test.ts       # CHANGED: question flows (quickstart §1)
    └── fixtures/fake-agent.mjs  # CHANGED: "ask choice|form|url|http|withdraw|weird", "plan" prompts

apps/speckit-web/src/
├── acp/
│   ├── types.ts              # CHANGED: Question, QuestionField, QuestionOutcome, events, pendingQuestions
│   ├── gateway-client.ts      # CHANGED: respondQuestion()
│   ├── question-form.ts       # NEW: initial values from defaults, validateAnswer (pure, mirrors gateway)
│   ├── question-form.test.ts  # NEW: shared validation table
│   ├── transcript.ts (+test) # CHANGED: "question" item; reduce question_request / question_resolved
│   ├── session-activity.ts (+test) # CHANGED: needs-you includes pendingQuestions
│   └── use-agent-session.ts    # CHANGED: respondQuestion action (mirrors respondPermission)
└── components/agent/
    ├── question-card.tsx      # NEW: pending form / URL / unsupported card + resolved one-line record
    ├── question-fields.tsx    # NEW: one Astryx control per QuestionField kind
    ├── agent-plan.tsx         # NEW (moved from spec-canvas.tsx): collapsible plan strip, progress, current item, priority
    ├── conversation-view.tsx  # CHANGED: render "question" items via QuestionCard
    ├── agent-chat-page.tsx     # CHANGED: plan strip above the composer; stop passing plan to SpecCanvas
    └── spec-canvas.tsx        # CHANGED: AgentPlan section removed
```

**Structure Decision**: Keep the existing monorepo layout.

- **Gateway**: the elicitation-specific logic lives in a new `questions.ts`, so the unstable protocol surface sits in one file. `session.ts` only wires it in.
- **Web**: question logic goes in `acp/question-form.ts` (pure, tested). The UI is split into `QuestionCard` (state and actions) and `QuestionFields` (inputs), which keeps both files small.

## Implementation Notes (order of work)

1. **Spike (quickstart step 0)**: advertise the capability and run agy once. Record the result in research R2.
2. **Gateway core, test-first**:
   - Extend the fake agent and write failing `questions.test.ts` and `gateway.test.ts` cases.
   - Then build `questions.ts`, the `session.ts` wiring, the protocol types, the endpoint, and `GatewayError.details`.
3. **Web logic, test-first**: `question-form.ts` (same case table), the transcript reducer, `sessionActivity`, and the client method.
4. **Web UI**: `QuestionFields`, then `QuestionCard`, then `ConversationView`. After that, move `AgentPlan` into the plan strip in `AgentChatPage`.
5. **Docs**: the gateway README (capability, endpoint, privacy note), and the spec FR-016 amendment (see below).
6. **Verification**: quickstart §1–3.

**Rollback plan**: purely additive and stateless.

- Reverting the commits restores `clientCapabilities: {}`, so agents stop sending questions. No data migration is involved.
- If an agent misbehaves with elicitation, the quickest mitigation is reverting the one-line capability change.

## Flagged for the user

- **FR-016 (restore plan on reopen)**:
  - The gateway doesn't store conversation content (feature 002 design), so the plan can only come back when the agent replays history (`replay` reopen mode).
  - For `resume`-only agents, no plan shows until the agent sends a new one.
  - The plan amends FR-016 to say this. Persisting plans would need a registry migration and a policy change, so it would be a separate feature (research R6a).
- **The agy outcome is unknown until the step 0 spike runs.**

## Complexity Tracking

No violations need justifying. The `session.ts` size is mitigated by keeping the new logic in `questions.ts`.

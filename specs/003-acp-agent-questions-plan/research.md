# Research: Answer Agent Questions & Follow Agent Task Plans

**Feature**: 003-acp-agent-questions-plan | **Date**: 2026-11-28

All findings were verified against the pinned SDK in the repo, `@agentclientprotocol/sdk@2.12.0` (`node_modules/.pnpm/@agentclientprotocol+sdk@2.12.0_zod@4.6.7/.../dist`). No new dependencies are needed.

## R1. Which ACP mechanism carries agent questions?

- **Decision**: Use ACP **elicitation**:
  - `elicitation/create` is a request from the agent to the client.
  - `elicitation/complete` is a notification from the agent to the client, sent when URL mode finishes.
  - The client opts in by sending `clientCapabilities.elicitation = { form: {}, url: {} }` in `initialize`.
- **Rationale**:
  - It's the only standard ACP way for an agent to ask the user something other than a permission choice.
  - The *stable* SDK entry point already types it. `methods.client.elicitation.create` and `.complete` exist, `ClientRequestHandlersByMethod` has `elicitation_create`, and `ClientCapabilities.elicitation` is in `v1/schema/types.gen.d.ts`. We keep importing from `@agentclientprotocol/sdk`, not `/unstable`.
  - The schema docs still mark the feature **UNSTABLE**. Keep all elicitation handling in one module (`questions.ts`) so a protocol change touches one file.
- **Alternatives considered**:
  - *Overloading `session/request_permission` options as answers*: rejected. Permission options can't carry free text or several fields.
  - *Harness-specific tool detection* (`ask_question`): out of scope (spec clarification Q1 → A).

## R2. Will Antigravity (`agy` 1.5.18) use elicitation once it's advertised?

- **Result (spike T001, 2026-11-28): YES.**
  - With `clientCapabilities.elicitation = { form: {}, url: {} }`, agy's `ask_question` tool sends a session-scoped `elicitation/create` that carries the tool call's `toolCallId`.
  - The payload is `mode: "form"`, `message: "The agent has 2 questions."`, with one property per question:
    - `q1`: `type: "string"` + `oneOf: [{ const: "1", title: "(Recommended) …" }, …]`;
    - `q1_other`: `type: "string"`, description "Optional free-form answer to: …";
    - no `required` list.
  - The tool call moves `in_progress → pending → in_progress → completed` around the request.
  - **Consequence**: the MVP must support single-choice and plain text fields together. A text-free MVP would mark agy's questions unsupported.
- **Original decision**: Unverified. This is the first implementation task (a spike), also listed as quickstart step 0.
  - It's checked by running `agy acp` with the new capability and asking for something ambiguous.
  - If agy still uses its own `ask_question` tool, this feature still ships, since it's protocol-correct and needed for other agents.
  - The agy gap is then reported as a follow-up feature, per the spec's edge case.
- **Rationale**: The screenshot shows agy calling its own tool. Studio currently sends `clientCapabilities: {}` (`session.ts:338`), so agy can't use elicitation even if it supports it. Only a live run can tell. That run uses the user's model account, so it was not done during planning.
- **Alternatives considered**: Reading agy's binary or docs. Not reliable, and closed source.

## R3. Request shape and what Studio supports

The type definitions (`v1/unstable/schema/types.gen.d.ts`) give the request shape:

- `CreateElicitationRequest` = `{ message, mode, _meta? }` plus a scope:
  - **Session scope**: `sessionId`, with an optional `toolCallId`.
  - **Request scope**: `requestId`, used before a session exists, e.g. during auth.
- **`mode: "form"`**: `requestedSchema` is a flat `ElicitationSchema`: `{ title?, description?, properties: { [key]: ElicitationPropertySchema }, required? }`.
- **`mode: "url"`**: `{ elicitationId, url }`.
- **Other `mode` values**: custom (`_`-prefixed) or reserved for future versions.

Property types:

| `type` | Variant | Constraints | Answer value |
|---|---|---|---|
| `string` | free text | `minLength`, `maxLength`, `pattern`, `format` ∈ {`email`,`uri`,`date`,`date-time`}, `default` | string |
| `string` + `enum` | untitled single choice | value ∈ enum | string |
| `string` + `oneOf: [{const,title,description?}]` | titled single choice | value ∈ consts | string |
| `number` / `integer` | numeric | `minimum`, `maximum` (inclusive), `default` | number (integer: whole) |
| `boolean` | yes/no | `default` | boolean |
| `array` + `items.enum` or titled items | multi choice | `minItems`, `maxItems`, `default[]` | string[] |
| anything else | unknown | — | → question marked **unsupported** (R7) |

Responses are `{ action: "accept", content? }`, `{ action: "decline" }` or `{ action: "cancel" }`.

- **Decision**: Support all of the types above. Treat request-scoped questions as belonging to the gateway session that owns the connection, because there's one agent connection per session.
- **"Recommended" options**: the protocol has no such flag. Agents write it in the option title, e.g. "(Recommended) …", and Studio shows titles verbatim. The spec's "recommended option visibly flagged" is therefore satisfied by the agent's own label. No extra parsing.

## R4. Detecting withdrawal (agent stops waiting)

- **Decision**: The handler's `ctx.signal` (on `ClientRequestContext`) aborts when the agent sends `$/cancel_request` for that request, and also when the connection closes.
  - On abort: drop the pending entry, still respond `{ action: "cancel" }` (ACP cancellation is cooperative, so the agent expects a response; verified in the SDK's `SendRequestOptions` docs), and emit `question_resolved` with outcome `withdrawn`.
  - Separately, the gateway's own `cancel()` and `close()` answer every pending question with `{ action: "cancel" }`. This mirrors how `pendingPermissions` is handled today (`session.ts:447-466`).
- **Rationale**: Uses the SDK's built-in cancellation. No timers and no polling.
- **Alternatives considered**: A client-side timeout. Rejected because the spec wants the agent, not Studio, to decide how long to wait.

## R5. Where answers are validated

- **Decision**: The **gateway is the authority**. It validates every `accept` against the stored, normalized schema and rejects invalid answers with `400 invalid_answer` and per-field messages. The browser runs the same rules on submit for instant feedback.
  - The rules are a small pure module on each side: `apps/speckit-acp/src/questions.ts` and `apps/speckit-web/src/acp/question-form.ts`.
  - Both test suites run the same case table (contracts §Validation rules).
- **Rationale**:
  - Answers are input to an agent that can edit files, and the user's rules require validating at the entry point.
  - The two apps share no runtime package today (the web has its own copy of the gateway types in `acp/types.ts`). Adding a shared package for ~100 lines is a bigger change than writing the logic twice, and "write it twice before abstracting" applies.
- **Trade-off**: The two copies can drift. The shared case table in the contract is the guard.
- **Pattern safety**: `pattern` comes from the agent, a local process the user launched. Patterns that fail to compile with `new RegExp(p, "u")` are dropped from the field, and a warning is logged with only the session id and field key. Input longer than 10,000 characters is rejected before any regex check, which bounds the cost of a slow pattern.

## R6. Plans: legacy `plan` or the newer `plan` capability?

- **Decision**:
  - Keep consuming the existing `sessionUpdate: "plan"` (entries, whole-list replacement), which Studio already reduces into `transcript.plan`.
  - **Don't advertise** the newer `clientCapabilities.plan`, which enables `plan_update`/`plan_removed` with several plans per session and Markdown plans. That's a follow-up.
- **Rationale**:
  - Advertising `plan` makes agents send Markdown and multi-plan updates, which would need new UI and data structures the spec doesn't ask for.
  - Agents that haven't been told about the capability keep sending the legacy `plan` update.
  - The legacy update has everything FR-013 to FR-015 need.
- **Placement**: Move `AgentPlan` out of `spec-canvas.tsx` into its own component. Show it as a collapsible plan strip pinned above the composer: collapsed it reads "Plan · 2 of 5 · ▸ current item", and expanded it shows every entry with status and priority. Remove it from the canvas so the plan appears in one place only.

### R6a. Restoring the plan on reopen (FR-016): a constraint found during planning

- The gateway **doesn't store conversation content**. That's a feature 002 decision: agents own history, and the registry only holds metadata.
- The plan can therefore only come back if the agent replays it:
  - **Reopen in `replay` mode (`session/load`)**: the agent replays history, including `plan` updates if it emitted them, and Studio shows the latest one.
  - **Reopen in `resume` mode**: there's no replay, so no plan is shown until the agent sends a new one.
- **Decision**: Implement FR-016 as "restored when the agent replays history", and amend the spec wording to match. Storing plans in the registry would mean a schema migration plus a decision to start keeping conversation content in the gateway, which reverses feature 002's design. That needs its own spec.
- **Flagged for the user** in the plan report.

## R7. Unsupported or malformed questions (FR-011)

- **Decision**: The gateway normalizes every request into a `Question` (data-model.md). A question is shown as **unsupported**, and only `decline` and `cancel` are accepted for it, when any of these hold:
  - its mode is unknown;
  - a property type is unknown;
  - `properties` is empty in form mode;
  - a size limit is exceeded (below).

  `accept` on an unsupported question returns `409 question_unsupported`. The agent always gets an answer.
- **Size limits** (they bound what the browser must render and what the server keeps in memory):

| Limit | Value |
|---|---|
| message | 4,000 chars |
| fields | 50 |
| choices per field | 200 |
| title/description | 500 chars |
| pattern | 500 chars |
| URL | 2,048 chars |
| text answer | 10,000 chars |

## R8. URL mode safety (FR-010)

- **Decision**:
  - The gateway parses `url` with `new URL()` and records `urlHost`. It sets `isUrlSafe = protocol === "https:"`.
  - The browser opens the link only when the user clicks Open, using `window.open(url, "_blank", "noopener,noreferrer")`, and then sends `accept`. Per the MCP/ACP URL elicitation semantics, `accept` means the user agreed to go.
  - The card then waits for `elicitation/complete` (outcome `completed`). Decline and cancel work as for forms.
  - Unsafe URLs can't be opened and can't be accepted: the gateway returns `409 question_unsupported` for `accept`.
- **Rationale**: Showing the domain before opening and requiring a deliberate click defends against phishing links from a misbehaving agent or an injected MCP server.
- **Alternatives considered**: Allowing `http://localhost` for local OAuth callbacks. Deferred until an agent actually needs it.

## R9. Waiting-on-you indicator (FR-012)

- **Decision**:
  - Add `pendingQuestions: number` to `SessionSummary`, mirroring `pendingPermissions` (live only, `0` for history rows).
  - Add `question_request`/`question_resolved` to `LIFECYCLE_EVENTS` so session lists refresh.
  - `sessionActivity()` returns `needs-you` when `pendingPermissions + pendingQuestions > 0`.
- **Rationale**: Reuses the existing indicator and list refresh path. No registry or schema change: the count isn't persisted, just like `pendingPermissions`.

## R10. Privacy of answers

- **Decision**:
  - Answers live only in the run's in-memory event log (`question_resolved.content`), so other tabs and reloads can show them (FR-007, FR-009).
  - They are never written to the registry or to logs. Gateway logs carry only session id, question id, mode and outcome.
  - Form questions aren't meant for secrets (spec assumption). Studio can't detect that reliably, so it doesn't try.
- **Rationale**: Matches how prompts and agent output are handled today, and follows the rule against logging user content.

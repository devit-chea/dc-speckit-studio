# Contract changes: speckit-acp questions & plans (feature 003)

This document lists only what changes from `specs/002-agent-session-registry/contracts/gateway-sessions-api.md`. Everything else stays the same. The only consumer is `apps/speckit-web`, and both ship together.

There are two interfaces:

- **ACP side** (the gateway acting as an ACP client towards agents);
- **HTTP/SSE side** (the gateway serving the web).

---

## A. ACP side

### `initialize` → `clientCapabilities` (changed)

```jsonc
{
  "elicitation": { "form": {}, "url": {} }   // NEW: was {}
  // fs, terminal, plan: still not advertised (research R6)
}
```

### Handled agent → client methods

| Method | Kind | Gateway behavior |
|---|---|---|
| `session/request_permission` | request | Unchanged |
| `elicitation/create` | request | **NEW.** Normalize to a `Question` (data-model §1) and emit `question_request`. The JSON-RPC response is held until the user responds, the turn is cancelled (`{action:"cancel"}`), or the session closes (`{action:"cancel"}`). If the agent sends `$/cancel_request` for it, the question is resolved as `withdrawn` and the gateway still responds `{action:"cancel"}`, because ACP cancellation is cooperative and the agent expects a response |
| `elicitation/complete` | notification | **NEW.** Find the URL-mode question by `elicitationId`. If its state is `accepted`, mark it `completed` and emit `question_resolved`. Unknown ids are ignored, as the protocol requires |
| `session/update` | notification | Unchanged. `plan` keeps passing through to the web inside `update` events |

Response sent to the agent:

| User/system action | ACP response |
|---|---|
| Submit (valid) | `{ "action": "accept", "content": { …values typed per field… } }` (form) / `{ "action": "accept" }` (url) |
| Decline | `{ "action": "decline" }` |
| Cancel, turn cancel, session close | `{ "action": "cancel" }` |

---

## B. HTTP/SSE side

### `SessionSummary` (additive)

```jsonc
{
  // ...all feature 002 fields...
  "pendingQuestions": 0      /* NEW: open questions on the live run; 0 when not live */
}
```

### SSE `event: gateway` bodies (additive)

```jsonc
{ "type": "question_request", "question": Question }                       // data-model §1
{ "type": "question_resolved", "questionId": "uuid",
  "outcome": "accepted|declined|cancelled|withdrawn|completed|closed",
  "content": { "key": "value" } }                                         // content only for accepted form answers
```

Both events are part of the replayable run log. A viewer that reconnects with `?after=<seq>` gets every pending and resolved question for the run (FR-007).

### `POST /v1/acp/sessions/:id/questions/:questionId` (**NEW**)

This answers a pending question. It needs a write token, and the session must be visible to the caller (same guards as `/permissions/:requestId`).

Request body:

```jsonc
{ "action": "accept", "content": { "kind": "Add a new Fastify hook", "withTests": true } }
{ "action": "decline" }
{ "action": "cancel" }
```

| Status | `error.code` | When |
|---|---|---|
| 200 `{ "ok": true }` | | The response was delivered to the agent. `question_resolved` follows on SSE |
| 400 | `invalid_input` | `action` is missing or unknown; the body or `content` isn't an object; the body is over 256 KB |
| 400 | `invalid_answer` | `accept` failed validation. `error.details.fields` maps field key → message, e.g. `{ "port": "Must be at most 65535" }`. Unknown keys appear under `"_unknown"` |
| 403 | `forbidden` | Read-only token |
| 404 | `session_not_found` / `question_not_found` | Unknown session, or a question id this run never issued |
| 409 | `question_closed` | The question is already accepted, declined, cancelled, withdrawn, completed or closed. `error.details.outcome` gives which |
| 409 | `question_unsupported` | `accept` on an `unsupported` question, or on a URL question with `isUrlSafe = false` |

Error shape stays `{ "error": { "code", "message", "details"? } }`. `GatewayError` gains an optional `details` field (the first endpoint to use it).

### Validation rules: the shared case table

Gateway (`questions.test.ts`) and web (`question-form.test.ts`) MUST both pass these cases:

| # | Field | Answer | Result |
|---|---|---|---|
| 1 | text, required | omitted / `""` | error "Required" |
| 2 | text, `maxLength: 5` | `"abcdef"` | error |
| 3 | text, `pattern: "^[a-z]+$"` | `"abc1"` | error |
| 4 | text, `format: email` | `"a@b"` | ok |
| 5 | text, `format: date` | `"2026-02-30"` | error |
| 6 | text, `format: date-time` | `"2026-11-28T19:04:00Z"` | ok |
| 7 | text, no maxLength | 10,001 chars | error |
| 8 | number, `minimum: 1, maximum: 10` | `10` / `10.5` | ok / error |
| 9 | integer | `3.2` | error |
| 10 | boolean | `"true"` (string) | error |
| 11 | single_choice `enum: [a,b]` | `"c"` | error |
| 12 | single_choice `oneOf` | `const` value | ok (title not accepted) |
| 13 | multi_choice `minItems: 1, maxItems: 2` | `[]` / `[a,b,c]` / `[a,a]` | error / error / error |
| 14 | any | extra key `zzz` | error under `_unknown` |
| 15 | optional text | omitted | ok, key absent from content |

---

## C. Web-internal contracts

These are not network APIs, but they are the boundaries the components rely on.

- `GatewayClient.respondQuestion(sessionId, questionId, response: QuestionResponse): Promise<{ ok: true }>`. It rejects with the gateway error, so the card can show `invalid_answer` field messages or the `question_closed` state.
- `validateAnswer(question, values) → { content, fieldErrors }` (`acp/question-form.ts`) is pure. The form card calls it on submit.
- `sessionActivity(summary)` returns `"needs-you"` when `pendingPermissions + pendingQuestions > 0`.

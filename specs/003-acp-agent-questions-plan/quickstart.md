# Quickstart: validate agent questions & plans

**Feature**: 003-acp-agent-questions-plan. See [contracts](./contracts/gateway-questions-api.md) and [data-model](./data-model.md) for the shapes referenced below.

## Prerequisites

- Node ≥ 22, pnpm 12, and dependencies installed (`pnpm install`).
- `speckit-rest` running, with at least one registered project.
- For the live checks: `agy` (1.5.18 verified on PATH) and/or `opencode`.

## 0. Spike: does Antigravity use standard questions? (do first, research R2)

1. Temporarily set `clientCapabilities: { elicitation: { form: {}, url: {} } }` in `apps/speckit-acp/src/session.ts` (`initialize` call). Leave the rest of the code unchanged.
2. Run `pnpm dev`, then open Agent chat with **Google Antigravity** in any project.
3. Send an ambiguous prompt: `code me the code of middleware`.
4. Read the gateway log:
   - **An incoming `elicitation/create`**: agy supports the standard method, and this feature fixes the screenshot case.
   - **Only `tool_call` updates titled `ask_question`**: agy doesn't use it. Record this in `research.md` R2 and open a follow-up. This feature still proceeds.
5. Keep the capability change. It's part of this feature anyway, and the gateway work that follows builds on it.

## 1. Automated checks

```bash
pnpm --filter speckit-acp typecheck && pnpm --filter speckit-acp test
pnpm --filter @speckit-rest/web typecheck && pnpm --filter @speckit-rest/web test
```

Expected: all green. New suites:

- **`apps/speckit-acp/test/questions.test.ts`**: normalization and the shared validation table (contract §B).
- **`apps/speckit-acp/test/gateway.test.ts`**: these flows against the extended fake agent:
  - single-choice accept;
  - form validation 400;
  - decline;
  - turn cancel → `cancel`;
  - agent withdraw → `withdrawn`;
  - session close → `closed`;
  - double answer → `409 question_closed`;
  - unsupported → `409 question_unsupported`;
  - URL accept → `completed`;
  - reconnect replay keeps the question answerable;
  - `pendingQuestions` count.
- **`apps/speckit-web/src/acp/question-form.test.ts`**: the same validation table.
- **`transcript.test.ts`** and **`session-activity.test.ts`** have new cases.

## 2. Manual check with the fake agent

The fake agent (`apps/speckit-acp/test/fixtures/fake-agent.mjs`) gains prompts that trigger each scenario. Register it with `SPECKIT_ACP_AGENTS_FILE`, as the gateway README shows, then:

| Prompt contains | Expect in the chat |
|---|---|
| `ask choice` | A question card with 4 options, one titled "(Recommended) …". Pick one and submit. The agent reply echoes the choice, and the card becomes a one-line "Answered: …" record |
| `ask form` | One input per field type. Submitting empty shows "Required" on required fields. Valid values reach the agent with the right types |
| `ask url` | A card showing the domain `example.com` and an **Open** button. Nothing opens automatically. After Open, the card says "Waiting for agent…" and then "Completed" |
| `ask http` | The domain is shown as unsafe. Only Decline and Cancel are available |
| `ask withdraw` | The card appears and then shows "The agent withdrew this question", with input disabled |
| `ask weird` | "This question type isn't supported", with Decline and Cancel only |
| `plan` | The plan strip above the composer shows "Plan · 1 of 3" and the current item. It updates live, and stays visible with the Spec Canvas collapsed |

While a question is pending:

- **Reload the page**: the card is still there and still answerable (SC-006).
- **Open the same session in a second tab and answer in one**: the other tab flips to answered. Submitting there shows "Already answered".
- **Session list**: shows "needs you" for that session (FR-012).
- **Press Stop**: the card shows Cancelled, and the agent receives `cancel`.

## 3. Live agents

Repeat the `ask choice` scenario with any harness that sends `elicitation/create`, per the step 0 results. Confirm the agent continues using the chosen answer.

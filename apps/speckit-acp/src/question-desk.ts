import type { CreateElicitationRequest, CreateElicitationResponse } from "@agentclientprotocol/sdk";
import type { GatewayEventBody, QuestionOutcome, QuestionResponse, QuestionValue, Question } from "./protocol.js";
import { normalizeElicitation, validateAnswer, type PatternWarning } from "./questions.js";

export type AnswerResult =
  | { status: "ok" }
  | { status: "not_found" }
  | { status: "closed"; outcome: QuestionOutcome }
  | { status: "unsupported" }
  | { status: "invalid"; fields: Record<string, string> };

interface PendingQuestion {
  question: Question;
  respond: (response: CreateElicitationResponse) => void;
}

export interface ResolvedQuestionRecord {
  question: Question;
  resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> };
}

const OUTCOME_BY_ACTION = { accept: "accepted", decline: "declined", cancel: "cancelled" } as const;

/**
 * The questions (ACP elicitations) of one agent run: each pending one holds the agent's request
 * open until the user answers, the turn is cancelled, the session closes, or the agent withdraws it.
 * Every question gets exactly one ACP response. Lifecycle: data-model.md §4.
 */
export class QuestionDesk {
  private readonly pending = new Map<string, PendingQuestion>();
  /** Final (or, for accepted links, latest) outcome of every question this run resolved. */
  private readonly outcomes = new Map<string, QuestionOutcome>();
  /** Accepted link questions waiting for the agent's `elicitation/complete`, by elicitationId. */
  private readonly awaitingCompletion = new Map<string, Question>();

  constructor(
    private readonly emit: (body: GatewayEventBody) => void,
    private readonly warn: PatternWarning,
    private readonly onResolved?: (record: ResolvedQuestionRecord) => void,
  ) {}

  get pendingCount(): number {
    return this.pending.size;
  }

  /** Handle `elicitation/create`; settles with the response to send back to the agent. */
  ask(params: CreateElicitationRequest, signal: AbortSignal): Promise<CreateElicitationResponse> {
    const question = normalizeElicitation(params, this.warn);
    return new Promise((respond) => {
      this.pending.set(question.questionId, { question, respond });
      // Cancellation is cooperative in ACP: the agent still expects a response after `$/cancel_request`.
      signal.addEventListener("abort", () => this.finish(question.questionId, { action: "cancel" }, "withdrawn"), { once: true });
      this.emit({ type: "question_request", question });
    });
  }

  /** The user's response, validated against the question before it reaches the agent. */
  answer(questionId: string, response: QuestionResponse): AnswerResult {
    const entry = this.pending.get(questionId);
    if (!entry) {
      const outcome = this.outcomes.get(questionId);
      return outcome ? { status: "closed", outcome } : { status: "not_found" };
    }
    const check = validateAnswer(entry.question, response);
    if (!check.ok) return check.code === "question_unsupported" ? { status: "unsupported" } : { status: "invalid", fields: check.fields };
    const content = entry.question.mode === "form" ? check.content : undefined;
    const reply: CreateElicitationResponse = response.action === "accept" ? { action: "accept", ...(content ? { content } : {}) } : { action: response.action };
    this.finish(questionId, reply, OUTCOME_BY_ACTION[response.action], content);
    if (response.action === "accept" && entry.question.elicitationId) {
      this.awaitingCompletion.set(entry.question.elicitationId, entry.question);
    }
    return { status: "ok" };
  }

  /** Answer every open question with `cancel` (turn cancelled, or session ending). */
  cancelAll(outcome: "cancelled" | "closed"): void {
    for (const questionId of [...this.pending.keys()]) this.finish(questionId, { action: "cancel" }, outcome);
  }

  /** Handle `elicitation/complete`; ids that aren't an accepted link of this run are ignored, as ACP requires. */
  complete(elicitationId: string): void {
    const question = this.awaitingCompletion.get(elicitationId);
    if (!question) return;
    this.awaitingCompletion.delete(elicitationId);
    this.outcomes.set(question.questionId, "completed");
    this.emit({ type: "question_resolved", questionId: question.questionId, outcome: "completed" });
    this.onResolved?.({ question, resolution: { outcome: "completed" } });
  }

  private finish(
    questionId: string,
    reply: CreateElicitationResponse,
    outcome: QuestionOutcome,
    content?: Record<string, QuestionValue>,
  ): void {
    const entry = this.pending.get(questionId);
    if (!entry) return;
    this.pending.delete(questionId);
    this.outcomes.set(questionId, outcome);
    entry.respond(reply);
    this.emit({ type: "question_resolved", questionId, outcome, ...(content ? { content } : {}) });
    this.onResolved?.({
      question: entry.question,
      resolution: { outcome, ...(content ? { content } : {}) },
    });
  }
}

import type { Question, QuestionField, QuestionOutcome, QuestionValue } from "./types";

/**
 * Answer checks for agent questions, run on submit for instant feedback. The gateway runs the
 * same rules (apps/speckit-acp/src/questions.ts) and is the authority; both pass the shared case
 * table in specs/003-acp-agent-questions-plan/contracts/gateway-questions-api.md §B.
 */

/** Form state: one entry per field the user has touched or that has a default. */
export type QuestionFormValues = Record<string, QuestionValue | undefined>;

export interface AnswerCheck {
  content: Record<string, QuestionValue>;
  /** Field key → message; `_unknown` for keys the question did not ask for. Empty when valid. */
  fieldErrors: Record<string, string>;
}

const MAX_TEXT_ANSWER_CHARS = 10_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

function isParseableUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function checkText(field: QuestionField, value: string): string | null {
  const maxLength = Math.min(field.maxLength ?? MAX_TEXT_ANSWER_CHARS, MAX_TEXT_ANSWER_CHARS);
  if (value.length > maxLength) return `Must be at most ${maxLength} characters`;
  if (field.minLength !== null && value.length < field.minLength) return `Must be at least ${field.minLength} characters`;
  if (field.pattern !== null && !new RegExp(field.pattern, "u").test(value)) return "Doesn't match the expected format";
  if (field.format === "email" && !EMAIL_RE.test(value)) return "Must be an email address";
  if (field.format === "uri" && !isParseableUrl(value)) return "Must be a full web address";
  if (field.format === "date" && !(DATE_RE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value))) {
    return "Must be a real date (YYYY-MM-DD)";
  }
  if (field.format === "date-time" && !(DATE_TIME_RE.test(value) && !Number.isNaN(Date.parse(value)))) {
    return "Must be a date and time with a timezone";
  }
  return null;
}

function checkNumber(field: QuestionField, value: number): string | null {
  if (field.kind === "integer" && !Number.isInteger(value)) return "Must be a whole number";
  if (field.minimum !== null && value < field.minimum) return `Must be at least ${field.minimum}`;
  if (field.maximum !== null && value > field.maximum) return `Must be at most ${field.maximum}`;
  return null;
}

function checkSelection(field: QuestionField, value: string[]): string | null {
  const allowed = new Set(field.choices.map((c) => c.value));
  if (value.some((v) => !allowed.has(v))) return "Pick only from the listed options";
  if (new Set(value).size !== value.length) return "Pick each option at most once";
  if (field.minItems !== null && value.length < field.minItems) return `Pick at least ${field.minItems}`;
  if (field.maxItems !== null && value.length > field.maxItems) return `Pick at most ${field.maxItems}`;
  return null;
}

/** The error message for one value, or null when it is valid for its field. */
export function checkValue(field: QuestionField, value: unknown): string | null {
  switch (field.kind) {
    case "text":
      return typeof value === "string" ? checkText(field, value) : "Must be text";
    case "number":
    case "integer":
      return typeof value === "number" && Number.isFinite(value) ? checkNumber(field, value) : "Must be a number";
    case "boolean":
      return typeof value === "boolean" ? null : "Must be yes or no";
    case "single_choice":
      return typeof value === "string" && field.choices.some((c) => c.value === value) ? null : "Pick one of the listed options";
    case "multi_choice":
      return Array.isArray(value) && value.every((v) => typeof v === "string") ? checkSelection(field, value) : "Pick from the listed options";
  }
}

function isOmitted(field: QuestionField, value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return field.kind === "multi_choice" && Array.isArray(value) && value.length === 0 && field.minItems === null;
}

/** Starting values: valid defaults, and `false` for yes/no fields so they always send an answer. */
export function initialValues(question: Question): QuestionFormValues {
  const values: QuestionFormValues = {};
  for (const field of question.fields) {
    if (field.defaultValue !== null && checkValue(field, field.defaultValue) === null) values[field.key] = field.defaultValue;
    else if (field.kind === "boolean") values[field.key] = false;
  }
  return values;
}

/** Check every field; `content` holds only the valid, non-empty answers. */
export function validateAnswer(question: Question, values: QuestionFormValues): AnswerCheck {
  const fieldErrors: Record<string, string> = {};
  const known = new Set(question.fields.map((f) => f.key));
  const unknown = Object.keys(values).filter((key) => !known.has(key));
  if (unknown.length > 0) fieldErrors._unknown = `Unexpected fields: ${unknown.join(", ")}`;
  const content: Record<string, QuestionValue> = {};
  for (const field of question.fields) {
    const value = values[field.key];
    if (isOmitted(field, value)) {
      if (field.isRequired) fieldErrors[field.key] = "Required";
      continue;
    }
    const error = checkValue(field, value);
    if (error) fieldErrors[field.key] = error;
    else content[field.key] = value as QuestionValue;
  }
  return { content, fieldErrors };
}

/** Why a submit failed, for the question card: field messages from the gateway, or one line. */
export interface QuestionSubmitError {
  code: string;
  message: string;
  fieldErrors: Record<string, string>;
}

const OUTCOME_TEXT = {
  declined: "Declined",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn by the agent",
  completed: "Completed",
  closed: "Closed when the session ended",
} as const;

function formatValue(field: QuestionField | undefined, value: QuestionValue): string {
  const label = (v: string) => field?.choices.find((c) => c.value === v)?.label ?? v;
  if (Array.isArray(value)) return value.map(label).join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "string" ? label(value) : String(value);
}

export interface QuestionAnswerEntry {
  key: string;
  label: string;
  value: string;
}

const GENERIC_QUESTION_MESSAGE_RE = /^the agent has (?:a|\d+) questions?\.?$/i;

function stripTrailingPunctuation(text: string): string {
  return text.trim().replace(/[.:\s]+$/, "");
}

/** Structured question/answer rows for rendering a resolved form question cleanly. */
export function answerEntries(
  question: Question,
  resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> },
): QuestionAnswerEntry[] {
  if (resolution.outcome !== "accepted" || question.mode === "url") return [];
  const entries = Object.entries(resolution.content ?? {});
  if (entries.length === 0) return [];
  const byKey = new Map(question.fields.map((f) => [f.key, f]));
  return entries.map(([key, value]) => {
    const field = byKey.get(key);
    return {
      key,
      label: field?.title?.trim() || key,
      value: formatValue(field, value),
    };
  });
}

/** Clean heading for a resolved question card without redundant trailing punctuation. */
export function resolvedQuestionHeading(
  question: Question,
  resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> },
): string {
  const rawTitle = question.title?.trim();
  if (rawTitle) return stripTrailingPunctuation(rawTitle);

  const entries = answerEntries(question, resolution);
  const rawMessage = question.message.trim();
  if (rawMessage && !GENERIC_QUESTION_MESSAGE_RE.test(rawMessage)) {
    const singleMatchesLabel =
      entries.length === 1 && stripTrailingPunctuation(rawMessage) === stripTrailingPunctuation(entries[0]!.label);
    if (!singleMatchesLabel) return stripTrailingPunctuation(rawMessage);
  }

  if (resolution.outcome === "accepted") {
    if (entries.length > 1) return `${entries.length} questions`;
    if (entries.length === 1) return "1 question";
    return "Agent question";
  }
  return rawMessage ? stripTrailingPunctuation(rawMessage) : "Agent question";
}

/** Short status label for how a question ended (e.g. "Answered", "Declined", "Cancelled"). */
export function resolutionOutcomeLabel(
  question: Question,
  resolution: { outcome: QuestionOutcome },
): string {
  if (resolution.outcome !== "accepted") return OUTCOME_TEXT[resolution.outcome];
  return question.mode === "url" ? "Opened link" : "Answered";
}

/** One line recording how a question ended (FR-009): the answer's labels, or the outcome. */
export function answerSummary(
  question: Question,
  resolution: { outcome: QuestionOutcome; content?: Record<string, QuestionValue> },
): string {
  if (resolution.outcome !== "accepted") return OUTCOME_TEXT[resolution.outcome];
  if (question.mode === "url") return "Opened the link";
  const entries = answerEntries(question, resolution);
  if (entries.length === 0) return "Answered";
  if (entries.length === 1) return `Answered: ${entries[0]!.value}`;
  return `Answered: ${entries.map((entry) => `${entry.label}: ${entry.value}`).join("; ")}`;
}

import crypto from "node:crypto";
import type { Question, QuestionField, QuestionResponse, QuestionValue } from "./protocol.js";

/**
 * ACP elicitation (agent questions), normalized and validated. Pure: no I/O.
 *
 * The protocol marks elicitation UNSTABLE, so everything that reads its wire shape lives here.
 * Agent requests are untrusted input: anything malformed, unknown, or over the limits below
 * becomes an "unsupported" question, which the user can still decline so the agent never hangs.
 * See specs/003-acp-agent-questions-plan/research.md R3, R5, R7, R8.
 */

export const MAX_MESSAGE_CHARS = 4_000;
export const MAX_TEXT_ANSWER_CHARS = 10_000;
const MAX_FIELDS = 50;
const MAX_CHOICES = 200;
const MAX_LABEL_CHARS = 500;
const MAX_PATTERN_CHARS = 500;
const MAX_URL_CHARS = 2_048;
const STRING_FORMATS = new Set(["email", "uri", "date", "date-time"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

export type AnswerCheck =
  | { ok: true; content?: Record<string, QuestionValue> }
  | { ok: false; code: "question_unsupported" }
  | { ok: false; code: "invalid_answer"; fields: Record<string, string> };

/** Called when an agent-supplied pattern is dropped; receives only the field key (never user content). */
export type PatternWarning = (fieldKey: string) => void;

class UnsupportedQuestion extends Error {}

type RawObject = Record<string, unknown>;

function isObject(value: unknown): value is RawObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function optionalText(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new UnsupportedQuestion(`${what} is not text`);
  if (value.length > MAX_LABEL_CHARS) throw new UnsupportedQuestion(`${what} is longer than ${MAX_LABEL_CHARS} characters`);
  return value;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readChoices(raw: RawObject, key: string): QuestionField["choices"] | null {
  const list = Array.isArray(raw.enum) ? raw.enum : Array.isArray(raw.oneOf) ? raw.oneOf : Array.isArray(raw.anyOf) ? raw.anyOf : null;
  if (!list) return null;
  if (list.length === 0 || list.length > MAX_CHOICES) throw new UnsupportedQuestion(`Field "${key}" must offer 1 to ${MAX_CHOICES} choices`);
  return list.map((item) => {
    if (typeof item === "string") return { value: item, label: item, description: null };
    if (isObject(item) && typeof item.const === "string") {
      const label = optionalText(item.title, `A choice of "${key}"`) ?? item.const;
      return { value: item.const, label, description: optionalText(item.description, `A choice of "${key}"`) };
    }
    throw new UnsupportedQuestion(`Field "${key}" has a malformed choice`);
  });
}

function readPattern(raw: RawObject, key: string, warn: PatternWarning): string | null {
  if (typeof raw.pattern !== "string") return null;
  try {
    if (raw.pattern.length > MAX_PATTERN_CHARS) throw new Error("pattern too long");
    new RegExp(raw.pattern, "u");
    return raw.pattern;
  } catch {
    warn(key);
    return null;
  }
}

function normalizeField(key: string, raw: unknown, isRequired: boolean, warn: PatternWarning): QuestionField {
  if (!isObject(raw)) throw new UnsupportedQuestion(`Field "${key}" is malformed`);
  const field: QuestionField = {
    key,
    kind: "text",
    title: optionalText(raw.title, `The title of "${key}"`) ?? key,
    description: optionalText(raw.description, `The description of "${key}"`),
    isRequired,
    format: null,
    minLength: null,
    maxLength: null,
    pattern: null,
    minimum: null,
    maximum: null,
    minItems: null,
    maxItems: null,
    choices: [],
    defaultValue: null,
  };
  if (raw.type === "string") {
    const choices = readChoices(raw, key);
    if (choices) Object.assign(field, { kind: "single_choice", choices });
    else {
      field.format = typeof raw.format === "string" && STRING_FORMATS.has(raw.format) ? (raw.format as QuestionField["format"]) : null;
      field.minLength = optionalNumber(raw.minLength);
      field.maxLength = Math.min(optionalNumber(raw.maxLength) ?? MAX_TEXT_ANSWER_CHARS, MAX_TEXT_ANSWER_CHARS);
      field.pattern = readPattern(raw, key, warn);
    }
  } else if (raw.type === "number" || raw.type === "integer") {
    Object.assign(field, { kind: raw.type, minimum: optionalNumber(raw.minimum), maximum: optionalNumber(raw.maximum) });
  } else if (raw.type === "boolean") {
    field.kind = "boolean";
  } else if (raw.type === "array" && isObject(raw.items)) {
    const choices = readChoices(raw.items, key);
    if (!choices) throw new UnsupportedQuestion(`Field "${key}" is a list without choices`);
    Object.assign(field, { kind: "multi_choice", choices, minItems: optionalNumber(raw.minItems), maxItems: optionalNumber(raw.maxItems) });
  } else {
    throw new UnsupportedQuestion(`Field "${key}" has an unsupported type`);
  }
  const candidate = raw.default as QuestionValue | undefined;
  if (candidate !== undefined && candidate !== null && checkValue(field, candidate) === null) field.defaultValue = candidate;
  return field;
}

function normalizeForm(raw: RawObject, warn: PatternWarning): Pick<Question, "title" | "description" | "fields"> {
  const schema = raw.requestedSchema;
  if (!isObject(schema) || !isObject(schema.properties)) throw new UnsupportedQuestion("The form has no fields");
  const entries = Object.entries(schema.properties);
  if (entries.length === 0 || entries.length > MAX_FIELDS) throw new UnsupportedQuestion(`A form must have 1 to ${MAX_FIELDS} fields`);
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === "string") : []);
  return {
    title: optionalText(schema.title, "The form title"),
    description: optionalText(schema.description, "The form description"),
    fields: entries.map(([key, property]) => normalizeField(key, property, required.has(key), warn)),
  };
}

function normalizeUrl(raw: RawObject): Pick<Question, "url" | "urlHost" | "isUrlSafe" | "elicitationId"> {
  if (typeof raw.url !== "string" || typeof raw.elicitationId !== "string") throw new UnsupportedQuestion("The link request is malformed");
  if (raw.url.length > MAX_URL_CHARS) throw new UnsupportedQuestion(`The link is longer than ${MAX_URL_CHARS} characters`);
  let parsed: URL | null = null;
  try {
    parsed = new URL(raw.url);
  } catch {
    parsed = null;
  }
  return {
    url: raw.url,
    urlHost: parsed?.hostname || null,
    isUrlSafe: parsed?.protocol === "https:" && Boolean(parsed.hostname),
    elicitationId: raw.elicitationId,
  };
}

/** Turn an untrusted `elicitation/create` request into the Question the web renders (data-model.md §1). */
export function normalizeElicitation(raw: unknown, warn: PatternWarning = () => {}): Question {
  const request = isObject(raw) ? raw : {};
  const base: Question = {
    questionId: crypto.randomUUID(),
    mode: "unsupported",
    message: typeof request.message === "string" ? request.message.slice(0, MAX_MESSAGE_CHARS) : "",
    toolCallId: typeof request.toolCallId === "string" ? request.toolCallId : null,
    title: null,
    description: null,
    fields: [],
    url: null,
    urlHost: null,
    isUrlSafe: false,
    elicitationId: null,
    unsupportedReason: null,
  };
  try {
    if (typeof request.message !== "string") throw new UnsupportedQuestion("The question has no message");
    if (request.message.length > MAX_MESSAGE_CHARS) throw new UnsupportedQuestion(`The message is longer than ${MAX_MESSAGE_CHARS} characters`);
    if (request.mode === "form") return { ...base, mode: "form", ...normalizeForm(request, warn) };
    if (request.mode === "url") return { ...base, mode: "url", ...normalizeUrl(request) };
    throw new UnsupportedQuestion("This kind of question isn't supported");
  } catch (error) {
    if (!(error instanceof UnsupportedQuestion)) throw error;
    return { ...base, unsupportedReason: error.message };
  }
}

function checkText(field: QuestionField, value: string): string | null {
  const maxLength = Math.min(field.maxLength ?? MAX_TEXT_ANSWER_CHARS, MAX_TEXT_ANSWER_CHARS);
  if (value.length > maxLength) return `Must be at most ${maxLength} characters`;
  if (field.minLength !== null && value.length < field.minLength) return `Must be at least ${field.minLength} characters`;
  if (field.pattern !== null && !new RegExp(field.pattern, "u").test(value)) return "Doesn't match the expected format";
  if (field.format === "email" && !EMAIL_RE.test(value)) return "Must be an email address";
  if (field.format === "uri" && !URL.canParse(value)) return "Must be a full web address";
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

/** The error message for one value, or null when it is valid for its field (data-model.md §3 rule 5). */
function checkValue(field: QuestionField, value: unknown): string | null {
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

function isOmitted(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** Check a user's response against its question; only `accept` carries content (data-model.md §3). */
export function validateAnswer(question: Question, response: QuestionResponse): AnswerCheck {
  if (response.action !== "accept") return { ok: true };
  if (question.mode === "unsupported" || (question.mode === "url" && !question.isUrlSafe)) {
    return { ok: false, code: "question_unsupported" };
  }
  const content: Record<string, unknown> = response.content ?? {};
  if (question.mode === "url") {
    return Object.keys(content).length === 0 ? { ok: true } : { ok: false, code: "invalid_answer", fields: { _unknown: "A link takes no answer" } };
  }
  const fields: Record<string, string> = {};
  const known = new Set(question.fields.map((f) => f.key));
  const unknown = Object.keys(content).filter((key) => !known.has(key));
  if (unknown.length > 0) fields._unknown = `Unexpected fields: ${unknown.join(", ")}`;
  const accepted: Record<string, QuestionValue> = {};
  for (const field of question.fields) {
    const value = content[field.key];
    const isEmpty = isOmitted(value) || (field.kind === "multi_choice" && Array.isArray(value) && value.length === 0 && field.minItems === null);
    if (isEmpty) {
      if (field.isRequired) fields[field.key] = "Required";
      continue;
    }
    const error = checkValue(field, value);
    if (error) fields[field.key] = error;
    else accepted[field.key] = value as QuestionValue;
  }
  return Object.keys(fields).length > 0 ? { ok: false, code: "invalid_answer", fields } : { ok: true, content: accepted };
}

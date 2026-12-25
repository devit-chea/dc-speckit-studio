import { describe, expect, it } from "vitest";
import {
  answerEntries,
  answerSummary,
  initialValues,
  resolutionOutcomeLabel,
  resolvedQuestionHeading,
  validateAnswer,
} from "./question-form";
import type { Question, QuestionField } from "./types";

function fieldOf(overrides: Partial<QuestionField> & Pick<QuestionField, "key" | "kind">): QuestionField {
  return {
    title: overrides.key,
    description: null,
    isRequired: false,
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
    ...overrides,
  };
}

function formOf(...fields: QuestionField[]): Question {
  return {
    questionId: "q-1",
    mode: "form",
    message: "Q",
    toolCallId: null,
    title: null,
    description: null,
    fields,
    url: null,
    urlHost: null,
    isUrlSafe: false,
    elicitationId: null,
    unsupportedReason: null,
  };
}

const choices = (...values: string[]) => values.map((value) => ({ value, label: value, description: null }));

const errorOf = (question: Question, values: Record<string, unknown>, key: string) =>
  validateAnswer(question, values as never).fieldErrors[key] ?? null;

describe("initialValues", () => {
  it("should start from defaults that pass their own field's rules", () => {
    const q = formOf(
      fieldOf({ key: "port", kind: "integer", defaultValue: 8080 }),
      fieldOf({ key: "tests", kind: "boolean", defaultValue: true }),
      fieldOf({ key: "c", kind: "single_choice", choices: choices("a"), defaultValue: "z" }),
    );
    expect(initialValues(q)).toEqual({ port: 8080, tests: true });
  });

  it("should start booleans without a default as false", () => {
    expect(initialValues(formOf(fieldOf({ key: "b", kind: "boolean" })))).toEqual({ b: false });
  });
});

/** The shared case table (contracts/gateway-questions-api.md §B), also run by the gateway's questions.test.ts. */
describe("validateAnswer: shared case table", () => {
  it("#1 should require a required text field (omitted or empty)", () => {
    const q = formOf(fieldOf({ key: "t", kind: "text", isRequired: true }));
    expect(errorOf(q, {}, "t")).toBe("Required");
    expect(errorOf(q, { t: "" }, "t")).toBe("Required");
  });
  it("#2 should enforce maxLength", () => {
    expect(errorOf(formOf(fieldOf({ key: "t", kind: "text", maxLength: 5 })), { t: "abcdef" }, "t")).toBeTruthy();
  });
  it("#3 should enforce pattern", () => {
    expect(errorOf(formOf(fieldOf({ key: "t", kind: "text", pattern: "^[a-z]+$" })), { t: "abc1" }, "t")).toBeTruthy();
  });
  it("#4 should accept a minimal email", () => {
    expect(validateAnswer(formOf(fieldOf({ key: "t", kind: "text", format: "email" })), { t: "a@b" }).fieldErrors).toEqual({});
  });
  it("#5 should reject an impossible date", () => {
    expect(errorOf(formOf(fieldOf({ key: "t", kind: "text", format: "date" })), { t: "2026-02-30" }, "t")).toBeTruthy();
  });
  it("#6 should accept an ISO date-time with a timezone", () => {
    const q = formOf(fieldOf({ key: "t", kind: "text", format: "date-time" }));
    expect(validateAnswer(q, { t: "2026-11-28T19:04:00Z" }).fieldErrors).toEqual({});
  });
  it("#7 should reject text over 10,000 characters even without maxLength", () => {
    expect(errorOf(formOf(fieldOf({ key: "t", kind: "text" })), { t: "x".repeat(10_001) }, "t")).toBeTruthy();
  });
  it("#8 should keep numbers within their inclusive bounds", () => {
    const q = formOf(fieldOf({ key: "n", kind: "number", minimum: 1, maximum: 10 }));
    expect(errorOf(q, { n: 10 }, "n")).toBeNull();
    expect(errorOf(q, { n: 10.5 }, "n")).toBeTruthy();
  });
  it("#9 should reject a fraction for an integer", () => {
    expect(errorOf(formOf(fieldOf({ key: "n", kind: "integer" })), { n: 3.2 }, "n")).toBeTruthy();
  });
  it("#10 should reject a string for a boolean", () => {
    expect(errorOf(formOf(fieldOf({ key: "b", kind: "boolean" })), { b: "true" }, "b")).toBeTruthy();
  });
  it("#11 should reject a value that is not one of the choices", () => {
    expect(errorOf(formOf(fieldOf({ key: "c", kind: "single_choice", choices: choices("a", "b") })), { c: "c" }, "c")).toBeTruthy();
  });
  it("#12 should accept a choice's value but not its label", () => {
    const q = formOf(fieldOf({ key: "c", kind: "single_choice", choices: [{ value: "1", label: "One", description: null }] }));
    expect(errorOf(q, { c: "1" }, "c")).toBeNull();
    expect(errorOf(q, { c: "One" }, "c")).toBeTruthy();
  });
  it("#13 should enforce selection count and uniqueness for multi-choice", () => {
    const q = formOf(fieldOf({ key: "m", kind: "multi_choice", minItems: 1, maxItems: 2, choices: choices("a", "b", "c") }));
    expect(errorOf(q, { m: [] }, "m")).toBeTruthy();
    expect(errorOf(q, { m: ["a", "b", "c"] }, "m")).toBeTruthy();
    expect(errorOf(q, { m: ["a", "a"] }, "m")).toBeTruthy();
    expect(errorOf(q, { m: ["a", "c"] }, "m")).toBeNull();
  });
  it("#14 should reject keys the question did not ask for", () => {
    expect(errorOf(formOf(fieldOf({ key: "t", kind: "text" })), { zzz: "x" }, "_unknown")).toBeTruthy();
  });
  it("#15 should leave an omitted optional field out of the content", () => {
    const q = formOf(fieldOf({ key: "t", kind: "text" }), fieldOf({ key: "u", kind: "text" }));
    expect(validateAnswer(q, { t: "hi", u: "" })).toEqual({ content: { t: "hi" }, fieldErrors: {} });
  });
});

describe("answerSummary", () => {
  const q = formOf(
    fieldOf({ key: "kind", kind: "single_choice", title: "Kind", choices: [{ value: "1", label: "Fastify hook", description: null }] }),
    fieldOf({ key: "tests", kind: "boolean", title: "Tests" }),
  );

  it("should show the chosen label for a single answer", () => {
    expect(answerSummary(q, { outcome: "accepted", content: { kind: "1" } })).toBe("Answered: Fastify hook");
  });

  it("should list each field for a multi-field answer", () => {
    expect(answerSummary(q, { outcome: "accepted", content: { kind: "1", tests: true } })).toBe("Answered: Kind: Fastify hook; Tests: Yes");
  });

  it("should name the outcome when there is no answer", () => {
    expect(answerSummary(q, { outcome: "withdrawn" })).toBe("Withdrawn by the agent");
    expect(answerSummary(q, { outcome: "declined" })).toBe("Declined");
  });
});

describe("answerEntries & resolvedQuestionHeading", () => {
  const multi = {
    ...formOf(
      fieldOf({
        key: "q1",
        kind: "single_choice",
        title: "How should users toggle injected context visibility?",
        choices: [{ value: "per_message", label: "Per-message toggle only", description: null }],
      }),
      fieldOf({
        key: "q2",
        kind: "single_choice",
        title: "When hidden, how should a user bubble look?",
        choices: [{ value: "chip", label: "Compact collapsed bar/chip", description: null }],
      }),
    ),
    message: "The agent has 2 questions.",
  };

  it("should return structured label/value entries for accepted form answers", () => {
    expect(answerEntries(multi, { outcome: "accepted", content: { q1: "per_message", q2: "chip" } })).toEqual([
      { key: "q1", label: "How should users toggle injected context visibility?", value: "Per-message toggle only" },
      { key: "q2", label: "When hidden, how should a user bubble look?", value: "Compact collapsed bar/chip" },
    ]);
    expect(answerEntries(multi, { outcome: "declined" })).toEqual([]);
  });

  it("should produce clean headings without trailing period-colon artifacts", () => {
    expect(resolvedQuestionHeading(multi, { outcome: "accepted", content: { q1: "per_message", q2: "chip" } })).toBe(
      "2 questions",
    );
    expect(resolvedQuestionHeading(multi, { outcome: "declined" })).toBe("The agent has 2 questions");
    expect(resolutionOutcomeLabel(multi, { outcome: "declined" })).toBe("Declined");

    const titled = { ...multi, title: "Context visibility preferences." };
    expect(resolvedQuestionHeading(titled, { outcome: "accepted", content: { q1: "per_message" } })).toBe(
      "Context visibility preferences",
    );
  });
});

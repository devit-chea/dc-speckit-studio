import { describe, expect, it } from "vitest";
import type { Question, QuestionField } from "../src/protocol.js";
import { MAX_MESSAGE_CHARS, normalizeElicitation, validateAnswer } from "../src/questions.js";
// @ts-expect-error - plain .mjs fixture without type declarations
import { QUESTION_FIXTURES } from "./fixtures/fake-agent.mjs";

const SESSION = { sessionId: "s-1" };

function formWith(properties: Record<string, unknown>, required: string[] = []) {
  return normalizeElicitation({ ...SESSION, mode: "form", message: "Q", requestedSchema: { type: "object", properties, required } });
}

function field(question: Question, key: string): QuestionField {
  const found = question.fields.find((f) => f.key === key);
  if (!found) throw new Error(`no field ${key}`);
  return found;
}

describe("normalizeElicitation", () => {
  it("should turn oneOf and enum strings into single-choice fields with labelled choices", () => {
    const q = formWith({ a: { type: "string", oneOf: [{ const: "1", title: "(Recommended) One" }] }, b: { type: "string", enum: ["x", "y"] } });
    expect(q.mode).toBe("form");
    expect(field(q, "a")).toMatchObject({ kind: "single_choice", title: "a", choices: [{ value: "1", label: "(Recommended) One", description: null }] });
    expect(field(q, "b").choices.map((c) => c.label)).toEqual(["x", "y"]);
  });

  it("should keep the tool call a question belongs to", () => {
    const q = normalizeElicitation({ ...SESSION, toolCallId: "tool-ask", ...QUESTION_FIXTURES.choice });
    expect(q.toolCallId).toBe("tool-ask");
    expect(field(q, "kind").isRequired).toBe(true);
    expect(field(q, "kind_other")).toMatchObject({ kind: "text", isRequired: false, description: "Optional free-form answer" });
  });

  it("should normalize every field kind of a full form", () => {
    const q = normalizeElicitation({ ...SESSION, ...QUESTION_FIXTURES.form });
    expect(q.title).toBe("Project setup");
    expect(q.fields.map((f) => [f.key, f.kind])).toEqual([
      ["name", "text"],
      ["email", "text"],
      ["due", "text"],
      ["port", "integer"],
      ["ratio", "number"],
      ["withTests", "boolean"],
      ["platforms", "multi_choice"],
    ]);
    expect(field(q, "due").format).toBe("date");
    expect(field(q, "port")).toMatchObject({ minimum: 1, maximum: 65535, defaultValue: 8080 });
    expect(field(q, "platforms")).toMatchObject({ minItems: 1, maxItems: 2 });
  });

  it("should read titled multi-select items", () => {
    const q = formWith({ m: { type: "array", items: { anyOf: [{ const: "a", title: "Alpha" }] } } });
    expect(field(q, "m").choices).toEqual([{ value: "a", label: "Alpha", description: null }]);
  });

  it("should drop a pattern that does not compile and report it", () => {
    const warnings: string[] = [];
    const q = normalizeElicitation(
      { ...SESSION, mode: "form", message: "Q", requestedSchema: { properties: { p: { type: "string", pattern: "([" } } } },
      (key) => warnings.push(key),
    );
    expect(field(q, "p").pattern).toBeNull();
    expect(warnings).toEqual(["p"]);
  });

  it("should cap maxLength at 10,000 characters", () => {
    expect(field(formWith({ t: { type: "string", maxLength: 50_000 } }), "t").maxLength).toBe(10_000);
    expect(field(formWith({ t: { type: "string" } }), "t").maxLength).toBe(10_000);
  });

  it("should drop a default that breaks its own field's rules", () => {
    expect(field(formWith({ n: { type: "integer", minimum: 5, default: 1 } }), "n").defaultValue).toBeNull();
    expect(field(formWith({ c: { type: "string", enum: ["a"], default: "z" } }), "c").defaultValue).toBeNull();
  });

  it.each([
    ["an unknown mode", { mode: "_custom", message: "Q" }],
    ["an unknown field type", { mode: "form", message: "Q", requestedSchema: { properties: { o: { type: "object" } } } }],
    ["a form without fields", { mode: "form", message: "Q", requestedSchema: { properties: {} } }],
    ["an over-long message", { mode: "form", message: "x".repeat(MAX_MESSAGE_CHARS + 1), requestedSchema: { properties: { a: { type: "string" } } } }],
    ["too many choices", { mode: "form", message: "Q", requestedSchema: { properties: { a: { type: "string", enum: Array.from({ length: 201 }, (_, i) => `v${i}`) } } } }],
    ["too many fields", { mode: "form", message: "Q", requestedSchema: { properties: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`f${i}`, { type: "string" }])) } }],
    ["a missing message", { mode: "form", requestedSchema: { properties: { a: { type: "string" } } } }],
  ])("should mark %s as unsupported with a reason", (_label, request) => {
    const q = normalizeElicitation({ ...SESSION, ...request });
    expect(q.mode).toBe("unsupported");
    expect(q.unsupportedReason).toBeTruthy();
    expect(q.questionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("should record the host of an https link and mark it safe", () => {
    const q = normalizeElicitation({ ...SESSION, ...QUESTION_FIXTURES.url });
    expect(q).toMatchObject({ mode: "url", url: "https://example.com/auth", urlHost: "example.com", isUrlSafe: true, elicitationId: "auth-1" });
  });

  it.each([
    ["http", "http://example.com/page", "example.com"],
    ["malformed", "not a url", null],
    ["javascript", "javascript:alert(1)", null],
  ])("should mark a %s link unsafe", (_label, url, host) => {
    const q = normalizeElicitation({ ...SESSION, mode: "url", message: "Go", elicitationId: "e", url });
    expect(q.mode).toBe("url");
    expect(q.isUrlSafe).toBe(false);
    expect(q.urlHost).toBe(host);
  });

  it("should mark an over-long link unsupported", () => {
    const q = normalizeElicitation({ ...SESSION, mode: "url", message: "Go", elicitationId: "e", url: `https://e.com/${"a".repeat(2_100)}` });
    expect(q.mode).toBe("unsupported");
  });
});

/** The shared case table (contracts/gateway-questions-api.md §B), also run by the web's questionForm.test.ts. */
describe("validateAnswer: shared case table", () => {
  const accept = (q: Question, content: Record<string, unknown>) => validateAnswer(q, { action: "accept", content } as never);
  const fieldError = (q: Question, content: Record<string, unknown>, key: string) => {
    const result = accept(q, content);
    return result.ok ? null : result.code === "invalid_answer" ? (result.fields[key] ?? null) : result.code;
  };

  it("#1 should require a required text field (omitted or empty)", () => {
    const q = formWith({ t: { type: "string" } }, ["t"]);
    expect(fieldError(q, {}, "t")).toBe("Required");
    expect(fieldError(q, { t: "" }, "t")).toBe("Required");
  });
  it("#2 should enforce maxLength", () => {
    expect(fieldError(formWith({ t: { type: "string", maxLength: 5 } }), { t: "abcdef" }, "t")).toBeTruthy();
  });
  it("#3 should enforce pattern", () => {
    expect(fieldError(formWith({ t: { type: "string", pattern: "^[a-z]+$" } }), { t: "abc1" }, "t")).toBeTruthy();
  });
  it("#4 should accept a minimal email", () => {
    expect(accept(formWith({ t: { type: "string", format: "email" } }), { t: "a@b" }).ok).toBe(true);
  });
  it("#5 should reject an impossible date", () => {
    expect(fieldError(formWith({ t: { type: "string", format: "date" } }), { t: "2026-02-30" }, "t")).toBeTruthy();
  });
  it("#6 should accept an ISO date-time with a timezone", () => {
    expect(accept(formWith({ t: { type: "string", format: "date-time" } }), { t: "2026-11-28T19:04:00Z" }).ok).toBe(true);
  });
  it("#7 should reject text over 10,000 characters even without maxLength", () => {
    expect(fieldError(formWith({ t: { type: "string" } }), { t: "x".repeat(10_001) }, "t")).toBeTruthy();
  });
  it("#8 should keep numbers within their inclusive bounds", () => {
    const q = formWith({ n: { type: "number", minimum: 1, maximum: 10 } });
    expect(accept(q, { n: 10 }).ok).toBe(true);
    expect(fieldError(q, { n: 10.5 }, "n")).toBeTruthy();
  });
  it("#9 should reject a fraction for an integer", () => {
    expect(fieldError(formWith({ n: { type: "integer" } }), { n: 3.2 }, "n")).toBeTruthy();
  });
  it("#10 should reject a string for a boolean", () => {
    expect(fieldError(formWith({ b: { type: "boolean" } }), { b: "true" }, "b")).toBeTruthy();
  });
  it("#11 should reject a value that is not one of the choices", () => {
    expect(fieldError(formWith({ c: { type: "string", enum: ["a", "b"] } }), { c: "c" }, "c")).toBeTruthy();
  });
  it("#12 should accept a oneOf const but not its title", () => {
    const q = formWith({ c: { type: "string", oneOf: [{ const: "1", title: "One" }] } });
    expect(accept(q, { c: "1" }).ok).toBe(true);
    expect(fieldError(q, { c: "One" }, "c")).toBeTruthy();
  });
  it("#13 should enforce selection count and uniqueness for multi-choice", () => {
    const q = formWith({ m: { type: "array", minItems: 1, maxItems: 2, items: { type: "string", enum: ["a", "b", "c"] } } });
    expect(fieldError(q, { m: [] }, "m")).toBeTruthy();
    expect(fieldError(q, { m: ["a", "b", "c"] }, "m")).toBeTruthy();
    expect(fieldError(q, { m: ["a", "a"] }, "m")).toBeTruthy();
    expect(accept(q, { m: ["a", "c"] }).ok).toBe(true);
  });
  it("#14 should reject keys the question did not ask for", () => {
    expect(fieldError(formWith({ t: { type: "string" } }), { zzz: "x" }, "_unknown")).toBeTruthy();
  });
  it("#15 should leave an omitted optional field out of the content", () => {
    const result = accept(formWith({ t: { type: "string" }, u: { type: "string" } }), { t: "hi", u: "" });
    expect(result).toEqual({ ok: true, content: { t: "hi" } });
  });
});

describe("validateAnswer: actions and modes", () => {
  it("should always allow decline and cancel, even for unsupported questions", () => {
    const weird = normalizeElicitation({ ...SESSION, ...QUESTION_FIXTURES.weird });
    expect(validateAnswer(weird, { action: "decline" })).toEqual({ ok: true });
    expect(validateAnswer(weird, { action: "cancel" })).toEqual({ ok: true });
    expect(validateAnswer(weird, { action: "accept", content: {} })).toEqual({ ok: false, code: "question_unsupported" });
  });

  it("should accept a safe link without content and refuse content or unsafe links", () => {
    const safe = normalizeElicitation({ ...SESSION, ...QUESTION_FIXTURES.url });
    expect(validateAnswer(safe, { action: "accept" })).toEqual({ ok: true });
    expect(validateAnswer(safe, { action: "accept", content: { a: "b" } })).toMatchObject({ ok: false, code: "invalid_answer" });
    const unsafe = normalizeElicitation({ ...SESSION, ...QUESTION_FIXTURES.http });
    expect(validateAnswer(unsafe, { action: "accept" })).toEqual({ ok: false, code: "question_unsupported" });
  });
});

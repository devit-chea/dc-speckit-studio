import { describe, expect, it } from "vitest";
import {
  buildSpeechPlan,
  extractSpeechText,
  fingerprintSpeechText,
  splitSpeechText,
  SPEECH_MAX_REPLY_CHARS,
  SPEECH_SEGMENT_MAX_CHARS,
} from "./speech-text.js";

describe("speech-text extraction and segmentation", () => {
  it("should speak natural prose and omit Markdown formatting syntax", () => {
    const markdown = [
      "# Plan Title",
      "Here is **bold** and *italic* with a [link label](https://example.com/hidden) and `inline code`.",
      "- first item",
      "- second item",
      "> quoted line",
      "~~removed~~ stays simple.",
    ].join("\n");
    const plan = buildSpeechPlan(markdown);
    expect(plan.eligibility).toBe("eligible");
    expect(plan.speechText).toBe(
      "Plan Title Here is bold and italic with a link label and inline code. first item second item quoted line removed stays simple.",
    );
    expect(plan.speechText).not.toContain("**");
    expect(plan.speechText).not.toContain("https://");
    expect(plan.speechText).not.toContain("`");
  });

  it("should omit fenced code, terminal output, tables, images, raw URLs, HTML tags, and rules", () => {
    const markdown = [
      "Intro text with ![diagram](https://example.com/a.png) and https://example.com/raw.",
      "",
      "```bash",
      "pnpm test --secret",
      "```",
      "",
      "~~~",
      "terminal output line",
      "~~~",
      "",
      "| Column | Other |",
      "| --- | --- |",
      "| cell | value |",
      "",
      "<div>wrapped</div>",
      "---",
      "Outro sentence.",
    ].join("\n");
    const text = extractSpeechText(markdown);
    expect(text).toContain("Intro text");
    expect(text).toContain("Outro sentence.");
    expect(text).not.toContain("pnpm test");
    expect(text).not.toContain("terminal output");
    expect(text).not.toContain("Column");
    expect(text).not.toContain("cell");
    expect(text).not.toContain("diagram");
    expect(text).not.toContain("https://");
    expect(text).not.toContain("<div>");
    expect(text).not.toContain("```");
  });

  it("should treat code-only, whitespace-only, and emoji-only replies as no_prose", () => {
    for (const markdown of ["", "   \n\n", "```ts\nconst x = 1;\n```", "🎉🚀", "| a | b |\n| --- | --- |\n| 1 | 2 |"]) {
      const plan = buildSpeechPlan(markdown);
      expect(plan.eligibility).toBe("no_prose");
      expect(plan.speechText).toBe("");
      expect(plan.segments).toEqual([]);
      expect(plan.charCount).toBe(0);
    }
  });

  it("should mark replies over SPEECH_MAX_REPLY_CHARS as too_long without segments or truncation", () => {
    const markdown = "a".repeat(SPEECH_MAX_REPLY_CHARS + 1);
    const plan = buildSpeechPlan(markdown);
    expect(plan.eligibility).toBe("too_long");
    expect(plan.charCount).toBe(SPEECH_MAX_REPLY_CHARS + 1);
    expect(plan.segments).toEqual([]);
    expect(plan.speechText.length).toBe(SPEECH_MAX_REPLY_CHARS + 1);
  });

  it("should split multiple sentences into ordered segments within SPEECH_SEGMENT_MAX_CHARS without losing words", () => {
    const speech = Array.from({ length: 12 }, (_, index) => `Sentence number ${index + 1} has a few words.`).join(" ");
    const segments = splitSpeechText(speech, 120);
    expect(segments.length).toBeGreaterThan(1);
    for (const segment of segments) expect(segment.length).toBeLessThanOrEqual(120);
    expect(segments.join(" ")).toBe(speech);
  });

  it("should split a long single sentence at word/clause boundaries and preserve every word once in order", () => {
    const sentence = `${"alpha beta gamma delta ".repeat(60)}omega.`;
    const segments = splitSpeechText(sentence, SPEECH_SEGMENT_MAX_CHARS);
    expect(segments.length).toBeGreaterThan(1);
    for (const segment of segments) expect(segment.length).toBeLessThanOrEqual(SPEECH_SEGMENT_MAX_CHARS);
    const words = (value: string) => value.trim().split(/\s+/);
    expect(segments.flatMap(words)).toEqual(words(sentence));
  });

  it("should hard-split a single overlong token", () => {
    const token = "x".repeat(SPEECH_SEGMENT_MAX_CHARS + 25);
    const segments = splitSpeechText(token, SPEECH_SEGMENT_MAX_CHARS);
    expect(segments.join("")).toBe(token);
    for (const segment of segments) expect(segment.length).toBeLessThanOrEqual(SPEECH_SEGMENT_MAX_CHARS);
  });

  it("should build deterministic content fingerprints that change with the prose", () => {
    expect(fingerprintSpeechText("Hello world.")).toBe(fingerprintSpeechText("Hello world."));
    expect(fingerprintSpeechText("Hello world.")).not.toBe(fingerprintSpeechText("Hello world!"));
    const plan = buildSpeechPlan("**Hello** [world](https://x.test).");
    expect(plan.fingerprint).toBe(fingerprintSpeechText(plan.speechText));
    expect(plan.segments).toEqual(["Hello world."]);
  });
});

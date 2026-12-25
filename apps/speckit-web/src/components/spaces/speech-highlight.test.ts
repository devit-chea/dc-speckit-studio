import { describe, expect, it } from "vitest";
import {
  alignSpeechTokensToDomTokens,
  buildSegmentDomMaps,
  buildTimedWords,
  computeAutoScrollTop,
  computePlaybackPositionMs,
  findActiveWordIndex,
  normalizeSpeechWord,
  tokenizeSpeechWords,
} from "./speech-highlight.js";

describe("Spaces speech highlight alignment & timing", () => {
  it("normalizes punctuation and tokenizes words in order", () => {
    expect(normalizeSpeechWord("“Hello,”")).toBe("hello");
    expect(normalizeSpeechWord("world.")).toBe("world");
    expect(normalizeSpeechWord("—")).toBe("");
    const words = tokenizeSpeechWords("Hello, world! Hello");
    expect(words.map((word) => word.normalized)).toEqual(["hello", "world", "hello"]);
    expect(words[0]).toMatchObject({ raw: "Hello,", start: 0, end: 6 });
  });

  it("aligns speech tokens to rendered DOM tokens while skipping raw URLs and extra DOM text", () => {
    const speech = tokenizeSpeechWords("Hello world. Read this link here.");
    const dom = tokenizeSpeechWords(
      "Hello world. Visit https://example.com Play Read this link here. Copy reply",
    );
    const aligned = alignSpeechTokensToDomTokens(speech, dom);
    expect(aligned).toEqual([0, 1, 5, 6, 7, 8]);
  });

  it("recovers when speech omits a token present in the DOM and when DOM has duplicate words", () => {
    const speech = tokenizeSpeechWords("one two three");
    const dom = tokenizeSpeechWords("one two extra two three");
    const aligned = alignSpeechTokensToDomTokens(speech, dom);
    expect(aligned[0]).toBe(0);
    expect(aligned[1]).toBe(1);
    expect(aligned[2]).toBe(4);
  });

  it("maps multiple segments sequentially against one DOM token list", () => {
    const segments = ["First sentence.", "Second sentence."];
    const dom = tokenizeSpeechWords("First sentence. Raw URL marker Second sentence.");
    const maps = buildSegmentDomMaps(segments, dom);
    expect(maps[0]).toEqual([0, 1]);
    expect(maps[1]).toEqual([5, 6]);
  });

  it("distributes segment duration across words with sentence punctuation pauses", () => {
    const words = buildTimedWords("Short sentence. Longer second sentence, with clause.", 2_000);
    expect(words.length).toBe(7);
    expect(words[0]?.startMs).toBe(0);
    expect(words.at(-1)?.endMs).toBeCloseTo(2_000, 5);
    for (let index = 1; index < words.length; index += 1) {
      expect(words[index]!.startMs).toBeCloseTo(words[index - 1]!.endMs, 5);
      expect(words[index]!.startMs).toBeGreaterThan(words[index - 1]!.startMs);
    }
    expect(words[0]?.sentenceIndex).toBe(0);
    expect(words[1]?.sentenceIndex).toBe(0);
    expect(words[2]?.sentenceIndex).toBe(1);
    expect(words[6]?.sentenceIndex).toBe(1);
  });

  it("finds the active word across the segment position", () => {
    const words = buildTimedWords("One two three four.", 1_000);
    expect(findActiveWordIndex(words, -1)).toBe(0);
    expect(findActiveWordIndex(words, 0)).toBe(0);
    expect(findActiveWordIndex(words, 300)).toBeGreaterThanOrEqual(0);
    expect(findActiveWordIndex(words, 999)).toBe(3);
    expect(findActiveWordIndex(words, 5_000)).toBe(3);
    expect(findActiveWordIndex([], 100)).toBe(-1);
  });

  it("computes smooth auto-scroll targets keeping the active word near the reading line", () => {
    const base = {
      viewportTop: 100,
      viewportHeight: 1_000,
      scrollHeight: 5_000,
      clientHeight: 1_000,
      wordHeight: 20,
      targetRatio: 0.42,
    };
    expect(computeAutoScrollTop({ ...base, wordTop: 120, scrollTop: 0 })).toBe(0);
    expect(computeAutoScrollTop({ ...base, wordTop: 600, scrollTop: 0 })).toBe(90);
    expect(computeAutoScrollTop({ ...base, wordTop: 400, scrollTop: 0 })).toBe(0);
    expect(computeAutoScrollTop({ ...base, wordTop: 400, scrollTop: 500 })).toBe(390);
    expect(computeAutoScrollTop({ ...base, wordTop: 4_990, scrollTop: 4_000 })).toBe(4_000);
  });

  it("computes clamped playback position for preparing, playing, and paused phases", () => {
    expect(
      computePlaybackPositionMs(
        { phase: "preparing", segmentDurationMs: 1_000, segmentStartedAt: 100, pausedAt: null },
        500,
      ),
    ).toBe(0);
    expect(
      computePlaybackPositionMs(
        { phase: "playing", segmentDurationMs: 1_000, segmentStartedAt: 100, pausedAt: null },
        600,
      ),
    ).toBe(500);
    expect(
      computePlaybackPositionMs(
        { phase: "playing", segmentDurationMs: 1_000, segmentStartedAt: 100, pausedAt: null },
        2_000,
      ),
    ).toBe(1_000);
    expect(
      computePlaybackPositionMs(
        { phase: "paused", segmentDurationMs: 1_000, segmentStartedAt: 100, pausedAt: 450 },
        9_999,
      ),
    ).toBe(350);
  });
});

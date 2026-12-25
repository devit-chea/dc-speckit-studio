import { describe, expect, it } from "vitest";
import { EMPTY_TRANSCRIPT } from "./transcript";
import { TranscriptCache } from "./transcript-cache";

function entry(lastSeq: number, runId: string | null = "run-1") {
  return { transcript: { ...EMPTY_TRANSCRIPT, lastSeq }, isEnded: false, runId };
}

describe("TranscriptCache", () => {
  it("should return what was stored for a session", () => {
    const cache = new TranscriptCache(2);
    cache.set("a", entry(5));
    expect(cache.get("a", "run-1")?.transcript.lastSeq).toBe(5);
  });

  it("should evict the least recently used session when over the limit", () => {
    const cache = new TranscriptCache(2);
    cache.set("a", entry(1));
    cache.set("b", entry(2));
    cache.get("a", "run-1");
    cache.set("c", entry(3));
    expect(cache.get("b", "run-1")).toBeUndefined();
    expect(cache.get("a", "run-1")).toBeDefined();
    expect(cache.get("c", "run-1")).toBeDefined();
  });

  it("should forget a deleted session", () => {
    const cache = new TranscriptCache(2);
    cache.set("a", entry(1));
    cache.delete("a");
    expect(cache.get("a", "run-1")).toBeUndefined();
  });

  it("should not return a transcript cached for a different run of the same session", () => {
    const cache = new TranscriptCache(2);
    cache.set("a", entry(500, "run-1"));
    expect(cache.get("a", "run-2")).toBeUndefined();
  });

  it("should keep a session that isn't running under its own key", () => {
    const cache = new TranscriptCache(2);
    cache.set("a", entry(0, null));
    expect(cache.get("a", null)).toBeDefined();
    expect(cache.get("a", "run-1")).toBeUndefined();
  });
});

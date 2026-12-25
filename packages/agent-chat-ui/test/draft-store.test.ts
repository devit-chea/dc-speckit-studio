import { describe, expect, it, vi } from "vitest";
import { createComposerDraftStore } from "../src/core/index.js";

describe("ComposerDraftStore", () => {
  it("should initialize with empty or provided initial draft and read synchronously via getDraft", () => {
    const empty = createComposerDraftStore();
    expect(empty.getDraft()).toBe("");

    const seeded = createComposerDraftStore("Initial prompt");
    expect(seeded.getDraft()).toBe("Initial prompt");
  });

  it("should notify subscribers on change and skip notifications on no-op writes", () => {
    const store = createComposerDraftStore("hello");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.setDraft("hello");
    expect(listener).toHaveBeenCalledTimes(0);

    store.setDraft((prev) => prev);
    expect(listener).toHaveBeenCalledTimes(0);

    store.setDraft("hello world");
    expect(store.getDraft()).toBe("hello world");
    expect(listener).toHaveBeenCalledTimes(1);

    store.setDraft((prev) => `${prev}!`);
    expect(store.getDraft()).toBe("hello world!");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.setDraft("after unsubscribe");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getDraft()).toBe("after unsubscribe");
  });

  it("should clear draft to empty string and deduplicate repeated clears", () => {
    const store = createComposerDraftStore("some text");
    const listener = vi.fn();
    store.subscribe(listener);

    store.clear();
    expect(store.getDraft()).toBe("");
    expect(listener).toHaveBeenCalledTimes(1);

    store.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("should replace a leading slash command prefix without losing trailing draft text", () => {
    const store = createComposerDraftStore("/summarize build chat");
    store.applySlashCommand("/review ");
    expect(store.getDraft()).toBe("/review build chat");

    store.setDraft("plain text draft");
    store.applySlashCommand("/deploy ");
    expect(store.getDraft()).toBe("/deploy plain text draft");

    store.setDraft("");
    store.applySlashCommand("/help ");
    expect(store.getDraft()).toBe("/help ");
  });

  it("should isolate multiple concurrent draft store instances", () => {
    const storeA = createComposerDraftStore("first");
    const storeB = createComposerDraftStore("second");
    const listenerA = vi.fn();
    const listenerB = vi.fn();
    storeA.subscribe(listenerA);
    storeB.subscribe(listenerB);

    storeA.setDraft("updated first");
    expect(storeA.getDraft()).toBe("updated first");
    expect(storeB.getDraft()).toBe("second");
    expect(listenerA).toHaveBeenCalledTimes(1);
    expect(listenerB).toHaveBeenCalledTimes(0);
  });
});

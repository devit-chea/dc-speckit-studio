import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadVoiceDictationEnabled,
  saveVoiceDictationEnabled,
  subscribeVoiceDictationEnabled,
  VOICE_DICTATION_ENABLED_STORAGE_KEY,
} from "./dictation-settings.js";

afterEach(() => {
  vi.unstubAllGlobals();
  saveVoiceDictationEnabled(true);
});

describe("local voice dictation enabled setting", () => {
  it("defaults to enabled and saves the disabled state locally", () => {
    expect(loadVoiceDictationEnabled()).toBe(true);
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    const listener = vi.fn();
    const unsubscribe = subscribeVoiceDictationEnabled(listener);
    expect(saveVoiceDictationEnabled(false)).toBe(false);
    expect(store.get(VOICE_DICTATION_ENABLED_STORAGE_KEY)).toBe("false");
    expect(loadVoiceDictationEnabled()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(saveVoiceDictationEnabled(true)).toBe(true);
    expect(store.get(VOICE_DICTATION_ENABLED_STORAGE_KEY)).toBe("true");
  });
});

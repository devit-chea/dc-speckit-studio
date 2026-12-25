import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SPEECH_SETTINGS,
  KOKORO_VOICE_OPTIONS,
  loadSpeechSettings,
  saveSpeechSettings,
  SPEECH_SETTINGS_STORAGE_KEY,
  subscribeSpeechSettings,
} from "./speech-settings.js";

afterEach(() => {
  vi.unstubAllGlobals();
  saveSpeechSettings(DEFAULT_SPEECH_SETTINGS);
});

describe("local speech settings", () => {
  it("defaults to enabled, Heart voice, and normal speed without browser storage", () => {
    expect(loadSpeechSettings()).toEqual({ enabled: true, voice: "af_heart", speed: 1 });
    expect(KOKORO_VOICE_OPTIONS.some((option) => option.value === "af_heart")).toBe(true);
  });

  it("saves enabled, voice, and speed locally, notifies subscribers, and validates values", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
    const listener = vi.fn();
    const unsubscribe = subscribeSpeechSettings(listener);
    const saved = saveSpeechSettings({ enabled: false, voice: "am_michael", speed: 1.2 });
    expect(saved).toEqual({ enabled: false, voice: "am_michael", speed: 1.2 });
    expect(JSON.parse(store.get(SPEECH_SETTINGS_STORAGE_KEY) ?? "{}")).toEqual(saved);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();

    expect(saveSpeechSettings({ voice: "unknown_voice", speed: 99 })).toEqual({
      enabled: false,
      voice: "af_heart",
      speed: 1,
    });
  });
});

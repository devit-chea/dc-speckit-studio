import { describe, expect, it } from "vitest";
import {
  getSavedHarnessPrefs,
  readSavedHarnessPrefs,
  saveHarnessConfigPref,
  saveHarnessModePref,
} from "./harness-session-prefs";

function makeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("per-harness session preferences persistence (mode, model, effort)", () => {
  it("should persist mode, model, effort, and boolean toggles per harness in isolation", () => {
    const storage = makeStorage();

    saveHarnessConfigPref(storage, "agy", "mode", "auto");
    saveHarnessConfigPref(storage, "agy", "model", "gemini-4-neon");
    saveHarnessConfigPref(storage, "agy", "thought_level", "xhigh");
    saveHarnessModePref(storage, "claude", "plan");
    saveHarnessConfigPref(storage, "claude", "fast_mode", true);

    expect(getSavedHarnessPrefs(storage, "agy")).toEqual({
      modeId: null,
      configOptions: {
        mode: "auto",
        model: "gemini-4-neon",
        thought_level: "xhigh",
      },
    });
    expect(getSavedHarnessPrefs(storage, "claude")).toEqual({
      modeId: "plan",
      configOptions: {
        fast_mode: true,
      },
    });
    expect(getSavedHarnessPrefs(storage, "opencode")).toEqual({
      modeId: null,
      configOptions: {},
    });
  });

  it("should ignore corrupt storage payloads safely", () => {
    const storage = makeStorage();
    storage.setItem("speckit_studio_harness_prefs", "{not-json");
    expect(readSavedHarnessPrefs(storage)).toEqual({});
    expect(getSavedHarnessPrefs(storage, "agy")).toEqual({ modeId: null, configOptions: {} });
  });
});

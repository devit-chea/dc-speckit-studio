import { describe, expect, it } from "vitest";
import {
  buildDictationButtonModel,
  capabilityUnavailableFallback,
  elapsedMsFrom,
  errorNoticeForCode,
  formatElapsed,
  hasInsertableTranscript,
  normalizeDictationLevel,
  type DictationSnapshot,
} from "./dictation-view-model.js";

function snapshot(overrides: Partial<DictationSnapshot> = {}): DictationSnapshot {
  return {
    capabilities: { ok: true, available: true, maxDurationMs: 300_000, stopTimeoutMs: 55_000 },
    phase: "idle",
    sessionId: null,
    ownerId: null,
    contextKey: null,
    startedAt: null,
    autoStopped: false,
    level: null,
    canDictate: true,
    notice: null,
    ...overrides,
  };
}

describe("dictation view model", () => {
  it("normalizes finite dB levels, clamps, and ignores invalid samples", () => {
    expect(normalizeDictationLevel({ rmsDb: -30, peakDb: -10 }).volume).toBeGreaterThan(0);
    expect(normalizeDictationLevel({ rmsDb: 0, peakDb: 0 }).volume).toBe(1);
    expect(normalizeDictationLevel({ rmsDb: -120, peakDb: -120 }).volume).toBe(0);
    expect(normalizeDictationLevel(null)).toEqual({ volume: 0, bands: [0, 0, 0, 0, 0] });
    expect(normalizeDictationLevel({ rmsDb: Number.NaN, peakDb: -1 })).toEqual({
      volume: 0,
      bands: [0, 0, 0, 0, 0],
    });
    const bands = normalizeDictationLevel({ rmsDb: -12, peakDb: -3 }).bands;
    expect(bands).toHaveLength(5);
    for (const band of bands) {
      expect(band).toBeGreaterThanOrEqual(0);
      expect(band).toBeLessThanOrEqual(1);
    }
  });

  it("checks insertable transcripts and bounds, and formats elapsed time", () => {
    expect(hasInsertableTranscript("hello")).toBe(true);
    expect(hasInsertableTranscript("   \n\t")).toBe(false);
    expect(hasInsertableTranscript("")).toBe(false);
    expect(hasInsertableTranscript("x".repeat(256 * 1024 + 1))).toBe(false);
    expect(elapsedMsFrom(1000, 6500)).toBe(5500);
    expect(elapsedMsFrom(0, 999_999, 300_000)).toBe(300_000);
    expect(elapsedMsFrom(null, 6500)).toBe(0);
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(65_000)).toBe("1:05");
  });

  it("maps error codes and unavailable capabilities to fixed safe copy", () => {
    const mic = errorNoticeForCode("microphone_unavailable");
    expect(mic).toMatchObject({ kind: "error", canRetry: true, dismissible: true });
    expect(mic.text).toContain("microphone");
    expect(mic.guidance).toContain("microphone access");

    const timeout = errorNoticeForCode("transcription_timeout");
    expect(timeout.text).toContain("didn't finish transcribing");
    expect(timeout.text).toContain("draft was not changed");

    const tooLarge = errorNoticeForCode("transcript_too_large");
    expect(tooLarge.text).toContain("too long");
    expect(tooLarge.guidance).toBe("Try a shorter recording.");

    const unavailable = errorNoticeForCode("dictation_unavailable", "Hex needs an update to use voice dictation with Studio.", "Update the Hex desktop app, then try again.");
    expect(unavailable.text).toBe("Hex needs an update to use voice dictation with Studio.");
    expect(unavailable.guidance).toBe("Update the Hex desktop app, then try again.");

    const invalidModel = errorNoticeForCode("invalid_model");
    expect(invalidModel.text).toBe("That voice dictation model isn't available.");
    expect(invalidModel.guidance).toBe("Choose a model from the list, then try again.");

    const notInstalled = errorNoticeForCode("model_not_installed");
    expect(notInstalled.text).toBe("That voice dictation model isn't installed in Hex.");
    expect(notInstalled.guidance).toBe("Install it in the Hex desktop app first, then check again.");

    const switchFailed = errorNoticeForCode("model_switch_failed");
    expect(switchFailed.text).toBe("Couldn't switch the voice dictation model.");
    expect(switchFailed.guidance).toBe("Check Hex and try again.");

    const fallback = capabilityUnavailableFallback("hex_not_running");
    expect(fallback).toMatchObject({ ok: true, available: false, reason: "hex_not_running" });
    expect(fallback.message).toContain("Hex desktop app");
    expect(fallback.guidance).toContain("Open Hex");
    expect(errorNoticeForCode("unknown-code").text).toBe("Voice dictation failed. Your draft was not changed.");
  });

  it("builds accessible ChatDictationButton models for every state without using browser speech", () => {
    const onToggle = () => {};
    const idle = buildDictationButtonModel({
      snapshot: snapshot(),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(idle.label).toBe("Start voice dictation");
    expect(idle.dictation.isSupported).toBe(true);
    expect(idle.dictation.isListening).toBe(false);
    expect(idle.interactive).toBe(true);
    expect(idle.showCancel).toBe(false);
    expect(idle.tooltip).toContain("Space");

    const checking = buildDictationButtonModel({
      snapshot: snapshot({ capabilities: null, phase: "checking" }),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(checking.label).toBe("Checking voice dictation…");
    expect(checking.dictation.isSupported).toBe(false);

    const unavailable = buildDictationButtonModel({
      snapshot: snapshot({
        capabilities: capabilityUnavailableFallback("hex_not_running"),
        phase: "unavailable",
      }),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(unavailable.label).toBe("Voice dictation unavailable");
    expect(unavailable.dictation.isSupported).toBe(false);
    expect(unavailable.tooltip).toContain("Hex desktop app");

    const disabled = buildDictationButtonModel({
      snapshot: snapshot(),
      localEnabled: false,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(disabled.label).toBe("Voice dictation unavailable while the composer is disabled");
    expect(disabled.dictation.isSupported).toBe(false);

    const busy = buildDictationButtonModel({
      snapshot: snapshot({ phase: "recording", ownerId: "other", sessionId: "s", startedAt: 1000 }),
      localEnabled: true,
      hasOtherActive: true,
      reducedMotion: false,
      onToggle,
    });
    expect(busy.label).toBe("Voice dictation is active in another composer");
    expect(busy.dictation.isSupported).toBe(false);

    const recording = buildDictationButtonModel({
      snapshot: snapshot({
        phase: "recording",
        ownerId: "me",
        sessionId: "s",
        startedAt: 1000,
        level: { rmsDb: -20, peakDb: -4 },
      }),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(recording.label).toBe("Stop voice dictation");
    expect(recording.dictation.isSupported).toBe(true);
    expect(recording.dictation.isListening).toBe(true);
    expect(recording.dictation.volume).toBeGreaterThan(0);
    expect(recording.showCancel).toBe(true);
    expect(recording.tooltip).toContain("Space");

    const reduced = buildDictationButtonModel({
      snapshot: snapshot({
        phase: "recording",
        ownerId: "me",
        sessionId: "s",
        startedAt: 1000,
        level: { rmsDb: -20, peakDb: -4 },
      }),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: true,
      onToggle,
    });
    expect(reduced.dictation.isListening).toBe(true);
    expect(reduced.dictation.volume).toBe(0);
    expect(reduced.dictation.bands).toEqual([0, 0, 0, 0, 0]);

    const transcribing = buildDictationButtonModel({
      snapshot: snapshot({ phase: "transcribing", ownerId: "me", sessionId: "s", startedAt: 1000 }),
      localEnabled: true,
      hasOtherActive: false,
      reducedMotion: false,
      onToggle,
    });
    expect(transcribing.label).toBe("Transcribing voice dictation…");
    expect(transcribing.dictation.isSupported).toBe(false);
    expect(transcribing.showCancel).toBe(true);
  });
});

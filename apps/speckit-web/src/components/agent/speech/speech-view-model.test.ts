import { describe, expect, it } from "vitest";
import { buildSpeechPlan } from "./speech-text.js";
import {
  audioUnsupportedSpeechAvailability,
  buildSpeechControlModel,
  checkingSpeechAvailability,
  errorCodeFromSpeechError,
  formatSpeechProgress,
  noTransportSpeechAvailability,
  noticeCodeForAvailability,
  noticeForError,
  speechAvailabilityFromCapabilities,
  speechNoticeForCode,
  SPEECH_NOTICE_COPY,
  type SpeechAvailability,
} from "./speech-view-model.js";

const PLAN = buildSpeechPlan("Hello from Kokoro.");

describe("speech view-model", () => {
  it("maps availability states from capabilities and browser support", () => {
    expect(speechAvailabilityFromCapabilities({ available: true })).toEqual({
      status: "available",
      engineInfo: { model: "Kokoro-82M-v1.0-ONNX", voice: "af_heart", speed: 1, sampleRate: 24000 },
    });
    expect(
      speechAvailabilityFromCapabilities({
        available: false,
        reason: "speech_model_missing",
        guidance: "Download the model",
      }),
    ).toEqual({ status: "unavailable", reason: "speech_model_missing", guidance: "Download the model" });
    expect(checkingSpeechAvailability()).toEqual({ status: "checking" });
    expect(noTransportSpeechAvailability()).toMatchObject({ status: "unavailable", reason: "speech_unavailable" });
    expect(audioUnsupportedSpeechAvailability()).toMatchObject({
      status: "unavailable",
      reason: "audio_output_unavailable",
    });
  });

  it("maps every contract error/busy/unavailable code to safe copy, guidance, and retry flags", () => {
    const expectations: Array<[string, boolean, "error" | "info"]> = [
      ["speech_model_missing", true, "error"],
      ["speech_unavailable", true, "error"],
      ["speech_unreachable", true, "error"],
      ["speech_busy", true, "error"],
      ["speech_timeout", true, "error"],
      ["speech_failed", true, "error"],
      ["speech_session_not_found", true, "error"],
      ["speech_idle", true, "error"],
      ["invalid_request", true, "error"],
      ["speech_protocol_error", true, "error"],
      ["audio_output_unavailable", true, "error"],
      ["speech_no_prose", false, "info"],
      ["speech_too_long", false, "info"],
      ["speech_completed", false, "info"],
      ["speech_stopped", false, "info"],
    ];
    for (const [code, canRetry, kind] of expectations) {
      const notice = speechNoticeForCode(code, { replyKey: "session:block" });
      expect(notice.code).toBe(code);
      expect(notice.kind).toBe(kind);
      expect(notice.canRetry).toBe(canRetry);
      expect(notice.replyKey).toBe("session:block");
      expect(notice.message).toBeTruthy();
      expect(notice.message).not.toContain("https://");
    }
    expect(speechNoticeForCode("unknown-code")).toMatchObject({ code: "speech_failed", kind: "error" });
    expect(noticeForError(Object.assign(new Error("x"), { code: "speech_busy" }), "k")).toMatchObject({
      code: "speech_busy",
      message: "Another Studio window is currently reading aloud.",
      guidance: "Try again when it finishes.",
      canRetry: true,
    });
    expect(
      noticeForError(
        Object.assign(new Error("x"), {
          code: "speech_model_missing",
          body: { error: { details: { guidance: "server guidance" } } },
        }),
      ),
    ).toMatchObject({ guidance: "server guidance" });
    expect(errorCodeFromSpeechError(new DOMException("aborted", "AbortError"))).toBe("aborted");
    expect(errorCodeFromSpeechError(new Error("network"))).toBe("speech_unreachable");
  });

  it("maps availability reasons to notice codes", () => {
    const cases: Array<[SpeechAvailability, string]> = [
      [{ status: "unavailable", reason: "speech_model_missing" }, "speech_model_missing"],
      [{ status: "unavailable", reason: "audio_output_unavailable" }, "audio_output_unavailable"],
      [{ status: "error", reason: "speech_unreachable" }, "speech_unreachable"],
      [{ status: "error", reason: "speech_protocol_error" }, "speech_protocol_error"],
      [{ status: "unavailable", reason: "speech_unavailable" }, "speech_unavailable"],
    ];
    for (const [availability, code] of cases) expect(noticeCodeForAvailability(availability)).toBe(code);
  });

  it("formats progress for preparing, playing, and paused single/multi-segment replies", () => {
    expect(formatSpeechProgress("preparing", 0, 3)).toBe("Preparing to read aloud…");
    expect(formatSpeechProgress("playing", 0, 1)).toBe("Reading response aloud");
    expect(formatSpeechProgress("playing", 1, 3)).toBe("Reading · 2 of 3");
    expect(formatSpeechProgress("paused", 0, 1)).toBe("Paused");
    expect(formatSpeechProgress("paused", 1, 3)).toBe("Paused · 2 of 3");
  });

  it("builds control models for every state including disabled explanations", () => {
    const available: SpeechAvailability = {
      status: "available",
      engineInfo: { model: "Kokoro-82M-v1.0-ONNX", voice: "af_heart", speed: 1, sampleRate: 24000 },
    };
    const idle = buildSpeechControlModel({ plan: PLAN, availability: available, active: null, replyKey: "r" });
    expect(idle).toMatchObject({ state: "idle", canActivate: true, isUnavailable: false, primaryLabel: "Read response aloud" });

    const checking = buildSpeechControlModel({
      plan: PLAN,
      availability: { status: "checking" },
      active: null,
      replyKey: "r",
    });
    expect(checking).toMatchObject({ state: "checking", isUnavailable: true, canActivate: false });

    const unavailable = buildSpeechControlModel({
      plan: PLAN,
      availability: { status: "unavailable", reason: "speech_model_missing", guidance: "Install model" },
      active: null,
      replyKey: "r",
    });
    expect(unavailable).toMatchObject({
      state: "unavailable",
      isUnavailable: true,
      canActivate: true,
      description: "Install model",
    });

    const noProse = buildSpeechControlModel({
      plan: buildSpeechPlan("```ts\ncode\n```"),
      availability: available,
      active: null,
      replyKey: "r",
    });
    expect(noProse).toMatchObject({ state: "no_prose", isUnavailable: true, canActivate: true });
    expect(noProse.description).toBe(SPEECH_NOTICE_COPY.speech_no_prose.message);

    const tooLong = buildSpeechControlModel({
      plan: buildSpeechPlan("a".repeat(20_001)),
      availability: available,
      active: null,
      replyKey: "r",
    });
    expect(tooLong).toMatchObject({ state: "too_long", isUnavailable: true, canActivate: true });
    expect(tooLong.description).toBe(SPEECH_NOTICE_COPY.speech_too_long.message);

    const activeBase = {
      replyKey: "r",
      contentFingerprint: "f",
      segmentIndex: 1,
      segmentCount: 3,
      startedAt: 1,
      pausedAt: null,
      segmentDurationMs: 1_000,
      segmentStartedAt: 1,
    };
    const preparing = buildSpeechControlModel({
      plan: PLAN,
      availability: available,
      active: { ...activeBase, phase: "preparing" },
      replyKey: "r",
    });
    expect(preparing).toMatchObject({ state: "preparing", showStop: true, showPause: false });
    const playing = buildSpeechControlModel({
      plan: PLAN,
      availability: available,
      active: { ...activeBase, phase: "playing" },
      replyKey: "r",
    });
    expect(playing).toMatchObject({ state: "playing", showPause: true, showStop: true });
    expect(playing.progressText).toBe("Reading · 2 of 3");
    const paused = buildSpeechControlModel({
      plan: PLAN,
      availability: available,
      active: { ...activeBase, phase: "paused", pausedAt: 2 },
      replyKey: "r",
    });
    expect(paused).toMatchObject({ state: "paused", showResume: true, showStop: true });
    expect(paused.progressText).toBe("Paused · 2 of 3");

    const otherReplyActive = buildSpeechControlModel({
      plan: PLAN,
      availability: available,
      active: { ...activeBase, replyKey: "other", phase: "playing" },
      replyKey: "r",
    });
    expect(otherReplyActive.state).toBe("idle");
  });
});

import { describe, expect, it } from "vitest";
import {
  capabilityAvailable,
  capabilityFromError,
  capabilityUnavailable,
  classifyFailure,
  createFailure,
  dictationTimeoutFailure,
  failureToErrorEvent,
  sessionNotFoundFailure,
} from "../src/modules/dictation/dictation-errors.js";
import { DictationRuntimeError } from "../src/modules/dictation/hex-dictation.runtime.js";

const hexError = (code: string, remoteCode?: string) => ({
  name: "HexError",
  code,
  ...(remoteCode ? { remoteCode } : {}),
  message: "raw internal detail /secret/path",
});

describe("dictation error/capability copy mapping", () => {
  it("returns available capability with fixed bounds", () => {
    expect(capabilityAvailable()).toEqual({
      available: true,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });
  });

  it("maps unavailable reasons to safe fixed copy/guidance", () => {
    for (const reason of ["hex_not_running", "hex_incompatible", "capture_unavailable", "unavailable"] as const) {
      const capability = capabilityUnavailable(reason);
      expect(capability.available).toBe(false);
      expect(capability.reason).toBe(reason);
      expect(capability.message).toBeTruthy();
      expect(capability.guidance).toBeTruthy();
      expect(capability.message).not.toContain("raw internal detail");
      expect(capability.maxDurationMs).toBe(300_000);
      expect(capability.stopTimeoutMs).toBe(55_000);
    }
  });

  it("maps Hex SDK probe failures to reasons without raw internals", () => {
    expect(capabilityFromError(hexError("startup-failed")).reason).toBe("hex_not_running");
    expect(capabilityFromError(hexError("startup-timeout")).reason).toBe("hex_not_running");
    expect(capabilityFromError(hexError("incompatible-api")).reason).toBe("hex_incompatible");
    expect(capabilityFromError(hexError("invalid-handshake")).reason).toBe("hex_incompatible");
    expect(capabilityFromError(hexError("request-failed", "service-capture-unavailable")).reason).toBe(
      "capture_unavailable",
    );
    expect(capabilityFromError(hexError("request-failed", "weird")).reason).toBe("unavailable");
    expect(capabilityFromError(new Error("boom"))).toEqual({
      available: false,
      reason: "unavailable",
      message: capabilityUnavailable("unavailable").message,
      guidance: capabilityUnavailable("unavailable").guidance,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });
  });

  it("classifies start/finish failures into stable codes/statuses/messages/guidance", () => {
    const busy = classifyFailure(hexError("request-failed", "dictation-busy"), "start");
    expect(busy).toMatchObject({ code: "dictation_busy", status: 409 });
    expect(busy.message).toBe("Another dictation is already in progress.");
    expect(busy.guidance).toBeTruthy();
    expect(busy.message).not.toContain("raw internal");

    const mic = classifyFailure(hexError("request-failed", "microphone-lost"), "finish");
    expect(mic).toMatchObject({ code: "microphone_unavailable", status: 503 });
    expect(mic.guidance).toContain("microphone access");

    const unavail = classifyFailure(hexError("startup-failed"), "start");
    expect(unavail).toMatchObject({ code: "dictation_unavailable", status: 503, reason: "hex_not_running" });
    expect(unavail.message).toBe(capabilityUnavailable("hex_not_running").message);

    const capture = classifyFailure(hexError("request-failed", "service-capture-unavailable"), "start");
    expect(capture).toMatchObject({ code: "dictation_unavailable", status: 503, reason: "capture_unavailable" });

    const timeout = classifyFailure(hexError("request-failed", "dictation-timeout"), "finish");
    expect(timeout).toMatchObject({ code: "transcription_timeout", status: 504 });
    expect(timeout.message).toContain("didn't finish transcribing");

    const generic = classifyFailure(new Error("unknown"), "start");
    expect(generic).toMatchObject({ code: "dictation_failed", status: 502 });
    expect(generic.message).toBe("Voice dictation failed. Your draft was not changed.");
  });

  it("passes through DictationRuntimeError failures and exposes helpers", () => {
    const failure = createFailure("dictation_failed", 502);
    const wrapped = new DictationRuntimeError(failure);
    expect(classifyFailure(wrapped, "start")).toBe(failure);
    expect(capabilityFromError(wrapped)).toMatchObject({ available: false, reason: "unavailable" });
    expect(dictationTimeoutFailure()).toMatchObject({ code: "dictation_timeout", status: 504 });
    expect(sessionNotFoundFailure()).toMatchObject({ code: "dictation_session_not_found", status: 404 });
    const event = failureToErrorEvent({ ...failure, guidance: "Try again." });
    expect(event).toMatchObject({ type: "error", code: "dictation_failed", guidance: "Try again." });
  });
});

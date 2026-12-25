import { describe, expect, it } from "vitest";
import {
  capabilityAvailable,
  capabilityFromProbeError,
  capabilityUnavailable,
  createSpeechFailure,
  failureFromRuntimeError,
  modelGuidance,
  SPEECH_UNAVAILABLE_COPY,
} from "../src/modules/speech/speech-errors.js";
import {
  REQUIRED_KOKORO_MODEL_FILES,
  SPEECH_DEFAULT_SPEED,
  SPEECH_DEFAULT_VOICE,
  SPEECH_DTYPE,
  SPEECH_ENGINE,
  SPEECH_MODEL_ID,
  SPEECH_SAMPLE_RATE,
  SpeechRuntimeError,
} from "../src/modules/speech/speech.runtime.js";

describe("speech error and capability mapping", () => {
  it("returns available capability defaults", () => {
    expect(capabilityAvailable()).toEqual({
      available: true,
      engine: SPEECH_ENGINE,
      model: SPEECH_MODEL_ID,
      voice: SPEECH_DEFAULT_VOICE,
      speed: SPEECH_DEFAULT_SPEED,
      sampleRate: SPEECH_SAMPLE_RATE,
      dtype: SPEECH_DTYPE,
    });
  });

  it("returns safe unavailable copy and model guidance with all required files", () => {
    const missing = capabilityUnavailable("speech_model_missing");
    expect(missing).toMatchObject({ available: false, reason: "speech_model_missing" });
    expect(missing.guidance).toBe(SPEECH_UNAVAILABLE_COPY.speech_model_missing.guidance);
    const guidance = modelGuidance("/tmp/kokoro");
    for (const file of REQUIRED_KOKORO_MODEL_FILES) expect(guidance).toContain(file);
    expect(guidance).toContain("/tmp/kokoro");
  });

  it("maps runtime errors to safe HTTP failure codes without leaking internals", () => {
    const cases: Array<[string, number]> = [
      ["speech_busy", 409],
      ["speech_timeout", 504],
      ["speech_unavailable", 503],
      ["speech_failed", 500],
    ];
    for (const [code, status] of cases) {
      const failure = failureFromRuntimeError(new SpeechRuntimeError(code as never));
      expect(failure).toMatchObject({ code, status });
      expect(JSON.stringify(failure)).not.toContain("secret response text");
    }
    const cancelled = failureFromRuntimeError(new SpeechRuntimeError("speech_cancelled"));
    expect(cancelled).toMatchObject({ code: "speech_session_not_found", status: 409 });
    const unknown = failureFromRuntimeError(new Error("raw model error with secret response text"));
    expect(unknown).toMatchObject({ code: "speech_failed", status: 500 });
    expect(JSON.stringify(unknown)).not.toContain("secret response text");
  });

  it("creates failures with status/message/guidance and probe fallbacks", () => {
    expect(createSpeechFailure("speech_busy", 409, { details: { retryAfterMs: 5 } })).toMatchObject({
      code: "speech_busy",
      status: 409,
      details: { retryAfterMs: 5 },
    });
    expect(capabilityFromProbeError(new Error("boom"), "/tmp/model")).toMatchObject({
      available: false,
      reason: "speech_unavailable",
    });
  });
});

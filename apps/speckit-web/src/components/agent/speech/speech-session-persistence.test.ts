import { describe, expect, it } from "vitest";
import {
  SPEECH_SESSION_STORAGE_KEY,
  clearPersistedSpeechSession,
  readPersistedSpeechSession,
  writePersistedSpeechSession,
  type PersistedSpeechSession,
  type SpeechSessionStorage,
} from "./speech-session-persistence.js";

function memoryStorage(): SpeechSessionStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

const sample: PersistedSpeechSession = {
  version: 1,
  replyKey: "document:feature:001-demo:spec.md",
  contentFingerprint: "120:deadbeef",
  segmentIndex: 2,
  positionMs: 1_250,
  phase: "playing",
  voice: "af_heart",
  speed: 1.2,
  savedAt: 100,
};

describe("speech session persistence", () => {
  it("round-trips a persisted session", () => {
    const storage = memoryStorage();
    writePersistedSpeechSession(storage, sample);
    expect(readPersistedSpeechSession(storage)).toEqual(sample);
    clearPersistedSpeechSession(storage);
    expect(storage.getItem(SPEECH_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("rejects malformed or unsupported persisted sessions", () => {
    const storage = memoryStorage();
    storage.setItem(SPEECH_SESSION_STORAGE_KEY, "{broken");
    expect(readPersistedSpeechSession(storage)).toBeNull();
    storage.setItem(SPEECH_SESSION_STORAGE_KEY, JSON.stringify({ ...sample, version: 2 }));
    expect(readPersistedSpeechSession(storage)).toBeNull();
    storage.setItem(SPEECH_SESSION_STORAGE_KEY, JSON.stringify({ ...sample, segmentIndex: -1 }));
    expect(readPersistedSpeechSession(storage)).toBeNull();
    storage.setItem(SPEECH_SESSION_STORAGE_KEY, JSON.stringify({ ...sample, phase: "preparing" }));
    expect(readPersistedSpeechSession(storage)).toBeNull();
  });

  it("degrades gracefully when storage is unavailable or throws", () => {
    expect(readPersistedSpeechSession(null)).toBeNull();
    const throwing: SpeechSessionStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readPersistedSpeechSession(throwing)).toBeNull();
    expect(() => writePersistedSpeechSession(throwing, sample)).not.toThrow();
    expect(() => clearPersistedSpeechSession(throwing)).not.toThrow();
  });
});

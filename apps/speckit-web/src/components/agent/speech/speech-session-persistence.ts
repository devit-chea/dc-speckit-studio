export const SPEECH_SESSION_STORAGE_KEY = "speckit_studio_speech_session";

export type PersistedSpeechPhase = "playing" | "paused";

export interface PersistedSpeechSession {
  version: 1;
  replyKey: string;
  contentFingerprint: string;
  segmentIndex: number;
  positionMs: number;
  phase: PersistedSpeechPhase;
  voice?: string;
  speed?: number;
  savedAt: number;
}

export interface SpeechSessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserSpeechSessionStorage(): SpeechSessionStorage | null {
  try {
    if (typeof sessionStorage === "undefined" || typeof sessionStorage.getItem !== "function") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizePersistedSpeechSession(value: unknown): PersistedSpeechSession | null {
  if (!isRecord(value)) return null;
  if (value.version !== 1) return null;
  if (typeof value.replyKey !== "string" || value.replyKey.length === 0) return null;
  if (typeof value.contentFingerprint !== "string" || value.contentFingerprint.length === 0) return null;
  if (typeof value.segmentIndex !== "number" || !Number.isFinite(value.segmentIndex) || value.segmentIndex < 0) {
    return null;
  }
  if (typeof value.positionMs !== "number" || !Number.isFinite(value.positionMs) || value.positionMs < 0) {
    return null;
  }
  if (value.phase !== "playing" && value.phase !== "paused") return null;
  const savedAt = typeof value.savedAt === "number" && Number.isFinite(value.savedAt) ? value.savedAt : Date.now();
  return {
    version: 1,
    replyKey: value.replyKey,
    contentFingerprint: value.contentFingerprint,
    segmentIndex: Math.floor(value.segmentIndex),
    positionMs: value.positionMs,
    phase: value.phase,
    ...(typeof value.voice === "string" && value.voice.length > 0 ? { voice: value.voice } : {}),
    ...(typeof value.speed === "number" && Number.isFinite(value.speed) ? { speed: value.speed } : {}),
    savedAt,
  };
}

export function readPersistedSpeechSession(
  storage: SpeechSessionStorage | null,
): PersistedSpeechSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SPEECH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    return normalizePersistedSpeechSession(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function writePersistedSpeechSession(
  storage: SpeechSessionStorage | null,
  session: PersistedSpeechSession,
): void {
  if (!storage) return;
  try {
    storage.setItem(SPEECH_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Keep playback state in memory when browser storage is unavailable or full.
  }
}

export function clearPersistedSpeechSession(storage: SpeechSessionStorage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(SPEECH_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures while tearing down a session.
  }
}

import { useSyncExternalStore } from "react";

export interface SpeechSettings {
  enabled: boolean;
  voice: string;
  speed: number;
}

export interface SpeechVoiceOption {
  value: string;
  label: string;
  description: string;
}

export const KOKORO_VOICE_OPTIONS: readonly SpeechVoiceOption[] = [
  { value: "af_heart", label: "Heart", description: "American English · Female" },
  { value: "af_bella", label: "Bella", description: "American English · Female" },
  { value: "af_nicole", label: "Nicole", description: "American English · Female" },
  { value: "af_sarah", label: "Sarah", description: "American English · Female" },
  { value: "af_sky", label: "Sky", description: "American English · Female" },
  { value: "af_alloy", label: "Alloy", description: "American English · Female" },
  { value: "af_aoede", label: "Aoede", description: "American English · Female" },
  { value: "af_jessica", label: "Jessica", description: "American English · Female" },
  { value: "af_kore", label: "Kore", description: "American English · Female" },
  { value: "af_nova", label: "Nova", description: "American English · Female" },
  { value: "af_river", label: "River", description: "American English · Female" },
  { value: "am_michael", label: "Michael", description: "American English · Male" },
  { value: "am_fenrir", label: "Fenrir", description: "American English · Male" },
  { value: "am_puck", label: "Puck", description: "American English · Male" },
  { value: "am_adam", label: "Adam", description: "American English · Male" },
  { value: "am_echo", label: "Echo", description: "American English · Male" },
  { value: "am_eric", label: "Eric", description: "American English · Male" },
  { value: "am_liam", label: "Liam", description: "American English · Male" },
  { value: "am_onyx", label: "Onyx", description: "American English · Male" },
  { value: "am_santa", label: "Santa", description: "American English · Male" },
  { value: "bf_emma", label: "Emma", description: "British English · Female" },
  { value: "bf_isabella", label: "Isabella", description: "British English · Female" },
  { value: "bf_alice", label: "Alice", description: "British English · Female" },
  { value: "bf_lily", label: "Lily", description: "British English · Female" },
  { value: "bm_george", label: "George", description: "British English · Male" },
  { value: "bm_fable", label: "Fable", description: "British English · Male" },
  { value: "bm_lewis", label: "Lewis", description: "British English · Male" },
  { value: "bm_daniel", label: "Daniel", description: "British English · Male" },
] as const;

export const SPEECH_SPEED_OPTIONS = [
  { value: 0.8, label: "0.8×" },
  { value: 1, label: "1×" },
  { value: 1.2, label: "1.2×" },
  { value: 1.5, label: "1.5×" },
] as const;

export const SPEECH_SETTINGS_STORAGE_KEY = "speckit_studio_speech_settings";

export const DEFAULT_SPEECH_SETTINGS: SpeechSettings = {
  enabled: true,
  voice: "af_heart",
  speed: 1,
};

const VOICE_SET = new Set(KOKORO_VOICE_OPTIONS.map((option) => option.value));
const SPEED_SET = new Set<number>(SPEECH_SPEED_OPTIONS.map((option) => option.value));

let cachedSettings: SpeechSettings | null = null;
const listeners = new Set<() => void>();

function normalizeSpeechSettings(value: unknown): SpeechSettings {
  if (typeof value !== "object" || value === null) return { ...DEFAULT_SPEECH_SETTINGS };
  const raw = value as Partial<Record<keyof SpeechSettings, unknown>>;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_SPEECH_SETTINGS.enabled,
    voice: typeof raw.voice === "string" && VOICE_SET.has(raw.voice) ? raw.voice : DEFAULT_SPEECH_SETTINGS.voice,
    speed: typeof raw.speed === "number" && SPEED_SET.has(raw.speed) ? raw.speed : DEFAULT_SPEECH_SETTINGS.speed,
  };
}

function readStoredSpeechSettings(): SpeechSettings {
  if (typeof localStorage === "undefined" || typeof localStorage.getItem !== "function") {
    return { ...DEFAULT_SPEECH_SETTINGS };
  }
  try {
    const raw = localStorage.getItem(SPEECH_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SPEECH_SETTINGS };
    return normalizeSpeechSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_SPEECH_SETTINGS };
  }
}

export function loadSpeechSettings(): SpeechSettings {
  if (cachedSettings === null) cachedSettings = readStoredSpeechSettings();
  return cachedSettings;
}

export function saveSpeechSettings(patch: Partial<SpeechSettings>): SpeechSettings {
  const next = normalizeSpeechSettings({ ...loadSpeechSettings(), ...patch });
  cachedSettings = next;
  if (typeof localStorage !== "undefined" && typeof localStorage.setItem === "function") {
    try {
      localStorage.setItem(SPEECH_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the in-memory preference when browser storage is unavailable or full.
    }
  }
  for (const listener of [...listeners]) listener();
  return next;
}

export function subscribeSpeechSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSpeechSettings(): SpeechSettings {
  return useSyncExternalStore(subscribeSpeechSettings, loadSpeechSettings, loadSpeechSettings);
}

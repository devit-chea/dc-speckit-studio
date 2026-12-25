import { useSyncExternalStore } from "react";

export const VOICE_DICTATION_ENABLED_STORAGE_KEY = "speckit_studio_voice_dictation_enabled";

let cachedEnabled: boolean | null = null;
const listeners = new Set<() => void>();

function readStoredEnabled(): boolean {
  if (typeof localStorage === "undefined" || typeof localStorage.getItem !== "function") return true;
  try {
    return localStorage.getItem(VOICE_DICTATION_ENABLED_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function loadVoiceDictationEnabled(): boolean {
  if (cachedEnabled === null) cachedEnabled = readStoredEnabled();
  return cachedEnabled;
}

export function saveVoiceDictationEnabled(enabled: boolean): boolean {
  cachedEnabled = enabled;
  if (typeof localStorage !== "undefined" && typeof localStorage.setItem === "function") {
    try {
      localStorage.setItem(VOICE_DICTATION_ENABLED_STORAGE_KEY, enabled ? "true" : "false");
    } catch {
      // Keep the in-memory preference when browser storage is unavailable or full.
    }
  }
  for (const listener of [...listeners]) listener();
  return enabled;
}

export function subscribeVoiceDictationEnabled(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useVoiceDictationEnabled(): boolean {
  return useSyncExternalStore(subscribeVoiceDictationEnabled, loadVoiceDictationEnabled, loadVoiceDictationEnabled);
}

const STORAGE_KEY = "speckit_studio_harness_prefs";

export interface HarnessSessionPrefs {
  modeId?: string;
  configOptions?: Record<string, string | boolean>;
}

export type SavedHarnessPrefsMap = Record<string, HarnessSessionPrefs>;

export type PrefsStorage = Pick<Storage, "getItem" | "setItem">;

export function readSavedHarnessPrefs(storage: PrefsStorage): SavedHarnessPrefsMap {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: SavedHarnessPrefsMap = {};
    for (const [agentId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;
      const pref: HarnessSessionPrefs = {};
      if (typeof rec.modeId === "string" && rec.modeId.trim()) {
        pref.modeId = rec.modeId.trim();
      }
      if (rec.configOptions && typeof rec.configOptions === "object" && !Array.isArray(rec.configOptions)) {
        const opts: Record<string, string | boolean> = {};
        for (const [k, v] of Object.entries(rec.configOptions as Record<string, unknown>)) {
          if (typeof v === "string" || typeof v === "boolean") opts[k] = v;
        }
        if (Object.keys(opts).length > 0) pref.configOptions = opts;
      }
      if (pref.modeId || pref.configOptions) clean[agentId] = pref;
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeSavedHarnessPrefs(storage: PrefsStorage, prefs: SavedHarnessPrefsMap): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function getSavedHarnessPrefs(
  storage: PrefsStorage,
  agentId: string,
): { modeId: string | null; configOptions: Record<string, string | boolean> } {
  if (!agentId) return { modeId: null, configOptions: {} };
  const all = readSavedHarnessPrefs(storage);
  const entry = all[agentId];
  return {
    modeId: entry?.modeId ?? null,
    configOptions: entry?.configOptions ? { ...entry.configOptions } : {},
  };
}

export function saveHarnessModePref(storage: PrefsStorage, agentId: string, modeId: string): void {
  if (!agentId || !modeId.trim()) return;
  const all = readSavedHarnessPrefs(storage);
  const current = all[agentId] ?? {};
  writeSavedHarnessPrefs(storage, {
    ...all,
    [agentId]: { ...current, modeId: modeId.trim() },
  });
}

export function saveHarnessConfigPref(
  storage: PrefsStorage,
  agentId: string,
  configId: string,
  value: string | boolean,
): void {
  if (!agentId || !configId) return;
  const all = readSavedHarnessPrefs(storage);
  const current = all[agentId] ?? {};
  writeSavedHarnessPrefs(storage, {
    ...all,
    [agentId]: {
      ...current,
      configOptions: {
        ...(current.configOptions ?? {}),
        [configId]: value,
      },
    },
  });
}

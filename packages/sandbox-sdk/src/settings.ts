import type { SbxRunner } from "./runner.js";
import type { SbxSettingRecord } from "./types.js";

function toSettingRecord(rec: Record<string, unknown>): SbxSettingRecord | null {
  const key = typeof rec.key === "string" ? rec.key : typeof rec.name === "string" ? rec.name : null;
  if (!key) return null;
  return {
    key,
    value: rec.value,
    ...(typeof rec.type === "string" ? { type: rec.type } : {}),
    ...(typeof rec.source === "string" ? { source: rec.source } : {}),
    ...(typeof rec.restart === "boolean"
      ? { restartRequired: rec.restart }
      : typeof rec.restart_required === "boolean"
        ? { restartRequired: rec.restart_required }
        : {}),
    ...(typeof rec.description === "string" ? { description: rec.description } : {}),
    raw: rec,
  };
}

/** Daemon & sandbox settings operations over `sbx settings`. */
export class SettingsApi {
  constructor(private readonly runner: SbxRunner) {}

  async list(timeoutMs = 10_000): Promise<SbxSettingRecord[]> {
    const res = await this.runner.run(["settings", "ls", "--json"], { timeoutMs });
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      return [];
    }
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { settings?: unknown }).settings)
        ? (parsed as { settings: unknown[] }).settings
        : [];
    const out: SbxSettingRecord[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const rec = toSettingRecord(item as Record<string, unknown>);
      if (rec) out.push(rec);
    }
    return out;
  }

  async get(key: string, timeoutMs = 10_000): Promise<SbxSettingRecord | null> {
    const res = await this.runner.run(["settings", "get", "--json", key], { timeoutMs });
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return toSettingRecord({ key, ...(parsed as Record<string, unknown>) });
  }

  async set(key: string, value: string, timeoutMs = 10_000): Promise<void> {
    await this.runner.run(["settings", "set", key, value], { timeoutMs });
  }

  async unset(key: string, timeoutMs = 10_000): Promise<void> {
    await this.runner.run(["settings", "unset", key], { timeoutMs });
  }
}

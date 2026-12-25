import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { connect } from "@kitlangton/hex";
import {
  capabilityAvailable,
  capabilityFromError,
  classifyFailure,
  capabilityUnavailable,
  createFailure,
  DictationRuntimeError,
} from "./dictation-errors.js";
import {
  DICTATION_PROBE_TIMEOUT_MS,
  type DictationCapability,
  type DictationModelCatalog,
  type DictationModelInfo,
  type DictationModelSelection,
  type HexDictationFinishResult,
  type HexDictationRecording,
  type HexDictationRuntime,
} from "./hex-dictation.runtime.js";

const HEX_CONTROL_VERSION = 6;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_MODELS = 200;

function unrefTimer(handle: ReturnType<typeof setTimeout>): void {
  const raw = handle as unknown as { unref?: () => void };
  if (typeof raw.unref === "function") raw.unref();
}

export interface ResolveDiscoveryPathOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
  fileExists?: (filePath: string) => boolean;
}

/**
 * Resolves the running Hex desktop app's discovery file.
 *
 * The published @kitlangton/hex 0.3.1 connect() defaults to the legacy
 * "voice-control" support directory on macOS (and a macOS-only path on other
 * platforms), while current Hex writes local-api.json under its "hex" data
 * directory. Resolve the current platform path explicitly, honoring
 * HEX_APPLICATION_SUPPORT_DIR, with a fallback to the legacy location.
 */
export function resolveHexDiscoveryPath(options: ResolveDiscoveryPathOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.homedir ?? os.homedir();
  const fileExists = options.fileExists ?? ((candidate: string) => fs.existsSync(candidate));

  if (env.HEX_APPLICATION_SUPPORT_DIR && env.HEX_APPLICATION_SUPPORT_DIR.length > 0) {
    return path.join(env.HEX_APPLICATION_SUPPORT_DIR, "local-api.json");
  }

  let primaryDirectory: string;
  switch (platform) {
    case "darwin":
      primaryDirectory = path.join(home, "Library", "Application Support", "hex");
      break;
    case "win32":
      primaryDirectory = path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "hex");
      break;
    default:
      primaryDirectory = path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "hex");
      break;
  }
  const primary = path.join(primaryDirectory, "local-api.json");
  if (fileExists(primary)) return primary;

  // Older Hex/SDK builds published the discovery document under voice-control.
  const legacy = path.join(home, "Library", "Application Support", "voice-control", "local-api.json");
  if (platform === "darwin" && fileExists(legacy)) return legacy;

  return primary;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unavailableFailure(reason: "hex_not_running" | "hex_incompatible" | "unavailable") {
  return new DictationRuntimeError(createFailure("dictation_unavailable", 503, { reason }));
}

interface DiscoveryDocument {
  port: number;
  token: string;
  apiVersion: string;
}

async function readDiscovery(discoveryPath: string): Promise<DiscoveryDocument> {
  let raw: string;
  try {
    raw = await fs.promises.readFile(discoveryPath, "utf8");
  } catch {
    throw unavailableFailure("hex_not_running");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw unavailableFailure("unavailable");
  }
  if (!isRecord(parsed)) throw unavailableFailure("unavailable");
  if (parsed.apiVersion !== undefined && parsed.apiVersion !== "2") {
    throw unavailableFailure("hex_incompatible");
  }
  const port = parsed.port;
  const token = parsed.token;
  if (
    !Number.isInteger(port) ||
    (port as number) <= 0 ||
    (port as number) > 65535 ||
    typeof token !== "string" ||
    token.length === 0
  ) {
    throw unavailableFailure("unavailable");
  }
  return { port: port as number, token, apiVersion: "2" };
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

async function controlRequest(
  discoveryPath: string,
  command: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const discovery = await readDiscovery(discoveryPath);
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${discovery.port}/control`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${discovery.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ version: HEX_CONTROL_VERSION, ...command }),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw unavailableFailure("hex_not_running");
  }
  const parsed = await readJsonResponse(response);
  if (!response.ok || !isRecord(parsed)) {
    throw unavailableFailure("unavailable");
  }
  return parsed;
}

function parseModels(reply: Record<string, unknown>): DictationModelInfo[] {
  if (reply.status !== "models" || !Array.isArray(reply.models)) {
    throw unavailableFailure("unavailable");
  }
  const models: DictationModelInfo[] = [];
  for (const entry of reply.models.slice(0, MAX_MODELS)) {
    if (!isRecord(entry)) continue;
    const id = entry.id;
    const name = entry.name;
    const installed = entry.installed;
    if (typeof id !== "string" || id.length === 0 || id.length > 160) continue;
    if (typeof name !== "string" || name.length === 0 || name.length > 200) continue;
    if (typeof installed !== "boolean") continue;
    const languages = Array.isArray(entry.languages)
      ? entry.languages.filter((item): item is string => typeof item === "string").slice(0, 128)
      : [];
    const model: DictationModelInfo = {
      id,
      name,
      installed,
      selected: entry.selected === true,
      languages,
      ...(typeof entry.size === "string" && entry.size.length <= 64 ? { size: entry.size } : {}),
      ...(typeof entry.source === "string" && entry.source.length <= 160 ? { source: entry.source } : {}),
      ...(typeof entry.supports_language_detection === "boolean"
        ? { supportsLanguageDetection: entry.supports_language_detection }
        : {}),
      ...(typeof entry.architecture === "string" && entry.architecture.length <= 64
        ? { architecture: entry.architecture }
        : {}),
    };
    models.push(model);
  }
  return models;
}

function parseSelected(
  reply: Record<string, unknown>,
  models: readonly DictationModelInfo[],
): DictationModelSelection | null {
  if (reply.status !== "status") return null;
  const model = isRecord(reply.model) ? reply.model : null;
  const modelId =
    model && typeof model.id === "string" && model.id.length > 0
      ? model.id
      : (models.find((item) => item.selected)?.id ?? null);
  if (modelId === null) return null;
  const name = model && typeof model.name === "string" && model.name.length > 0 ? model.name : undefined;
  const language =
    model && typeof model.language === "string" && model.language.length > 0 ? model.language : undefined;
  return {
    model: modelId,
    ...(name ? { name } : {}),
    ...(language ? { language } : {}),
  };
}

function parseStatusFlags(reply: Record<string, unknown>): { busy: boolean; preparing: boolean } {
  if (reply.status !== "status") return { busy: false, preparing: false };
  const capture = isRecord(reply.capture) ? reply.capture : null;
  const pendingJobs = capture && typeof capture.pending_jobs === "number" ? capture.pending_jobs : 0;
  const recording = capture ? capture.recording !== null && capture.recording !== undefined : false;
  const model = isRecord(reply.model) ? reply.model : null;
  const preparing = model ? model.preparing !== null && model.preparing !== undefined : false;
  return { busy: recording || pendingJobs > 0, preparing };
}

function modelUseFailure(reply: Record<string, unknown>): DictationRuntimeError | null {
  if (reply.status === "done") return null;
  const code = typeof reply.code === "string" ? reply.code.toLowerCase() : "";
  if (reply.status === "error" && code === "busy") {
    return new DictationRuntimeError(createFailure("dictation_busy", 409));
  }
  if (reply.status === "error" && (code === "not-installed" || code === "model-unavailable" || code === "missing")) {
    return new DictationRuntimeError(createFailure("model_not_installed", 409));
  }
  if (
    reply.status === "error" &&
    (code === "unknown-model" || code === "invalid-value" || code === "invalid-request")
  ) {
    return new DictationRuntimeError(createFailure("invalid_model", 400));
  }
  return new DictationRuntimeError(createFailure("model_switch_failed", 502));
}

function linkAbort(parent: AbortSignal | undefined): { controller: AbortController; detach: () => void } {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parent?.reason);
  if (parent?.aborted) controller.abort(parent.reason);
  else parent?.addEventListener("abort", onAbort, { once: true });
  return { controller, detach: () => parent?.removeEventListener("abort", onAbort) };
}

export class HexSdkDictationRuntime implements HexDictationRuntime {
  async probe(options: { signal?: AbortSignal } = {}): Promise<DictationCapability> {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) controller.abort(options.signal.reason);
    else options.signal?.addEventListener("abort", onParentAbort, { once: true });

    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("probe timeout"));
    }, DICTATION_PROBE_TIMEOUT_MS);
    unrefTimer(timeout);

    try {
      const client = await connect({
        signal: controller.signal,
        discoveryPath: resolveHexDiscoveryPath(),
      });
      const capabilities = await client.capabilities({ signal: controller.signal });
      if (!capabilities.serviceCapture) {
        return capabilityUnavailable("capture_unavailable");
      }
      return capabilityAvailable();
    } catch (error) {
      if (timedOut) return capabilityUnavailable("unavailable");
      return capabilityFromError(error);
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", onParentAbort);
      controller.abort();
    }
  }

  async start(options: { source: string; signal?: AbortSignal }): Promise<HexDictationRecording> {
    try {
      const client = await connect({
        signal: options.signal,
        discoveryPath: resolveHexDiscoveryPath(),
      });
      const handle = await client.dictation.start({ source: options.source });
      return {
        levels: handle.levels,
        finish: async (): Promise<HexDictationFinishResult> => {
          try {
            const result = await handle.finish();
            return { transcript: result.transcript, durationMs: result.durationMs };
          } catch (error) {
            throw new DictationRuntimeError(classifyFailure(error, "finish"));
          }
        },
        cancel: (): Promise<void> => handle.cancel(),
      };
    } catch (error) {
      if (error instanceof DictationRuntimeError) throw error;
      throw new DictationRuntimeError(classifyFailure(error, "start"));
    }
  }

  async listModels(options: { signal?: AbortSignal } = {}): Promise<DictationModelCatalog> {
    const discoveryPath = resolveHexDiscoveryPath();
    const linked = linkAbort(options.signal);
    try {
      const [modelsReply, statusReply] = await Promise.all([
        controlRequest(discoveryPath, { command: "model-list" }, linked.controller.signal),
        controlRequest(discoveryPath, { command: "status" }, linked.controller.signal),
      ]);
      const models = parseModels(modelsReply);
      const selected = parseSelected(statusReply, models);
      const flags = parseStatusFlags(statusReply);
      return {
        models,
        selected,
        canSelect: selected !== null,
        busy: flags.busy,
        preparing: flags.preparing,
      };
    } catch (error) {
      if (error instanceof DictationRuntimeError) throw error;
      if (linked.controller.signal.aborted) throw error;
      throw unavailableFailure("unavailable");
    } finally {
      linked.detach();
      linked.controller.abort();
    }
  }

  async selectModel(options: { model: string; signal?: AbortSignal }): Promise<DictationModelCatalog> {
    if (!MODEL_ID_RE.test(options.model)) {
      throw new DictationRuntimeError(createFailure("invalid_model", 400));
    }
    const discoveryPath = resolveHexDiscoveryPath();
    const linked = linkAbort(options.signal);
    try {
      const reply = await controlRequest(
        discoveryPath,
        { command: "model-use", model: options.model },
        linked.controller.signal,
      );
      const failure = modelUseFailure(reply);
      if (failure) throw failure;
    } catch (error) {
      if (error instanceof DictationRuntimeError) throw error;
      if (linked.controller.signal.aborted) throw error;
      throw unavailableFailure("unavailable");
    } finally {
      linked.detach();
      linked.controller.abort();
    }
    return this.listModels(options);
  }
}

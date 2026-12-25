import type { ConfigChoice, PromptCapabilitiesSummary, SessionConfigOption } from "./types.js";

export type ModelVisionSupport = "supported" | "unsupported" | "unknown";

export interface SessionVisionState {
  agentSupportsImages: boolean;
  modelSupport: ModelVisionSupport;
  /** True when the user is allowed to attach and send images right now. */
  isSupported: boolean;
  /** Human-readable explanation when `isSupported` is false; null when supported. */
  reason: string | null;
}

export interface ModelVisionResolution {
  support: ModelVisionSupport;
  modelName: string | null;
}

function findActiveModelChoice(configOptions: readonly SessionConfigOption[]): ConfigChoice | null {
  const modelOption = configOptions.find((option) => option.type === "select" && option.category === "model");
  if (!modelOption || modelOption.type !== "select") return null;
  for (const entry of modelOption.options) {
    if ("group" in entry) {
      const match = entry.options.find((choice) => choice.value === modelOption.currentValue);
      if (match) return match;
    } else if (entry.value === modelOption.currentValue) {
      return entry;
    }
  }
  return null;
}

function readInputModalities(meta: Record<string, unknown>): string[] | null {
  const direct = meta.inputModalities;
  if (Array.isArray(direct) && direct.every((item) => typeof item === "string")) {
    return direct as string[];
  }
  const modalities = meta.modalities;
  if (modalities && typeof modalities === "object" && !Array.isArray(modalities)) {
    const input = (modalities as { input?: unknown }).input;
    if (Array.isArray(input) && input.every((item) => typeof item === "string")) {
      return input as string[];
    }
  }
  return null;
}

function parseModelMetaVision(meta: Record<string, unknown> | null | undefined): ModelVisionSupport {
  if (!meta || typeof meta !== "object") return "unknown";

  if (typeof meta.vision === "boolean") {
    return meta.vision ? "supported" : "unsupported";
  }
  if (typeof meta.supportsVision === "boolean") {
    return meta.supportsVision ? "supported" : "unsupported";
  }

  const capabilities = meta.capabilities;
  if (capabilities && typeof capabilities === "object" && !Array.isArray(capabilities)) {
    const caps = capabilities as { image?: unknown; vision?: unknown };
    if (typeof caps.image === "boolean") return caps.image ? "supported" : "unsupported";
    if (typeof caps.vision === "boolean") return caps.vision ? "supported" : "unsupported";
  }

  const inputModalities = readInputModalities(meta);
  if (inputModalities && inputModalities.length > 0) {
    return inputModalities.some((m) => m.toLowerCase() === "image") ? "supported" : "unsupported";
  }

  return "unknown";
}

/**
 * Inspect the currently selected model's `_meta` capabilities when exposed by the harness.
 * Returns `"unknown"` when no model option or vision metadata is present.
 */
export function resolveModelVision(configOptions: readonly SessionConfigOption[]): ModelVisionResolution {
  const choice = findActiveModelChoice(configOptions);
  if (!choice) return { support: "unknown", modelName: null };
  return {
    support: parseModelMetaVision(choice._meta),
    modelName: choice.name || choice.value,
  };
}

/**
 * Resolve effective image-attachment availability from agent `promptCapabilities`
 * and active model `_meta` (data-model.md §4).
 *
 * When `isSessionInitialized` is `false` (pre-session composer before the first prompt)
 * and `promptCapabilities` is not yet known (`null`), image attachment stays enabled
 * optimistically so users can compose text and images immediately without waiting on
 * background probing; explicit non-vision agent/model signals and the gateway's
 * post-init prompt check still enforce capability gating.
 */
export function resolveSessionVision(input: {
  promptCapabilities: PromptCapabilitiesSummary | null;
  configOptions: readonly SessionConfigOption[];
  agentLabel: string;
  isSessionInitialized?: boolean;
}): SessionVisionState {
  const model = resolveModelVision(input.configOptions);
  const isSessionInitialized = input.isSessionInitialized ?? true;

  if (!input.promptCapabilities) {
    if (!isSessionInitialized) {
      if (model.support === "unsupported") {
        const label = model.modelName ?? "current model";
        return {
          agentSupportsImages: false,
          modelSupport: "unsupported",
          isSupported: false,
          reason: `The selected model (${label}) does not support vision.`,
        };
      }
      return {
        agentSupportsImages: false,
        modelSupport: model.support,
        isSupported: true,
        reason: null,
      };
    }
    return {
      agentSupportsImages: false,
      modelSupport: model.support,
      isSupported: false,
      reason: "Connect to a vision-capable agent to attach images.",
    };
  }

  if (!input.promptCapabilities.image) {
    return {
      agentSupportsImages: false,
      modelSupport: model.support,
      isSupported: false,
      reason: `${input.agentLabel} does not support image attachments.`,
    };
  }

  if (model.support === "unsupported") {
    const label = model.modelName ?? "current model";
    return {
      agentSupportsImages: true,
      modelSupport: "unsupported",
      isSupported: false,
      reason: `The selected model (${label}) does not support vision.`,
    };
  }

  return {
    agentSupportsImages: true,
    modelSupport: model.support,
    isSupported: true,
    reason: null,
  };
}

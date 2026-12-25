import { describe, expect, it } from "vitest";
import type { SessionConfigOption } from "./types.js";
import { resolveModelVision, resolveSessionVision } from "./vision-capability.js";

function modelConfig(
  currentValue: string,
  meta?: Record<string, unknown> | null,
  name = "Demo Model",
): SessionConfigOption[] {
  return [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue,
      options: [
        {
          group: "default",
          name: "Default",
          options: [{ value: currentValue, name, ...(meta !== undefined ? { _meta: meta } : {}) }],
        },
      ],
    },
  ];
}

describe("resolveModelVision", () => {
  it("should detect explicit unsupported vision metadata variants", () => {
    expect(resolveModelVision(modelConfig("m1", { vision: false }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { supportsVision: false }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { capabilities: { image: false } }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { capabilities: { vision: false } }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { modalities: { input: ["text"] } }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { inputModalities: ["text", "audio"] }))).toEqual({
      support: "unsupported",
      modelName: "Demo Model",
    });
  });

  it("should detect explicit supported vision metadata variants", () => {
    expect(resolveModelVision(modelConfig("m1", { vision: true }))).toEqual({
      support: "supported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { supportsVision: true }))).toEqual({
      support: "supported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { capabilities: { image: true } }))).toEqual({
      support: "supported",
      modelName: "Demo Model",
    });
    expect(resolveModelVision(modelConfig("m1", { modalities: { input: ["text", "image"] } }))).toEqual({
      support: "supported",
      modelName: "Demo Model",
    });
  });

  it("should return unknown when metadata is absent, unrecognized, or no model option exists", () => {
    expect(resolveModelVision([])).toEqual({ support: "unknown", modelName: null });
    expect(resolveModelVision(modelConfig("m1", undefined))).toEqual({ support: "unknown", modelName: "Demo Model" });
    expect(resolveModelVision(modelConfig("m1", null))).toEqual({ support: "unknown", modelName: "Demo Model" });
    expect(resolveModelVision(modelConfig("m1", { modalities: { input: [] } }))).toEqual({
      support: "unknown",
      modelName: "Demo Model",
    });
  });
});

describe("resolveSessionVision (data-model.md §4 matrix)", () => {
  it("row 1: should disable when promptCapabilities is null (connecting / not ready)", () => {
    expect(
      resolveSessionVision({ promptCapabilities: null, configOptions: [], agentLabel: "Claude Code" }),
    ).toEqual({
      agentSupportsImages: false,
      modelSupport: "unknown",
      isSupported: false,
      reason: "Connect to a vision-capable agent to attach images.",
    });
  });

  it("row 2: should disable when agent declares promptCapabilities.image: false", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: { image: false },
        configOptions: modelConfig("m1", { vision: true }),
        agentLabel: "TextBot",
      }),
    ).toEqual({
      agentSupportsImages: false,
      modelSupport: "supported",
      isSupported: false,
      reason: "TextBot does not support image attachments.",
    });
  });

  it("row 3: should disable when agent supports images but active model explicitly does not", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: { image: true },
        configOptions: modelConfig("text-only", { vision: false }, "Text Only"),
        agentLabel: "Claude Code",
      }),
    ).toEqual({
      agentSupportsImages: true,
      modelSupport: "unsupported",
      isSupported: false,
      reason: "The selected model (Text Only) does not support vision.",
    });
  });

  it("row 4: should enable when agent and active model both declare vision support", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: { image: true },
        configOptions: modelConfig("neon-4", { vision: true }, "Gemini 4 Neon"),
        agentLabel: "Antigravity",
      }),
    ).toEqual({
      agentSupportsImages: true,
      modelSupport: "supported",
      isSupported: true,
      reason: null,
    });
  });

  it("row 5: should enable when agent supports images and per-model metadata is absent", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: { image: true },
        configOptions: modelConfig("neon-mini", undefined, "Neon Mini"),
        agentLabel: "Antigravity",
      }),
    ).toEqual({
      agentSupportsImages: true,
      modelSupport: "unknown",
      isSupported: true,
      reason: null,
    });
  });

  it("should allow attaching images before session initialization when promptCapabilities is null", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: null,
        configOptions: [],
        agentLabel: "Google Antigravity",
        isSessionInitialized: false,
      }),
    ).toEqual({
      agentSupportsImages: false,
      modelSupport: "unknown",
      isSupported: true,
      reason: null,
    });
  });

  it("should still disable pre-session image attachments when probed agent or model explicitly lacks vision", () => {
    expect(
      resolveSessionVision({
        promptCapabilities: { image: false },
        configOptions: [],
        agentLabel: "TextBot",
        isSessionInitialized: false,
      }),
    ).toEqual({
      agentSupportsImages: false,
      modelSupport: "unknown",
      isSupported: false,
      reason: "TextBot does not support image attachments.",
    });

    expect(
      resolveSessionVision({
        promptCapabilities: null,
        configOptions: modelConfig("text-only", { vision: false }, "Text Only"),
        agentLabel: "Google Antigravity",
        isSessionInitialized: false,
      }),
    ).toEqual({
      agentSupportsImages: false,
      modelSupport: "unsupported",
      isSupported: false,
      reason: "The selected model (Text Only) does not support vision.",
    });
  });
});

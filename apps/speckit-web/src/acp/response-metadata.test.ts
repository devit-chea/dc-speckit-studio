import { describe, expect, it } from "vitest";
import {
  computeDurationMs,
  extractModelFromMeta,
  formatResponseDuration,
  formatResponseMetadataSummary,
  resolveActiveModelLabel,
} from "./response-metadata";
import type { SessionConfigOption } from "./types";

const FLAT_MODEL_OPTIONS: SessionConfigOption[] = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "claude-opus-4-6",
    options: [
      { value: "claude-sonnet-4-5", name: "Claude Sonnet 4.5" },
      { value: "claude-opus-4-6", name: "Claude Opus 4.6" },
    ],
  },
];

const GROUPED_MODEL_OPTIONS: SessionConfigOption[] = [
  {
    id: "model_select",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "opencode/big-pickle",
    options: [
      {
        group: "default",
        name: "Default",
        options: [{ value: "opencode/big-pickle", name: "Default / OpenCode/Big Pickle" }],
      },
    ],
  },
];

describe("resolveActiveModelLabel", () => {
  it("should resolve the active model name from flat model choices", () => {
    expect(resolveActiveModelLabel(FLAT_MODEL_OPTIONS)).toBe("Claude Opus 4.6");
  });

  it("should resolve the active model name from grouped model choices", () => {
    expect(resolveActiveModelLabel(GROUPED_MODEL_OPTIONS)).toBe("Default / OpenCode/Big Pickle");
  });

  it("should fall back to an id=model select when category is omitted", () => {
    const options: SessionConfigOption[] = [
      {
        id: "model",
        name: "Model",
        type: "select",
        currentValue: "gemini-2.5-pro",
        options: [{ value: "gemini-2.5-pro", name: "Gemini 2.5 Pro" }],
      },
    ];
    expect(resolveActiveModelLabel(options)).toBe("Gemini 2.5 Pro");
  });

  it("should fall back to currentValue when no choice matches", () => {
    const options: SessionConfigOption[] = [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "custom/model-v1",
        options: [],
      },
    ];
    expect(resolveActiveModelLabel(options)).toBe("custom/model-v1");
  });

  it("should return null when no model config option exists", () => {
    expect(resolveActiveModelLabel([])).toBeNull();
    expect(
      resolveActiveModelLabel([{ id: "web", name: "Web", type: "boolean", currentValue: true }]),
    ).toBeNull();
  });
});

describe("extractModelFromMeta", () => {
  it("should resolve a model id in _meta to its human-readable option name when known", () => {
    expect(extractModelFromMeta({ model: "claude-sonnet-4-5" }, FLAT_MODEL_OPTIONS)).toBe("Claude Sonnet 4.5");
  });

  it("should prefer modelName over model and modelId", () => {
    expect(extractModelFromMeta({ modelName: "GPT-5", model: "gpt-5-preview" }, FLAT_MODEL_OPTIONS)).toBe("GPT-5");
  });

  it("should return the raw string when _meta contains a model not in configOptions", () => {
    expect(extractModelFromMeta({ modelId: "o4-mini" }, FLAT_MODEL_OPTIONS)).toBe("o4-mini");
  });

  it("should ignore null, empty, or non-string _meta values", () => {
    expect(extractModelFromMeta(null, FLAT_MODEL_OPTIONS)).toBeNull();
    expect(extractModelFromMeta({ model: "   " }, FLAT_MODEL_OPTIONS)).toBeNull();
    expect(extractModelFromMeta({ model: 42 }, FLAT_MODEL_OPTIONS)).toBeNull();
  });
});

describe("computeDurationMs & formatResponseDuration", () => {
  it("should compute strictly positive durations and ignore zero/negative/invalid timestamps", () => {
    expect(computeDurationMs("2026-12-02T00:00:00.000Z", "2026-12-02T00:00:04.200Z")).toBe(4200);
    expect(computeDurationMs("2026-12-02T00:00:00.000Z", "2026-12-02T00:00:00.000Z")).toBeUndefined();
    expect(computeDurationMs("2026-12-02T00:00:05.000Z", "2026-12-02T00:00:00.000Z")).toBeUndefined();
    expect(computeDurationMs("invalid", "2026-12-02T00:00:05.000Z")).toBeUndefined();
  });

  it("should format sub-second, second, and minute durations cleanly", () => {
    expect(formatResponseDuration(undefined)).toBeNull();
    expect(formatResponseDuration(0)).toBeNull();
    expect(formatResponseDuration(-500)).toBeNull();
    expect(formatResponseDuration(420)).toBe("<1s");
    expect(formatResponseDuration(2000)).toBe("2s");
    expect(formatResponseDuration(4240)).toBe("4.2s");
    expect(formatResponseDuration(9960)).toBe("10s");
    expect(formatResponseDuration(45300)).toBe("45s");
    expect(formatResponseDuration(59700)).toBe("1m");
    expect(formatResponseDuration(72000)).toBe("1m 12s");
    expect(formatResponseDuration(120000)).toBe("2m");
  });
});

describe("formatResponseMetadataSummary", () => {
  it("should join model and formatted duration with a middle dot", () => {
    expect(formatResponseMetadataSummary({ model: "Claude Opus 4.6", durationMs: 4200 })).toBe(
      "Claude Opus 4.6 · 4.2s",
    );
    expect(formatResponseMetadataSummary({ model: "Claude Opus 4.6" })).toBe("Claude Opus 4.6");
    expect(formatResponseMetadataSummary({ durationMs: 4200 })).toBe("4.2s");
    expect(formatResponseMetadataSummary({})).toBeNull();
  });
});

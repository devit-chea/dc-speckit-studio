import { describe, expect, it } from "vitest";
import { pruneUnsupportedPendingConfig } from "../components/agent/use-harness-options-probe";

describe("pruneUnsupportedPendingConfig", () => {
  it("should prune stale pending overrides after a model change", () => {
    const pruned = pruneUnsupportedPendingConfig(
      { model: "haiku", effort: "high", fast_mode: true },
      [
        {
          id: "model",
          name: "Model",
          category: "model",
          type: "select",
          currentValue: "haiku",
          options: [{ value: "haiku", name: "Haiku" }],
        },
      ],
    );
    expect(pruned).toEqual({ model: "haiku" });
  });
});

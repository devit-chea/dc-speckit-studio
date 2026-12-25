import { describe, expect, it } from "vitest";
import {
  deriveComposerControls,
  formatTokens,
  harnessControls,
  tidyChoiceDescription,
  type ComposerConfigOption,
  type ComposerModeState,
} from "../src/core/index.js";

const SAMPLE_MODES: ComposerModeState = {
  currentModeId: "default",
  availableModes: [
    { id: "default", name: "Default" },
    { id: "auto", name: "Auto" },
  ],
};

const SAMPLE_OPTIONS: ComposerConfigOption[] = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "model-alpha",
    options: [
      { value: "model-alpha", name: "Model Alpha" },
      { value: "model-beta", name: "Model Beta" },
    ],
  },
  {
    id: "thought_level",
    name: "Thinking Level",
    category: "thought_level",
    type: "select",
    currentValue: "extra",
    options: [
      { value: "low", name: "Low" },
      { value: "extra", name: "Extra" },
    ],
  },
  {
    id: "mode",
    name: "Mode",
    category: "mode",
    type: "select",
    currentValue: "auto",
    options: [
      { value: "default", name: "Default" },
      { value: "auto", name: "Auto" },
    ],
  },
];

describe("deriveComposerControls / harnessControls", () => {
  it("should export harnessControls as an alias of deriveComposerControls", () => {
    expect(harnessControls).toBe(deriveComposerControls);
  });

  it("should order controls as mode, reasoning, then model", () => {
    const { selects } = deriveComposerControls(SAMPLE_MODES, SAMPLE_OPTIONS);
    expect(selects.map((s) => s.label)).toEqual(["Mode", "Thinking Level", "Model"]);
    expect(selects.map((s) => s.valueLabel)).toEqual(["Auto", "Extra", "Model Alpha"]);
  });

  it("should not show legacy modes when a config option already covers mode", () => {
    const { selects } = deriveComposerControls(SAMPLE_MODES, SAMPLE_OPTIONS);
    expect(selects.filter((s) => s.target.kind === "mode")).toHaveLength(0);
  });

  it("should fall back to legacy modes when no mode option exists", () => {
    const { selects } = deriveComposerControls(SAMPLE_MODES, []);
    expect(selects).toHaveLength(1);
    expect(selects[0]).toMatchObject({ label: "Mode", valueLabel: "Default", target: { kind: "mode" } });
  });

  it("should make long lists searchable and keep runtime-defined groups as sections", () => {
    const models = Array.from({ length: 12 }, (_, i) => ({ value: `m${i}`, name: `Model ${i}` }));
    const { selects } = deriveComposerControls(null, [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "m3",
        options: [
          { group: "free", name: "Free", options: models.slice(0, 6) },
          { group: "paid", name: "Paid", options: models.slice(6) },
        ],
      },
    ]);
    expect(selects[0]).toMatchObject({ isSearchable: true, valueLabel: "Model 3" });
    expect(selects[0]!.sections.map((s) => s.title)).toEqual(["Free", "Paid"]);
  });

  it("should put boolean options into toggles", () => {
    const { selects, toggles } = deriveComposerControls(null, [
      { id: "web", name: "Web search", type: "boolean", currentValue: true },
    ]);
    expect(selects).toHaveLength(0);
    expect(toggles).toEqual([
      {
        key: "web",
        label: "Web search",
        description: null,
        isOn: true,
        configId: "web",
        onValue: true,
        offValue: false,
        order: 3,
      },
    ]);
  });

  it("should turn an On/Off select into a switch that emits the runtime's own values", () => {
    const { selects, toggles } = deriveComposerControls(null, [
      {
        id: "fast",
        name: "Fast mode",
        type: "select",
        currentValue: "disabled-v",
        options: [
          { value: "enabled-v", name: "On" },
          { value: "disabled-v", name: "Off" },
        ],
      },
    ]);
    expect(selects).toHaveLength(0);
    expect(toggles[0]).toMatchObject({
      label: "Fast mode",
      isOn: false,
      onValue: "enabled-v",
      offValue: "disabled-v",
    });
  });

  it("should keep two-choice selects that are not on/off as dropdowns", () => {
    const { selects, toggles } = deriveComposerControls(null, [
      {
        id: "effort",
        name: "Effort",
        category: "thought_level",
        type: "select",
        currentValue: "low",
        options: [
          { value: "low", name: "Low" },
          { value: "high", name: "High" },
        ],
      },
    ]);
    expect(toggles).toHaveLength(0);
    expect(selects[0]).toMatchObject({ label: "Effort" });
  });

  it("should hide empty or single-choice non-model options while keeping single-choice model", () => {
    const { selects, toggles } = deriveComposerControls(null, [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "small",
        options: [{ value: "small", name: "Small" }],
      },
      {
        id: "effort",
        name: "Effort",
        category: "thought_level",
        type: "select",
        currentValue: "none",
        options: [{ value: "none", name: "None" }],
      },
      {
        id: "empty_opt",
        name: "Empty",
        type: "select",
        currentValue: "",
        options: [],
      },
    ]);
    expect(selects.map((s) => s.key)).toEqual(["model"]);
    expect(toggles).toHaveLength(0);
  });
});

describe("tidyChoiceDescription", () => {
  it("should drop a repeated name prefix from model descriptions", () => {
    expect(tidyChoiceDescription("Model Pro", "Model Pro · Best for complex tasks · $4/$20 per Mtok")).toBe(
      "Best for complex tasks · $4/$20 per Mtok",
    );
  });

  it("should keep descriptions that do not start with the name", () => {
    expect(tidyChoiceDescription("Default (recommended)", "Balanced")).toBe("Balanced");
    expect(tidyChoiceDescription("Lite", null)).toBeNull();
  });
});

describe("formatTokens", () => {
  it("should abbreviate thousands and millions", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(42_400)).toBe("42k");
    expect(formatTokens(1_250_000)).toBe("1.3M");
  });
});

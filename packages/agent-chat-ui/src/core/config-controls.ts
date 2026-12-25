export interface ComposerMode {
  id: string;
  name: string;
  description?: string | null;
}

export interface ComposerModeState {
  currentModeId: string;
  availableModes: readonly ComposerMode[];
}

export interface ComposerConfigChoice {
  value: string;
  name: string;
  description?: string | null;
  _meta?: Record<string, unknown> | null;
}

export interface ComposerConfigChoiceGroup {
  group: string;
  name: string;
  options: readonly ComposerConfigChoice[];
}

export type ComposerConfigOption = {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
} & (
  | {
      type: "select";
      currentValue: string;
      options: readonly ComposerConfigChoice[] | readonly ComposerConfigChoiceGroup[];
    }
  | { type: "boolean"; currentValue: boolean }
);

/** Above this many choices a select gets a search field. */
const SEARCHABLE_CHOICE_COUNT = 10;

/** Left-to-right order in the composer footer: mode, reasoning effort, model config, other, then model. */
const CATEGORY_ORDER: Record<string, number> = { mode: 0, thought_level: 1, model_config: 2, model: 4 };
const OTHER_CATEGORY_ORDER = 3;

/** Two-choice selects with these labels are rendered as on/off switches. */
const ON_OFF_PAIRS: [string, string][] = [
  ["on", "off"],
  ["enabled", "disabled"],
  ["yes", "no"],
  ["true", "false"],
];

export type ControlTarget = { kind: "mode" } | { kind: "config"; configId: string };

export interface SelectControl {
  key: string;
  label: string;
  value: string;
  valueLabel: string;
  /** Flat choices, or grouped sections when the runtime grouped them. */
  sections: { title: string | null; choices: ComposerConfigChoice[] }[];
  isSearchable: boolean;
  target: ControlTarget;
  /** Position in the footer, shared with toggles. */
  order: number;
}

export interface ToggleControl {
  key: string;
  label: string;
  description: string | null;
  isOn: boolean;
  configId: string;
  /** What to send for on/off: booleans for boolean options, choice values for on/off selects. */
  onValue: string | boolean;
  offValue: string | boolean;
  order: number;
}

export interface DerivedComposerControls {
  selects: SelectControl[];
  toggles: ToggleControl[];
}

function onOffChoices(
  choices: readonly ComposerConfigChoice[],
): { on: ComposerConfigChoice; off: ComposerConfigChoice } | null {
  if (choices.length !== 2) return null;
  for (const [onName, offName] of ON_OFF_PAIRS) {
    const on = choices.find((c) => c.name.trim().toLowerCase() === onName);
    const off = choices.find((c) => c.name.trim().toLowerCase() === offName);
    if (on && off) return { on, off };
  }
  return null;
}

function isGrouped(
  options: readonly ComposerConfigChoice[] | readonly ComposerConfigChoiceGroup[],
): options is readonly ComposerConfigChoiceGroup[] {
  return options.length > 0 && "group" in options[0]!;
}

function sectionsOf(
  options: readonly ComposerConfigChoice[] | readonly ComposerConfigChoiceGroup[],
): SelectControl["sections"] {
  if (isGrouped(options)) return options.map((g) => ({ title: g.name, choices: [...g.options] }));
  return [{ title: null, choices: [...options] }];
}

function orderOf(option: ComposerConfigOption): number {
  return CATEGORY_ORDER[option.category ?? ""] ?? OTHER_CATEGORY_ORDER;
}

/**
 * Turns runtime session settings into ordered composer footer controls.
 * Explicit `mode`-category config options take precedence over legacy `modes`.
 */
export function deriveComposerControls(
  modes: ComposerModeState | null,
  configOptions: readonly ComposerConfigOption[],
): DerivedComposerControls {
  const selects: SelectControl[] = [];
  const toggles: ToggleControl[] = [];

  const hasModeOption = configOptions.some((o) => o.category === "mode");
  if (modes && modes.availableModes.length > 1 && !hasModeOption) {
    const current = modes.availableModes.find((m) => m.id === modes.currentModeId);
    selects.push({
      key: "mode",
      label: "Mode",
      value: modes.currentModeId,
      valueLabel: current?.name ?? modes.currentModeId,
      sections: [
        {
          title: null,
          choices: modes.availableModes.map((m) => ({ value: m.id, name: m.name, description: m.description })),
        },
      ],
      isSearchable: modes.availableModes.length > SEARCHABLE_CHOICE_COUNT,
      target: { kind: "mode" },
      order: CATEGORY_ORDER.mode!,
    });
  }

  const sorted = [...configOptions].sort((a, b) => orderOf(a) - orderOf(b));
  for (const option of sorted) {
    const order = orderOf(option);
    if (option.type === "boolean") {
      toggles.push({
        key: option.id,
        label: option.name,
        description: option.description ?? null,
        isOn: option.currentValue,
        configId: option.id,
        onValue: true,
        offValue: false,
        order,
      });
      continue;
    }
    const sections = sectionsOf(option.options);
    const choices = sections.flatMap((s) => s.choices);
    // Hide empty selects and single-choice non-model controls.
    if (choices.length === 0 || (option.category !== "model" && choices.length <= 1)) {
      continue;
    }
    const pair = onOffChoices(choices);
    if (pair) {
      toggles.push({
        key: option.id,
        label: option.name,
        description: option.description ?? null,
        isOn: option.currentValue === pair.on.value,
        configId: option.id,
        onValue: pair.on.value,
        offValue: pair.off.value,
        order,
      });
      continue;
    }
    selects.push({
      key: option.id,
      label: option.name,
      value: option.currentValue,
      valueLabel: choices.find((c) => c.value === option.currentValue)?.name ?? option.currentValue,
      sections,
      isSearchable: choices.length > SEARCHABLE_CHOICE_COUNT,
      target: { kind: "config", configId: option.id },
      order,
    });
  }
  return { selects, toggles };
}

/** Backwards-compatible alias of `deriveComposerControls`. */
export const harnessControls = deriveComposerControls;

/**
 * Drops a description's leading repeat of the choice name (e.g. "Model A · Best for…" under "Model A").
 */
export function tidyChoiceDescription(name: string, description: string | null | undefined): string | null {
  if (!description) return null;
  const trimmed = description.trim();
  const prefix = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[·•|:–—-]\\s*`, "i");
  const tidied = trimmed.replace(prefix, "").trim();
  return tidied || null;
}

/** "42k / 200k" style token counts for the usage meter. */
export function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}k`;
  return String(count);
}

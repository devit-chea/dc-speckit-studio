import { HStack } from "@astryxdesign/core/HStack";
import { Selector, type SelectorOptionData, type SelectorOptionType } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { memo, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import {
  tidyChoiceDescription,
  type ComposerAgentOption,
  type ComposerConfigOption,
  type SelectControl,
  type ToggleControl,
} from "../core/index.js";
import { ComposerOptionsMenu } from "./composer-options-menu.js";
import { ComposerUsageMeter } from "./composer-usage-meter.js";
import { DefaultAgentIcon } from "./default-agent-icon.js";
import type { ComposerLabels, ComposerOptionsMenuConfig, ComposerRuntimeConfig } from "./types.js";

/** Structural width of a row in a setting menu with descriptions (model, mode…). */
const SETTING_ROW_WIDTH = 300;
/** Minimum row width for description-less setting menus (e.g. Effort). */
const COMPACT_SETTING_ROW_STYLE = { minInlineSize: 120 } as const;

export type FooterControl = (SelectControl & { kind: "select" }) | (ToggleControl & { kind: "toggle" });

function renderSettingOption(option: SelectorOptionData) {
  return (
    <VStack gap={0.5} width={SETTING_ROW_WIDTH}>
      <Text maxLines={1}>{option.label ?? option.value}</Text>
      {option.description ? (
        <Text type="supporting" color="secondary" maxLines={2} hasTruncateTooltip={false}>
          {option.description}
        </Text>
      ) : null}
    </VStack>
  );
}

function renderCompactSettingOption(option: SelectorOptionData) {
  return (
    <VStack maxWidth={SETTING_ROW_WIDTH} style={COMPACT_SETTING_ROW_STYLE}>
      <Text maxLines={1}>{option.label ?? option.value}</Text>
    </VStack>
  );
}

function hasSettingDescriptions(control: SelectControl): boolean {
  return control.sections.some((section) =>
    section.choices.some((choice) => Boolean(tidyChoiceDescription(choice.name, choice.description))),
  );
}

function toSelectorOptions(control: SelectControl): SelectorOptionType[] {
  const toOption = (c: { value: string; name: string; description?: string | null }) => {
    const description = tidyChoiceDescription(c.name, c.description);
    return { value: c.value, label: c.name, ...(description ? { description } : {}) };
  };
  if (control.sections.length === 1 && control.sections[0]!.title === null) {
    return [{ type: "section" as const, title: control.label, options: control.sections[0]!.choices.map(toOption) }];
  }
  return control.sections.map((s) => ({ type: "section" as const, title: s.title ?? "", options: s.choices.map(toOption) }));
}

function isModeOrModelControl(
  control: { kind: "select"; target: SelectControl["target"] } | { kind: "toggle" },
  configOptions: readonly ComposerConfigOption[],
): boolean {
  if (control.kind !== "select") return false;
  const target = control.target;
  if (target.kind === "mode") return true;
  const opt = configOptions.find((o) => o.id === target.configId);
  return opt?.category === "mode" || opt?.category === "model" || opt?.id === "model";
}

function controlSkeletonWidth(
  control: { kind: "select"; target: SelectControl["target"] } | { kind: "toggle" },
  configOptions: readonly ComposerConfigOption[],
): number {
  if (control.kind !== "select") return 72;
  const target = control.target;
  if (target.kind === "mode") return 76;
  const opt = configOptions.find((o) => o.id === target.configId);
  if (opt?.category === "mode") return 76;
  if (opt?.category === "model" || opt?.id === "model") return 116;
  return 72;
}

export interface ComposerFooterControlsProps {
  runtime: ComposerRuntimeConfig;
  footerControls: readonly FooterControl[];
  isSettingsDisabled: boolean;
  isWorking: boolean;
  optionsMenu?: ComposerOptionsMenuConfig;
  renderAgentIcon?: (agent: ComposerAgentOption, size: "xsm" | "sm") => ReactNode;
  labels?: ComposerLabels;
  leadingActions?: ReactNode;
  trailingActions?: ReactNode;
}

export const ComposerFooterControls = memo(function ComposerFooterControls({
  runtime,
  footerControls,
  isSettingsDisabled,
  isWorking,
  optionsMenu,
  renderAgentIcon,
  labels,
  leadingActions,
  trailingActions,
}: ComposerFooterControlsProps) {
  const agentOptions = useMemo(
    () =>
      runtime.agents.map((a) => ({
        value: a.id,
        label: a.label,
        description: a.isAvailable ? (a.description ?? "") : (a.unavailableDescription ?? "Not available"),
        disabled: !a.isAvailable,
      })),
    [runtime.agents],
  );

  const agentById = useMemo(() => new Map(runtime.agents.map((a) => [a.id, a])), [runtime.agents]);
  const activeAgent = runtime.agentId ? agentById.get(runtime.agentId) : undefined;

  const renderIcon = useCallback(
    (agent: ComposerAgentOption | undefined, size: "xsm" | "sm"): ReactNode => {
      if (!agent) return <DefaultAgentIcon size={size} />;
      if (renderAgentIcon) return renderAgentIcon(agent, size);
      return <DefaultAgentIcon iconUrl={agent.iconUrl} size={size} />;
    },
    [renderAgentIcon],
  );

  const renderAgentOptionWithIcon = useCallback(
    (option: SelectorOptionData) => {
      const agent = agentById.get(option.value);
      return (
        <HStack gap={2} align="start" width={SETTING_ROW_WIDTH}>
          {renderIcon(agent, "sm")}
          <VStack gap={0.5}>
            <Text maxLines={1}>{option.label ?? option.value}</Text>
            {option.description ? (
              <Text type="supporting" color="secondary" maxLines={2} hasTruncateTooltip={false}>
                {option.description}
              </Text>
            ) : null}
          </VStack>
        </HStack>
      );
    },
    [agentById, renderIcon],
  );

  const hasEmptyCatalog = runtime.hasLoadedAgents === true && runtime.agents.length === 0;
  const activeStartIcon = runtime.agentId
    ? renderIcon(activeAgent ?? { id: runtime.agentId, label: runtime.agentId, isAvailable: true }, "xsm")
    : undefined;

  return (
    <HStack gap={1} align="center" wrap="wrap">
      {leadingActions}
      <ComposerUsageMeter usage={runtime.usage} isWorking={isWorking} />
      <Selector
        label="Agent"
        isLabelHidden
        size="sm"
        variant="ghost"
        startIcon={activeStartIcon}
        renderOption={renderAgentOptionWithIcon}
        options={agentOptions}
        value={runtime.agentId || undefined}
        placeholder={
          hasEmptyCatalog
            ? (labels?.emptyAgentsPlaceholder ?? "No agents available")
            : (labels?.pickAgentPlaceholder ?? "Pick an agent")
        }
        isDisabled={!runtime.canSwitchAgent || hasEmptyCatalog}
        disabledMessage={
          hasEmptyCatalog
            ? (labels?.emptyAgentsDisabledMessage ?? "Configure an agent to start chatting")
            : (labels?.lockedAgentMessage ?? "Start a new chat to use a different agent")
        }
        onChange={(id) => id && runtime.onAgentChange(id)}
      />
      {runtime.isLoadingControls && footerControls.length === 0 ? (
        <HStack gap={1.5} align="center" aria-busy="true" aria-label={labels?.loadingControlsLabel ?? "Loading agent options"}>
          <Skeleton width={76} height={26} radius={2} index={0} />
          <Skeleton width={116} height={26} radius={2} index={1} />
          <Skeleton width={72} height={26} radius={2} index={2} />
          <Skeleton width={26} height={26} radius={2} index={3} />
        </HStack>
      ) : (
        <>
          <FooterConfigControls
            controls={footerControls}
            runtime={runtime}
            isSettingsDisabled={isSettingsDisabled}
          />
          {optionsMenu ? <ComposerOptionsMenu config={optionsMenu} /> : null}
        </>
      )}
      {trailingActions}
    </HStack>
  );
});

function FooterConfigControls({
  controls,
  runtime,
  isSettingsDisabled,
}: {
  controls: readonly FooterControl[];
  runtime: ComposerRuntimeConfig;
  isSettingsDisabled: boolean;
}) {
  const items: ReactElement[] = [];
  let hasRenderedDependentSkeleton = false;

  controls.forEach((control, index) => {
    if (runtime.isLoadingDependentControls && !isModeOrModelControl(control, runtime.configOptions)) {
      if (!hasRenderedDependentSkeleton) {
        hasRenderedDependentSkeleton = true;
        items.push(
          <HStack key="__loading-dependent__" gap={1.5} align="center" aria-busy="true" aria-label="Loading model options">
            <Skeleton width={72} height={26} radius={2} index={index} />
          </HStack>,
        );
      }
      return;
    }

    if (runtime.loadingControlKeys?.has(control.key)) {
      items.push(
        <HStack
          key={control.key}
          align="center"
          aria-busy="true"
          aria-label={`Updating ${control.label.toLowerCase()}`}
        >
          <Skeleton
            width={controlSkeletonWidth(control, runtime.configOptions)}
            height={26}
            radius={2}
            index={index}
          />
        </HStack>,
      );
      return;
    }

    items.push(
      control.kind === "toggle" ? (
        <Switch
          key={control.key}
          label={control.label}
          labelPosition="start"
          size="sm"
          value={control.isOn}
          isDisabled={isSettingsDisabled}
          onChange={(isOn) => runtime.onSetConfig(control.configId, isOn ? control.onValue : control.offValue)}
        />
      ) : (
        <Selector
          key={control.key}
          label={control.label}
          isLabelHidden
          size="sm"
          variant="ghost"
          hasSearch={control.isSearchable}
          searchPlaceholder={`Search ${control.label.toLowerCase()}`}
          options={toSelectorOptions(control)}
          renderOption={hasSettingDescriptions(control) ? renderSettingOption : renderCompactSettingOption}
          value={control.value}
          isDisabled={isSettingsDisabled}
          onChange={(value) => {
            if (!value || value === control.value) return;
            if (control.target.kind === "mode") runtime.onSetMode(value);
            else runtime.onSetConfig(control.target.configId, value);
          }}
        />
      ),
    );
  });

  if (runtime.isLoadingDependentControls && !hasRenderedDependentSkeleton) {
    items.push(
      <HStack key="__loading-dependent__" gap={1.5} align="center" aria-busy="true" aria-label="Loading model options">
        <Skeleton width={72} height={26} radius={2} index={controls.length} />
      </HStack>,
    );
  }

  return <>{items}</>;
}

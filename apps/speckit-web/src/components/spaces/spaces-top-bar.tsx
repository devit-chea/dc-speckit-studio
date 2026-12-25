import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { LayoutHeader } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import {
  ArrowLeft,
  BookOpenText,
  Columns2,
  FolderPlus,
  Maximize,
  Minimize,
  Moon,
  PanelLeft,
  PanelRight,
  PenLine,
  RefreshCw,
  Save,
  Search,
  Share2,
  Sun,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { EditorViewMode } from "../markdown-studio";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import type { FeatureSummary } from "../../utils/sdd-status";
import { ARTIFACT_CHAIN, ARTIFACT_LABELS, type ArtifactSlot } from "./spaces-docs";

const TOPBAR_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto minmax(max-content, 1fr)",
};

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

interface SpacesTopBarProps {
  projectName: string;
  features: FeatureSummary[];
  featureId: string;
  onFeatureChange: (featureId: string) => void;
  activeSlot: ArtifactSlot | "";
  onSlotSelect: (slot: ArtifactSlot) => void;
  viewMode: EditorViewMode;
  onViewModeChange: (mode: EditorViewMode) => void;
  isDirty: boolean;
  isSaving: boolean;
  canSave: boolean;
  onSave: () => void;
  canReload: boolean;
  onReload: () => void;
  isZen: boolean;
  onToggleZen: () => void;
  isNavigatorOpen: boolean;
  onToggleNavigator: () => void;
  isAssistantOpen: boolean;
  onToggleAssistant: () => void;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
  onOpenPalette: () => void;
  onBack: () => void;
  onCreateFeature: () => void;
  onOpenShare?: () => void;
  isReadonly: boolean;
}

export function SpacesTopBar(props: SpacesTopBarProps) {
  const feature = props.features.find((f) => f.id === props.featureId) ?? null;

  // Feature artifacts are meaningless without a feature, so only the constitution is offered then.
  const slots = feature ? ARTIFACT_CHAIN : ARTIFACT_CHAIN.filter((slot) => slot === "constitution");
  const slotExists = (slot: ArtifactSlot) =>
    slot === "constitution" || Boolean(feature?.files.includes(slot));

  return (
    <LayoutHeader hasDivider padding={0} label="Spaces toolbar">
      <Section variant="transparent" height="var(--spacing-11)" paddingInline={3} paddingBlock={0}>
        <HStack
          role="toolbar"
          aria-label="Spaces workspace"
          width="100%"
          height="100%"
          align="center"
          gap={3}
          style={TOPBAR_GRID_STYLE}
        >
          <HStack gap={1.5} align="center" style={{ minWidth: 0 }}>
            <IconButton
              label="Back to project"
              tooltip="Back to project"
              size="sm"
              variant="ghost"
              icon={<Icon icon={ArrowLeft} size="xsm" color="secondary" />}
              onClick={props.onBack}
            />
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <Text size="sm" weight="semibold" maxLines={1}>
              {props.projectName}
            </Text>
            {props.features.length > 0 && (
              <>
                <Text size="sm" color="secondary">
                  /
                </Text>
                <Selector
                  label="Feature in Spaces"
                  isLabelHidden
                  size="sm"
                  variant="ghost"
                  hasSearch
                  searchPlaceholder="Search features…"
                  emptySearchText="No matching features"
                  options={props.features.map((f) => ({ value: f.id, label: f.id }))}
                  value={props.featureId || undefined}
                  placeholder="Pick a feature"
                  onChange={(v) => v && props.onFeatureChange(v)}
                />
              </>
            )}
            {!feature && !props.isReadonly && (
              <Button
                label="Start a feature"
                size="sm"
                variant="secondary"
                icon={<Icon icon={FolderPlus} size="xsm" />}
                onClick={props.onCreateFeature}
              />
            )}
          </HStack>

          <HStack height="100%" align="end">
            <TabList
              value={props.activeSlot}
              onChange={(v) => props.onSlotSelect(v as ArtifactSlot)}
              size="md"
            >
              {slots.map((slot) => (
                <Tab
                  key={slot}
                  value={slot}
                  label={ARTIFACT_LABELS[slot]}
                  endContent={
                    slotExists(slot) ? undefined : (
                      <StatusDot variant="neutral" label="Not created yet" tooltip="Not created yet — opens empty" />
                    )
                  }
                />
              ))}
            </TabList>
          </HStack>

          <HStack gap={2} align="center" justify="end">
            <SegmentedControl
              label="View mode"
              size="sm"
              value={props.viewMode}
              onChange={(v) => props.onViewModeChange(v as EditorViewMode)}
            >
              <SegmentedControlItem value="render" label="Read" icon={<Icon icon={BookOpenText} size="xsm" />} />
              <SegmentedControlItem value="split" label="Split" icon={<Icon icon={Columns2} size="xsm" />} />
              <SegmentedControlItem value="edit" label="Write" icon={<Icon icon={PenLine} size="xsm" />} />
            </SegmentedControl>

            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

            <HStack gap={0.5} align="center">
              <IconButton
                label="Search files and commands (⌘K)"
                tooltip="Search (⌘K)"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Search} size="xsm" color="secondary" />}
                onClick={props.onOpenPalette}
              />
              <IconButton
                label="Reload document from disk"
                tooltip="Reload from disk"
                size="sm"
                variant="ghost"
                isDisabled={!props.canReload}
                icon={<Icon icon={RefreshCw} size="xsm" color="secondary" />}
                onClick={props.onReload}
              />
              <IconButton
                label={formatTooltipWithShortcut(
                  props.isNavigatorOpen ? "Hide documents panel" : "Show documents panel",
                  "toggle-left-panel",
                )}
                tooltip={formatTooltipWithShortcut("Documents", "toggle-left-panel")}
                size="sm"
                variant="ghost"
                icon={
                  <Icon
                    icon={PanelLeft}
                    size="xsm"
                    color={props.isNavigatorOpen ? "primary" : "secondary"}
                  />
                }
                onClick={props.onToggleNavigator}
              />
              <IconButton
                label={formatTooltipWithShortcut(
                  props.isAssistantOpen ? "Hide assistant panel" : "Show assistant panel",
                  "toggle-right-panel",
                )}
                tooltip={formatTooltipWithShortcut("Assistant", "toggle-right-panel")}
                size="sm"
                variant="ghost"
                icon={
                  <Icon
                    icon={PanelRight}
                    size="xsm"
                    color={props.isAssistantOpen ? "primary" : "secondary"}
                  />
                }
                onClick={props.onToggleAssistant}
              />
              <IconButton
                label={formatTooltipWithShortcut(props.isZen ? "Exit zen mode" : "Zen mode", "toggle-zen-mode")}
                tooltip={formatTooltipWithShortcut(props.isZen ? "Exit zen" : "Zen", "toggle-zen-mode")}
                size="sm"
                variant={props.isZen ? "secondary" : "ghost"}
                icon={
                  <Icon
                    icon={props.isZen ? Minimize : Maximize}
                    size="xsm"
                    color={props.isZen ? "primary" : "secondary"}
                  />
                }
                onClick={props.onToggleZen}
              />
              <IconButton
                label={props.colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                tooltip={props.colorMode === "dark" ? "Light mode" : "Dark mode"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={props.colorMode === "dark" ? Sun : Moon} size="xsm" color="secondary" />}
                onClick={props.onToggleColorMode}
              />
            </HStack>

            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

            <HStack gap={1.5} align="center">
              {props.onOpenShare && (
                <Button
                  label="Share"
                  tooltip={feature ? "Share feature (read-only link)" : "Select a feature to share"}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Share2} size="xsm" />}
                  isDisabled={!feature}
                  onClick={props.onOpenShare}
                />
              )}
              {props.isDirty && !props.isSaving && (
                <StatusDot variant="warning" label="Unsaved changes" tooltip="Unsaved changes" />
              )}
              <Button
                label={props.isSaving ? "Saving…" : "Save"}
                size="sm"
                variant={props.isDirty ? "primary" : "secondary"}
                icon={<Icon icon={Save} size="xsm" />}
                isLoading={props.isSaving}
                isDisabled={!props.canSave}
                onClick={props.onSave}
              />
            </HStack>
          </HStack>
        </HStack>
      </Section>
    </LayoutHeader>
  );
}

import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  SdDiagnosticsSummary,
} from "@speckit-studio/client/browser";
import {
  Bot,
  ChevronRight,
  Code2,
  Download,
  GitBranch,
  Layers,
  ListTree,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Redo2,
  Server,
  Settings,
  Share2,
  ShieldCheck,
  Undo2,
  Upload,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import type { SdViewMode } from "../../routes";
import { buildDrilldownBreadcrumbs } from "./sd-canvas-state";

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const COMPACT_TOP_BAR_BREAKPOINT_PX = 1220;
const NARROW_TOP_BAR_BREAKPOINT_PX = 1040;

const VIEW_TYPE_LABELS: Record<string, string> = {
  context: "System Context (L1)",
  container: "Container (L2)",
  component: "Component (L3)",
  deployment: "Deployment",
  flow: "Dynamic Flow",
};

export interface SdTopBarProps {
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  viewMode: SdViewMode;
  diagnosticsSummary: SdDiagnosticsSummary;
  pendingProposalCount: number;
  canUndo: boolean;
  canRedo: boolean;
  isReadonly: boolean;
  isCatalogVisible: boolean;
  onToggleCatalog: () => void;
  isInspectorVisible: boolean;
  onToggleInspector: () => void;
  onSelectView: (viewId: string) => void;
  onSelectViewMode: (mode: SdViewMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenNewElement: () => void;
  onOpenNewView: () => void;
  onOpenEditView?: () => void;
  onOpenManageDeployment?: () => void;
  onOpenProjectSettings?: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onOpenShare?: () => void;
  onSelectElement: (elementId: string) => void;
  onResetDrilldown: () => void;
}

export function SdTopBar(props: SdTopBarProps) {
  const {
    model,
    activeView,
    viewMode,
    diagnosticsSummary,
    pendingProposalCount,
    canUndo,
    canRedo,
    isReadonly,
  } = props;

  const containerRef = useRef<HTMLElement>(null);
  const [barWidth, setBarWidth] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const update = (width: number) => {
      if (width > 0) setBarWidth(width);
    };
    update(el.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isCompact = barWidth !== null && barWidth < COMPACT_TOP_BAR_BREAKPOINT_PX;
  const isNarrow = barWidth !== null && barWidth < NARROW_TOP_BAR_BREAKPOINT_PX;

  const breadcrumbs = buildDrilldownBreadcrumbs(model, activeView);
  const viewOptions = model.views.map((v) => ({
    value: v.id,
    label: v.name,
    description: VIEW_TYPE_LABELS[v.viewType] ?? v.viewType,
  }));

  const addMenuItems: DropdownMenuOption[] = [
    { label: "New Element", icon: <Icon icon={Plus} size="sm" />, onClick: props.onOpenNewElement },
    { label: "New Architecture View", icon: <Icon icon={Layers} size="sm" />, onClick: props.onOpenNewView },
    ...(props.onOpenManageDeployment
      ? [{ label: "Deployment Nodes & Placements", icon: <Icon icon={Server} size="sm" />, onClick: props.onOpenManageDeployment }]
      : []),
    { type: "divider" },
    { label: "Import Project Archive / DSL / Mermaid", icon: <Icon icon={Upload} size="sm" />, onClick: props.onOpenImport },
  ];

  const hasDiagnostics = diagnosticsSummary.errors > 0 || diagnosticsSummary.warnings > 0;

  return (
    <Section ref={containerRef} variant="transparent" padding={0}>
      <Toolbar
        label="System Design workspace toolbar"
        size="md"
        gap={1.5}
        startContent={
          <HStack gap={1.5} align="center">
            <IconButton
              label={formatTooltipWithShortcut(
                props.isCatalogVisible ? "Hide catalog panel" : "Show catalog panel",
                "toggle-left-panel",
              )}
              tooltip={formatTooltipWithShortcut(
                props.isCatalogVisible ? "Hide catalog panel" : "Show catalog panel",
                "toggle-left-panel",
              )}
              size="sm"
              variant="ghost"
              icon={<Icon icon={props.isCatalogVisible ? PanelLeftClose : PanelLeftOpen} size="sm" />}
              onClick={props.onToggleCatalog}
            />
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <Text
              type="body"
              weight="semibold"
              maxLines={1}
              style={{ maxWidth: isCompact ? 120 : 160 }}
            >
              {model.name}
            </Text>
            {!isCompact && (
              <Text
                type="supporting"
                size="xsm"
                color="secondary"
                hasTabularNumbers
                textWrap="nowrap"
              >
                {`rev ${model.revision}`}
              </Text>
            )}

            {viewOptions.length > 0 && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <HStack gap={0.5} align="center">
                  <Selector
                    label="Active Architecture View"
                    isLabelHidden
                    size="sm"
                    variant="ghost"
                    hasSearch
                    searchPlaceholder="Search views…"
                    emptySearchText="No matching views"
                    containerStyle={{ maxWidth: isCompact ? 156 : 210, minWidth: 0 }}
                    controlStyle={{ maxWidth: "100%" }}
                    options={viewOptions}
                    value={activeView?.id ?? viewOptions[0]!.value}
                    onChange={(val) => {
                      if (typeof val === "string") props.onSelectView(val);
                    }}
                  />
                  {!isReadonly && activeView && props.onOpenEditView && (
                    <IconButton
                      label="Manage active view"
                      tooltip="Edit scope, rename, duplicate, or delete view"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={Pencil} size="sm" />}
                      onClick={props.onOpenEditView}
                    />
                  )}
                </HStack>
              </>
            )}

            {breadcrumbs.length > 0 && !isNarrow && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <HStack gap={0.5} align="center" aria-label="Hierarchy drill-down breadcrumbs">
                  <Button label="Top" size="sm" variant="ghost" onClick={props.onResetDrilldown} />
                  {breadcrumbs.map((b) => (
                    <HStack key={b.id} gap={0.5} align="center">
                      <Icon icon={ChevronRight} size="xsm" color="secondary" />
                      <Button label={b.name} size="sm" variant="ghost" onClick={() => props.onSelectElement(b.id)} />
                    </HStack>
                  ))}
                </HStack>
              </>
            )}
          </HStack>
        }
        centerContent={
          <SegmentedControl
            label="Workspace mode"
            size="sm"
            value={viewMode}
            onChange={(val) => props.onSelectViewMode(val as SdViewMode)}
          >
            <SegmentedControlItem
              value="canvas"
              label="Canvas"
              isLabelHidden={isNarrow}
              icon={<Icon icon={Layers} size="xsm" />}
            />
            <SegmentedControlItem
              value="catalog"
              label="Catalog"
              isLabelHidden={isNarrow}
              icon={<Icon icon={ListTree} size="xsm" />}
            />
            <SegmentedControlItem
              value="flows"
              label="Flows"
              isLabelHidden={isNarrow}
              icon={<Icon icon={GitBranch} size="xsm" />}
            />
            <SegmentedControlItem
              value="governance"
              label="Governance"
              isLabelHidden={isNarrow}
              icon={<Icon icon={ShieldCheck} size="xsm" />}
            />
            <SegmentedControlItem
              value="code"
              label="Code"
              isLabelHidden={isNarrow}
              icon={<Icon icon={Code2} size="xsm" />}
            />
            <SegmentedControlItem
              value="agent"
              label={pendingProposalCount > 0 ? `Agent (${pendingProposalCount})` : "Agent"}
              isLabelHidden={isNarrow}
              icon={<Icon icon={Bot} size="xsm" />}
            />
          </SegmentedControl>
        }
        endContent={
          <HStack gap={1.5} align="center">
            {hasDiagnostics && (
              <>
                <HStack gap={1} align="center">
                  {diagnosticsSummary.errors > 0 && (
                    <Token label={`${diagnosticsSummary.errors} err`} size="sm" color="red" />
                  )}
                  {diagnosticsSummary.warnings > 0 && (
                    <Token label={`${diagnosticsSummary.warnings} warn`} size="sm" color="yellow" />
                  )}
                </HStack>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
              </>
            )}

            <HStack gap={0.5} align="center">
              <IconButton
                label="Undo"
                tooltip="Undo (⌘Z)"
                size="sm"
                variant="ghost"
                isDisabled={!canUndo || isReadonly}
                icon={<Icon icon={Undo2} size="sm" />}
                onClick={props.onUndo}
              />
              <IconButton
                label="Redo"
                tooltip="Redo (⇧⌘Z)"
                size="sm"
                variant="ghost"
                isDisabled={!canRedo || isReadonly}
                icon={<Icon icon={Redo2} size="sm" />}
                onClick={props.onRedo}
              />
            </HStack>

            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

            <HStack gap={0.5} align="center">
              {!isReadonly && (
                <DropdownMenu
                  items={addMenuItems}
                  alignment="end"
                  hasChevron={!isCompact}
                  button={{
                    label: "Add",
                    size: "sm",
                    variant: "primary",
                    isIconOnly: isCompact,
                    tooltip: isCompact ? "Add element, view, or import" : undefined,
                    icon: <Icon icon={Plus} size="sm" />,
                  }}
                />
              )}
              {!isReadonly && props.onOpenProjectSettings && (
                <IconButton
                  label="Project settings & profiles"
                  tooltip="Edit project metadata & composable System Profiles"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Settings} size="sm" />}
                  onClick={props.onOpenProjectSettings}
                />
              )}
              {props.onOpenShare && (
                <IconButton
                  label="Share read-only canvas link"
                  tooltip="Share read-only canvas link"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Share2} size="sm" />}
                  onClick={props.onOpenShare}
                />
              )}
              <IconButton
                label="Export project & architecture"
                tooltip="Export Project Archive (.sdproj.json), RFC, DSL, Mermaid, Draw.io, SVG, PNG"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Download} size="sm" />}
                onClick={props.onOpenExport}
              />
            </HStack>

            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

            <IconButton
              label={formatTooltipWithShortcut(
                props.isInspectorVisible ? "Hide inspector panel" : "Show inspector panel",
                "toggle-right-panel",
              )}
              tooltip={formatTooltipWithShortcut(
                props.isInspectorVisible ? "Hide inspector panel" : "Show inspector panel",
                "toggle-right-panel",
              )}
              size="sm"
              variant="ghost"
              icon={<Icon icon={props.isInspectorVisible ? PanelRightClose : PanelRightOpen} size="sm" />}
              onClick={props.onToggleInspector}
            />
          </HStack>
        }
      />
    </Section>
  );
}

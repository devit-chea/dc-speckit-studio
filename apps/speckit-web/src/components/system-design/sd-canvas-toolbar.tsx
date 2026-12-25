import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { DropdownMenu, type DropdownMenuItemData, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { Token } from "@astryxdesign/core/Token";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  RuntimeFlowRecord,
  ViewDensity,
} from "@speckit-studio/client/browser";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Boxes,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Filter,
  Focus,
  GitGraph,
  ImageDown,
  Layers,
  LayoutGrid,
  Maximize,
  Maximize2,
  Minimize,
  Orbit,
  Pause,
  Play,
  Rows3,
  Shield,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Trash2,
  Waypoints,
  Workflow,
  X,
} from "lucide-react";
import { type CSSProperties, memo, useEffect, useMemo, useRef, useState } from "react";
import { useSdCanvasActions, useSdCanvasStore } from "./canvas-store/sd-canvas-provider";
import type { SdLayoutMode } from "./sd-layout";
import type { SdMermaidGroupBy, SdMermaidSyntax } from "./sd-mermaid";
import type { SdConnectorLabelMode } from "./sd-visual-tokens";

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const COMPACT_TOOLBAR_BREAKPOINT_PX = 760;
const NARROW_TOOLBAR_BREAKPOINT_PX = 580;
const EXTRA_NARROW_TOOLBAR_BREAKPOINT_PX = 480;

const DENSITY_HINT: Record<ViewDensity, string> = {
  auto: "Zoom-adaptive",
  full: "Full metadata",
  compact: "Key details",
  minimal: "Titles only",
};

const PERSPECTIVE_LABELS: Record<string, string> = {
  security: "Security Zones",
  ownership: "Ownership",
  criticality: "Criticality",
};

export interface SdCanvasToolbarProps {
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  activeFlow: RuntimeFlowRecord | null;
  selectedElementId: string | null;
  isReadonly: boolean;
  allowLocalExploration?: boolean;
  hasInteractiveNodes: boolean;
  mermaidElementCount: number;
  effectiveMermaidSyntax: SdMermaidSyntax;
  effectiveMermaidGroupBy: SdMermaidGroupBy;
  mermaidSyntaxOptions: Array<{ value: SdMermaidSyntax; label: string }>;
  mermaidGroupOptions: Array<{ value: SdMermaidGroupBy; label: string }>;
  isDisplayMenuDefaultOpen?: boolean;
  onSelectView?: (viewId: string) => void;
  onSaveViewLayout: (
    viewId: string,
    payload: {
      density?: ViewDensity;
      activePerspective?: string;
      isGridVisible?: boolean;
      isSnapToGrid?: boolean;
    },
  ) => Promise<unknown>;
  onRunAutoLayout: (mode: SdLayoutMode) => void;
  onFitView: () => void;
  onExportPng: () => void;
  onAddNote: () => void;
  onRemoveSelectedFromView: () => void;
  onCopyMermaidSource: () => void;
  onDownloadMermaidSvg: () => void;
}

/**
 * Memoized System Design canvas toolbar.
 * Subscribes strictly to toolbar display & filter slices — guaranteed 0 re-renders
 * on element hover, connector hover, card dragging, or pan/zoom.
 */
export const SdCanvasToolbar = memo(function SdCanvasToolbar(props: SdCanvasToolbarProps) {
  const {
    model,
    activeView,
    activeFlow,
    selectedElementId,
    isReadonly,
    allowLocalExploration = false,
    hasInteractiveNodes,
    mermaidElementCount,
    effectiveMermaidSyntax,
    effectiveMermaidGroupBy,
    mermaidSyntaxOptions,
    mermaidGroupOptions,
    isDisplayMenuDefaultOpen,
    onSelectView,
    onSaveViewLayout,
    onRunAutoLayout,
    onFitView,
    onExportPng,
    onAddNote,
    onRemoveSelectedFromView,
    onCopyMermaidSource,
    onDownloadMermaidSvg,
  } = props;

  const containerRef = useRef<HTMLElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState<number | null>(null);
  const [isDisplayOpen, setIsDisplayOpen] = useState(isDisplayMenuDefaultOpen ?? false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const update = (width: number) => {
      if (width > 0) setToolbarWidth(width);
    };
    update(el.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const actions = useSdCanvasActions();
  const renderer = useSdCanvasStore((s) => s.renderer);
  const isFullscreen = useSdCanvasStore((s) => s.isFullscreen);
  const labelMode = useSdCanvasStore((s) => s.labelMode);
  const mermaidLabelMode = useSdCanvasStore((s) => s.mermaidLabelMode);
  const mermaidDirection = useSdCanvasStore((s) => s.mermaidDirection);
  const isMermaidSourceVisible = useSdCanvasStore((s) => s.isMermaidSourceVisible);
  const mermaidSvg = useSdCanvasStore((s) => s.mermaidSvg);
  const isMermaidCopied = useSdCanvasStore((s) => s.isMermaidCopied);
  const isExportingPng = useSdCanvasStore((s) => s.isExportingPng);
  const isFlowAnimated = useSdCanvasStore((s) => s.isFlowAnimated);
  const showMinimap = useSdCanvasStore((s) => s.showMinimap);
  const focusHops = useSdCanvasStore((s) => s.focusHops);
  const isIsolated = useSdCanvasStore((s) => s.isIsolated);
  const directionFilter = useSdCanvasStore((s) => s.directionFilter);
  const presentedFlowId = useSdCanvasStore((s) => s.presentedFlowId);
  const isScenarioPlaying = useSdCanvasStore((s) => s.isScenarioPlaying);

  const presentedFlow = useMemo(
    () =>
      presentedFlowId
        ? (model.runtimeFlows.find((f) => f.id === presentedFlowId) ?? activeFlow ?? null)
        : null,
    [model.runtimeFlows, presentedFlowId, activeFlow],
  );

  const isMermaid = renderer === "mermaid";
  const canExploreLayout = !isReadonly || allowLocalExploration;
  const perspective = activeView?.activePerspective ?? "none";
  const density: ViewDensity = activeView?.density ?? "auto";
  const perspectiveLabel = PERSPECTIVE_LABELS[perspective] ?? null;

  const activeChipCount =
    (!isMermaid && perspectiveLabel ? 1 : 0) +
    (focusHops > 0 ? 1 : 0) +
    (isIsolated ? 1 : 0);
  const compactThreshold = COMPACT_TOOLBAR_BREAKPOINT_PX + activeChipCount * 95 + (presentedFlow ? 80 : 0);
  const narrowThreshold = NARROW_TOOLBAR_BREAKPOINT_PX + activeChipCount * 85;
  const isCompact = toolbarWidth !== null && toolbarWidth < compactThreshold;
  const isNarrow = toolbarWidth !== null && toolbarWidth < narrowThreshold;
  const isExtraNarrow = toolbarWidth !== null && toolbarWidth < EXTRA_NARROW_TOOLBAR_BREAKPOINT_PX;
  const responsiveMenuWidth = toolbarWidth !== null ? Math.min(288, Math.max(232, Math.floor(toolbarWidth - 24))) : 288;
  const responsivePopoverWidth = toolbarWidth !== null ? Math.min(324, Math.max(256, Math.floor(toolbarWidth - 24))) : 324;

  const hasActiveDisplayState =
    focusHops > 0 ||
    isIsolated ||
    (!isMermaid && (perspective !== "none" || showMinimap || isFlowAnimated));

  const scenarioMenuItems: DropdownMenuOption[] = useMemo(() => {
    if (model.runtimeFlows.length === 0) return [];
    const items: DropdownMenuOption[] = [
      {
        type: "section",
        title: "Present Scenario on Canvas",
        items: model.runtimeFlows.map((flow) => ({
          label: flow.name,
          description: `${flow.steps.length} ${flow.steps.length === 1 ? "step" : "steps"}${flow.description ? ` · ${flow.description}` : ""}`,
          icon: <Icon icon={presentedFlow?.id === flow.id ? Check : Play} size="sm" />,
          onClick: () => actions.presentScenario(flow.id, { autoPlay: flow.steps.length > 0 }),
        })),
      },
    ];
    if (presentedFlow) {
      items.push({ type: "divider" });
      items.push({
        label: "Exit Scenario Presentation",
        icon: <Icon icon={X} size="sm" />,
        onClick: () => actions.exitScenarioPresentation(),
      });
    }
    return items;
  }, [model.runtimeFlows, presentedFlow, actions]);

  const layoutMenuItems: DropdownMenuOption[] = useMemo(() => {
    const groupItems: DropdownMenuItemData[] = [
      {
        label: "Vertical Architecture Tiers",
        description: "Clients → Edge → Services → Data (L → R)",
        icon: <Icon icon={Layers} size="sm" />,
        onClick: () => onRunAutoLayout("tiered"),
      },
      {
        label: "Horizontal Architecture Tiers",
        description: "Classic cloud poster rows (Top → Bottom)",
        icon: <Icon icon={Rows3} size="sm" />,
        onClick: () => onRunAutoLayout("tiered_tb"),
      },
    ];
    if (model.trustBoundaries.length > 0) {
      groupItems.push({
        label: "Group by Trust Zone",
        description: "Cluster by security boundary tier",
        icon: <Icon icon={Shield} size="sm" />,
        onClick: () => onRunAutoLayout("trust_zone"),
      });
    }
    if (model.boundedContexts.length > 0) {
      groupItems.push({
        label: "Group by Bounded Context",
        description: "Cluster services & stores by domain",
        icon: <Icon icon={Boxes} size="sm" />,
        onClick: () => onRunAutoLayout("bounded_context"),
      });
    }
    groupItems.push(
      {
        label: "Hub & Spoke (Radial)",
        description: "Center highest-degree hub with caller/dep rings",
        icon: <Icon icon={Orbit} size="sm" />,
        onClick: () => onRunAutoLayout("radial"),
      },
      {
        label: "Compact Grid",
        description: "Balanced low-scroll matrix ordered by links",
        icon: <Icon icon={LayoutGrid} size="sm" />,
        onClick: () => onRunAutoLayout("grid"),
      },
    );

    return [
      {
        type: "section",
        title: "Flow Layouts",
        items: [
          {
            label: "Left → Right Flow",
            description: "Dagre directional flow",
            icon: <Icon icon={ArrowLeftRight} size="sm" />,
            onClick: () => onRunAutoLayout("LR"),
          },
          {
            label: "Top → Bottom Flow",
            description: "Dagre vertical hierarchy",
            icon: <Icon icon={ArrowDownUp} size="sm" />,
            onClick: () => onRunAutoLayout("TB"),
          },
        ],
      },
      {
        type: "section",
        title: "Architecture & Grouping",
        items: groupItems,
      },
      {
        type: "section",
        title: "Smart Engines (ELK)",
        items: [
          {
            label: "ELK Layered (Orthogonal)",
            description: "Best crossing minimization for dense graphs",
            icon: <Icon icon={Sparkles} size="sm" />,
            onClick: () => onRunAutoLayout("elk_layered"),
          },
          {
            label: "ELK Force / Stress",
            description: "Organic clustering for mesh topologies",
            icon: <Icon icon={Waypoints} size="sm" />,
            onClick: () => onRunAutoLayout("elk_stress"),
          },
        ],
      },
    ];
  }, [onRunAutoLayout, model.trustBoundaries.length, model.boundedContexts.length]);

  const handleDensityChange = (val: string) => {
    if (activeView && (val === "auto" || val === "full" || val === "compact" || val === "minimal")) {
      void onSaveViewLayout(activeView.id, { density: val });
    }
  };

  const displayPopoverContent = (
    <VStack gap={3}>
      {(!isMermaid || effectiveMermaidSyntax !== "sequence") && (
        <VStack gap={1}>
          <HStack justify="between" align="center" gap={2}>
            <Text type="label" color="secondary">
              Card detail
            </Text>
            <Text type="supporting" size="xsm" color="secondary">
              {DENSITY_HINT[density]}
            </Text>
          </HStack>
          <SegmentedControl
            label="Detail Density"
            size="sm"
            layout="fill"
            value={density}
            isDisabled={!activeView}
            onChange={handleDensityChange}
          >
            <SegmentedControlItem value="auto" label="Auto" />
            <SegmentedControlItem value="full" label="Full" />
            <SegmentedControlItem value="compact" label="Compact" />
            <SegmentedControlItem value="minimal" label="Minimal" />
          </SegmentedControl>
        </VStack>
      )}

      {isMermaid ? (
        <>
          {effectiveMermaidSyntax !== "sequence" && mermaidGroupOptions.length > 1 && (
            <VStack gap={1}>
              <Text type="label" color="secondary">
                Mermaid grouping
              </Text>
              <Selector
                label="Mermaid grouping"
                isLabelHidden
                size="sm"
                width="100%"
                options={mermaidGroupOptions}
                value={effectiveMermaidGroupBy}
                onChange={(val) => {
                  if (
                    val === "none" ||
                    val === "trust_boundary" ||
                    val === "bounded_context" ||
                    val === "deployment"
                  ) {
                    actions.setMermaidGroupByOverride(val);
                  }
                }}
              />
            </VStack>
          )}
          {effectiveMermaidSyntax === "flowchart" && (
            <VStack gap={1}>
              <Text type="label" color="secondary">
                Connector labels
              </Text>
              <Selector
                label="Connector Labels"
                isLabelHidden
                size="sm"
                width="100%"
                options={[
                  { value: "compact", label: "Compact", description: "Short summary labels" },
                  { value: "protocol", label: "Protocol", description: "Transport & protocol only" },
                  { value: "full", label: "Full", description: "Full relationship details" },
                  { value: "none", label: "None", description: "Hide connector labels" },
                ]}
                value={mermaidLabelMode}
                onChange={(val) => {
                  if (val === "compact" || val === "protocol" || val === "full" || val === "none") {
                    actions.setMermaidLabelMode(val);
                  }
                }}
              />
            </VStack>
          )}
        </>
      ) : (
        <>
          <VStack gap={1}>
            <Text type="label" color="secondary">
              Perspective overlay
            </Text>
            <Selector
              label="Perspective Overlay"
              isLabelHidden
              size="sm"
              width="100%"
              isDisabled={!activeView}
              options={[
                { value: "none", label: "None", description: "Standard architecture view" },
                { value: "security", label: "Security Zones", description: "Highlight trust boundaries" },
                { value: "ownership", label: "Ownership", description: "Color by owning team" },
                { value: "criticality", label: "Criticality", description: "Highlight tier criticality" },
              ]}
              value={perspective}
              onChange={(val) => {
                if (activeView && typeof val === "string") {
                  void onSaveViewLayout(activeView.id, { activePerspective: val });
                }
              }}
            />
          </VStack>

          <VStack gap={1}>
            <Text type="label" color="secondary">
              Connector labels
            </Text>
            <Selector
              label="Connector Labels"
              isLabelHidden
              size="sm"
              width="100%"
              options={[
                { value: "compact", label: "Compact", description: "Short summary labels" },
                { value: "protocol", label: "Protocol", description: "Transport & protocol only" },
                { value: "full", label: "Full", description: "Full relationship details" },
                { value: "hover", label: "On Hover", description: "Reveal on hover only" },
                { value: "none", label: "None", description: "Hide connector labels" },
              ]}
              value={labelMode}
              onChange={(val) => {
                if (
                  val === "compact" ||
                  val === "protocol" ||
                  val === "full" ||
                  val === "hover" ||
                  val === "none"
                ) {
                  actions.setLabelMode(val as SdConnectorLabelMode);
                }
              }}
            />
          </VStack>
        </>
      )}

      <VStack gap={1.5}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="label" color="secondary">
            Focus neighborhood
          </Text>
          {!selectedElementId && (
            <Text type="supporting" size="xsm" color="secondary">
              Select an element
            </Text>
          )}
        </HStack>
        <SegmentedControl
          label="Focus neighborhood mode"
          size="sm"
          layout="fill"
          value={String(focusHops)}
          onChange={(v) => actions.setFocusHops(Number(v) as 0 | 1 | 2)}
        >
          <SegmentedControlItem value="0" label="All" />
          <SegmentedControlItem value="1" label="1-Hop" isDisabled={!selectedElementId} />
          <SegmentedControlItem value="2" label="2-Hop" isDisabled={!selectedElementId} />
        </SegmentedControl>
        {selectedElementId && (
          <VStack gap={1.5}>
            <Switch
              label="Isolate neighborhood"
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={isIsolated}
              onChange={() => actions.toggleIsolated()}
            />
            <SegmentedControl
              label="Connection Direction"
              size="sm"
              layout="fill"
              value={directionFilter}
              onChange={(val) => {
                if (val === "all" || val === "inbound" || val === "outbound") {
                  actions.setDirectionFilter(val);
                }
              }}
            >
              <SegmentedControlItem value="all" label="All links" />
              <SegmentedControlItem value="inbound" label="Inbound" />
              <SegmentedControlItem value="outbound" label="Outbound" />
            </SegmentedControl>
          </VStack>
        )}
      </VStack>

      {!isMermaid && (
        <>
          <Divider />
          <VStack gap={2}>
            <Switch
              label="Animate connectors"
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={isFlowAnimated}
              onChange={() => actions.toggleFlowAnimated()}
            />
            <Switch
              label={isReadonly && allowLocalExploration ? "Show grid" : "Grid & snap"}
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={Boolean(activeView?.isGridVisible)}
              isDisabled={!canExploreLayout || !activeView}
              onChange={() => {
                if (activeView && canExploreLayout) {
                  void onSaveViewLayout(
                    activeView.id,
                    isReadonly
                      ? { isGridVisible: !activeView.isGridVisible }
                      : {
                          isGridVisible: !activeView.isGridVisible,
                          isSnapToGrid: !activeView.isSnapToGrid,
                        },
                  );
                }
              }}
            />
            <Switch
              label="Show minimap"
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={showMinimap}
              onChange={() => actions.toggleMinimap()}
            />
          </VStack>
        </>
      )}
    </VStack>
  );

  return (
    <Section
      ref={containerRef}
      variant="section"
      paddingBlock={0}
      paddingInline={2}
      dividers={["bottom"]}
    >
      <Toolbar
        label="System Design canvas controls"
        size="sm"
        gap={isExtraNarrow ? 1 : 1.5}
        variant="transparent"
        startContent={
          <HStack gap={isExtraNarrow ? 1 : 1.5} align="center" style={{ minWidth: 0 }}>
            <SegmentedControl
              label="Canvas view mode"
              size="sm"
              value={renderer}
              onChange={(val) => {
                if (val === "interactive" || val === "mermaid") {
                  actions.setRenderer(val);
                }
              }}
            >
              <SegmentedControlItem
                value="interactive"
                label="Canvas"
                isLabelHidden={isNarrow}
                icon={<Icon icon={Workflow} size="xsm" />}
              />
              <SegmentedControlItem
                value="mermaid"
                label="Mermaid"
                isLabelHidden={isNarrow}
                icon={<Icon icon={GitGraph} size="xsm" />}
              />
            </SegmentedControl>

            {isFullscreen && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                {model.views.length > 1 && onSelectView && activeView ? (
                  <Selector
                    label="Active View"
                    isLabelHidden
                    size="sm"
                    variant="ghost"
                    containerStyle={{ maxWidth: 220, minWidth: 0 }}
                    controlStyle={{ maxWidth: "100%" }}
                    options={model.views.map((v) => ({ value: v.id, label: v.name }))}
                    value={activeView.id}
                    onChange={(val) => {
                      if (typeof val === "string") onSelectView(val);
                    }}
                  />
                ) : (
                  <Token label={activeView?.name ?? model.name} size="sm" color="blue" />
                )}
              </>
            )}

            {isMermaid ? (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Selector
                  label="Mermaid diagram style"
                  isLabelHidden
                  size="sm"
                  variant="ghost"
                  options={mermaidSyntaxOptions}
                  value={effectiveMermaidSyntax}
                  onChange={(val) => {
                    if (val === "flowchart" || val === "c4" || val === "sequence") {
                      actions.setMermaidSyntaxOverride(val);
                    }
                  }}
                />
                {effectiveMermaidSyntax === "flowchart" && (
                  <SegmentedControl
                    label="Mermaid layout direction"
                    size="sm"
                    value={mermaidDirection}
                    onChange={(val) => {
                      if (val === "LR" || val === "TB") {
                        actions.setMermaidDirection(val);
                      }
                    }}
                  >
                    <SegmentedControlItem value="LR" label="LR" />
                    <SegmentedControlItem value="TB" label="TB" />
                  </SegmentedControl>
                )}
              </>
            ) : (
              canExploreLayout && (
                <>
                  {!isExtraNarrow && <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />}
                  <HStack gap={0.5} align="center">
                    {!isReadonly && (
                      <IconButton
                        label="Add annotation note"
                        tooltip="Add sticky note to view"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={StickyNote} size="sm" />}
                        onClick={onAddNote}
                      />
                    )}
                    <DropdownMenu
                      items={layoutMenuItems}
                      alignment="start"
                      menuWidth={responsiveMenuWidth}
                      menuMaxHeight={480}
                      hasChevron={!isCompact}
                      button={{
                        label: "Arrange",
                        size: "sm",
                        variant: "ghost",
                        isIconOnly: isCompact,
                        tooltip: isCompact ? "Auto-arrange elements" : undefined,
                        icon: <Icon icon={LayoutGrid} size="sm" />,
                      }}
                    />
                    {!isReadonly && selectedElementId && (
                      <IconButton
                        label="Hide from View"
                        tooltip="Hide selected element from this view"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Trash2} size="sm" />}
                        onClick={onRemoveSelectedFromView}
                      />
                    )}
                  </HStack>
                </>
              )
            )}

            {model.runtimeFlows.length > 0 && (
              <>
                {!isExtraNarrow && <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />}
                <HStack gap={0.5} align="center" aria-label="Scenario presentation controls">
                  <DropdownMenu
                    items={scenarioMenuItems}
                    alignment="start"
                    menuWidth={responsiveMenuWidth}
                    menuMaxHeight={420}
                    hasChevron={!isCompact || Boolean(presentedFlow)}
                    button={{
                      label: presentedFlow ? presentedFlow.name : "Present",
                      size: "sm",
                      variant: presentedFlow ? "primary" : "ghost",
                      isIconOnly: isCompact && !presentedFlow,
                      tooltip: isCompact && !presentedFlow ? "Present scenario on canvas" : undefined,
                      icon: <Icon icon={Play} size="xsm" />,
                    }}
                  />
                  {presentedFlow && presentedFlow.steps.length > 0 && !isMermaid && (
                    <IconButton
                      label={isScenarioPlaying ? "Pause scenario" : "Play scenario"}
                      tooltip={isScenarioPlaying ? "Pause scenario (Space)" : "Play scenario (Space)"}
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={isScenarioPlaying ? Pause : Play} size="xsm" />}
                      onClick={() => actions.toggleScenarioPlayback()}
                    />
                  )}
                  {presentedFlow && (
                    <IconButton
                      label="Exit scenario presentation"
                      tooltip="Exit presentation (Esc)"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={X} size="xsm" />}
                      onClick={() => actions.exitScenarioPresentation()}
                    />
                  )}
                </HStack>
              </>
            )}
          </HStack>
        }
        endContent={
          <HStack gap={isExtraNarrow ? 0.5 : 1.5} align="center" style={{ flexShrink: 0 }}>
            {!isExtraNarrow && !isMermaid && perspectiveLabel && (
              <Token
                label={perspectiveLabel}
                size="sm"
                color="purple"
                icon={<Icon icon={Layers} size="xsm" />}
                onRemove={
                  canExploreLayout && activeView
                    ? () => void onSaveViewLayout(activeView.id, { activePerspective: "none" })
                    : undefined
                }
              />
            )}

            {!isExtraNarrow && focusHops > 0 && (
              <Token
                label={`${focusHops}-Hop`}
                size="sm"
                color="blue"
                icon={<Icon icon={Focus} size="xsm" />}
                onRemove={() => actions.setFocusHops(0)}
              />
            )}

            {!isExtraNarrow && isIsolated && (
              <Token
                label="Isolated"
                size="sm"
                color="teal"
                icon={<Icon icon={Filter} size="xsm" />}
                onRemove={() => actions.toggleIsolated()}
              />
            )}

            <Popover
              label="Canvas display options"
              placement="below"
              alignment="end"
              width={responsivePopoverWidth}
              padding={3}
              isOpen={isDisplayOpen}
              onOpenChange={setIsDisplayOpen}
              content={displayPopoverContent}
            >
              <Button
                label="Display"
                size="sm"
                variant={hasActiveDisplayState ? "secondary" : "ghost"}
                isIconOnly={isCompact}
                tooltip={
                  isCompact
                    ? "Display options (density, perspective, labels, grid, minimap)"
                    : "Display options"
                }
                icon={
                  <Icon
                    icon={SlidersHorizontal}
                    size="sm"
                    color={hasActiveDisplayState ? "accent" : "secondary"}
                  />
                }
                endContent={isCompact ? undefined : <Icon icon={ChevronDown} size="sm" />}
              />
            </Popover>

            {!isExtraNarrow && <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />}

            <HStack gap={0.5} align="center">
              {isMermaid ? (
                <>
                  <ToggleButton
                    label={isMermaidSourceVisible ? "Show Mermaid diagram" : "View Mermaid source"}
                    tooltip={isMermaidSourceVisible ? "Show diagram" : "View Mermaid source"}
                    size="sm"
                    isIconOnly
                    isPressed={isMermaidSourceVisible}
                    isDisabled={mermaidElementCount === 0}
                    icon={<Icon icon={Code2} size="sm" />}
                    onPressedChange={() => actions.toggleMermaidSourceVisible()}
                  />
                  <IconButton
                    label={isMermaidCopied ? "Copied Mermaid source" : "Copy Mermaid source"}
                    tooltip={isMermaidCopied ? "Copied" : "Copy Mermaid source"}
                    size="sm"
                    variant="ghost"
                    isDisabled={mermaidElementCount === 0}
                    icon={<Icon icon={isMermaidCopied ? Check : Copy} size="sm" />}
                    onClick={onCopyMermaidSource}
                  />
                  <IconButton
                    label="Download Mermaid SVG"
                    tooltip="Download Mermaid SVG"
                    size="sm"
                    variant="ghost"
                    isDisabled={!mermaidSvg}
                    icon={<Icon icon={Download} size="sm" />}
                    onClick={onDownloadMermaidSvg}
                  />
                  <IconButton
                    label="Export high-res PNG"
                    tooltip={isExportingPng ? "Exporting PNG…" : "Export high-res PNG"}
                    size="sm"
                    variant="ghost"
                    isDisabled={!mermaidSvg || isExportingPng}
                    icon={<Icon icon={ImageDown} size="sm" />}
                    onClick={onExportPng}
                  />
                  <IconButton
                    label="Fit view"
                    tooltip="Fit Mermaid diagram to viewport"
                    size="sm"
                    variant="ghost"
                    isDisabled={isMermaidSourceVisible || mermaidElementCount === 0}
                    icon={<Icon icon={Maximize2} size="sm" />}
                    onClick={() => actions.requestMermaidFit()}
                  />
                </>
              ) : (
                <>
                  <IconButton
                    label="Fit view"
                    tooltip="Fit all elements in view"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Maximize2} size="sm" />}
                    onClick={onFitView}
                  />
                  <IconButton
                    label="Export high-res PNG"
                    tooltip={isExportingPng ? "Exporting PNG…" : "Export high-res PNG"}
                    size="sm"
                    variant="ghost"
                    isDisabled={isExportingPng || !hasInteractiveNodes}
                    icon={<Icon icon={ImageDown} size="sm" />}
                    onClick={onExportPng}
                  />
                </>
              )}
              {isFullscreen ? (
                <Button
                  label="Exit Fullscreen"
                  tooltip="Exit fullscreen (Esc)"
                  size="sm"
                  variant="secondary"
                  icon={<Icon icon={Minimize} size="sm" />}
                  onClick={() => actions.toggleFullscreen()}
                />
              ) : (
                <IconButton
                  label="Fullscreen canvas"
                  tooltip="Fullscreen canvas (F)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Maximize} size="sm" />}
                  onClick={() => actions.toggleFullscreen()}
                />
              )}
            </HStack>
          </HStack>
        }
      />
    </Section>
  );
});

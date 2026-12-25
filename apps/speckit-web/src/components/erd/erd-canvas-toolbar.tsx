import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { DropdownMenu, type DropdownMenuItemData, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton, ToggleButtonGroup } from "@astryxdesign/core/ToggleButton";
import { Token } from "@astryxdesign/core/Token";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import type { DiagramDensityMode, ErdDomain, SubDiagramMode } from "@speckit-studio/client/browser";
import {
  ArrowDownUp,
  ArrowLeftRight,
  Boxes,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Focus,
  GitGraph,
  Hand,
  ImageDown,
  LayoutGrid,
  Maximize,
  Maximize2,
  Minimize,
  MousePointer2,
  Orbit,
  Plus,
  Rows3,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Waypoints,
  Workflow,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useOptionalErdCanvasActions, useOptionalErdCanvasStore } from "./canvas-store/erd-canvas-provider";
import type { ErdCanvasRenderer, ErdCanvasToolMode, ErdFocusModeHops } from "./canvas-store/erd-canvas-store";
import { ErdCanvasDomainCombiner } from "./erd-canvas-domain-combiner";
import type { EdgeRoutingStyle } from "./erd-visual-tokens";
import type { CanvasDomainSelection } from "./erd-diagram-utils";
import type { ErdLayoutMode } from "./erd-layout";
import type { MermaidDirection } from "./erd-mermaid";

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const COMPACT_TOOLBAR_BREAKPOINT_PX = 960;
const COMPACT_WITH_FOCUS_BREAKPOINT_PX = 1040;
const NARROW_TOOLBAR_BREAKPOINT_PX = 710;
const NARROW_WITH_FOCUS_BREAKPOINT_PX = 790;

const DENSITY_HINT: Record<DiagramDensityMode, string> = {
  auto: "Zoom-adaptive",
  full: "All columns & types",
  keys: "Primary & foreign keys",
  header: "Table names only",
};

export interface ErdCanvasToolbarProps {
  renderer?: ErdCanvasRenderer;
  mermaidDirection?: MermaidDirection;
  isMermaidSourceVisible?: boolean;
  isMermaidCopied?: boolean;
  canDownloadMermaidSvg?: boolean;
  canExportPng?: boolean;
  isExportingPng?: boolean;
  layoutMode?: ErdLayoutMode;
  isArranging?: boolean;
  toolMode?: ErdCanvasToolMode;
  showMinimap?: boolean;
  isFullscreen?: boolean;
  isReadonly: boolean;
  isSnapToGrid: boolean;
  routingStyle?: EdgeRoutingStyle;
  density: DiagramDensityMode;
  focusHops: ErdFocusModeHops;
  hasSelectedTable: boolean;
  canvasTableCount: number;
  totalTableCount: number;
  domains?: readonly ErdDomain[];
  tableCountByDomain?: ReadonlyMap<string, number>;
  unassignedTableCount?: number;
  placedDomainKeys?: readonly string[];
  diagramMode?: SubDiagramMode;
  liveDomainSelection?: CanvasDomainSelection;
  isDisplayMenuDefaultOpen?: boolean;
  onChangeLiveDomainSelection?: (selection: CanvasDomainSelection) => void;
  onCombineAllDomains?: () => void;
  onSaveCombinedDomainsAsDiagram?: (payload: {
    mode: SubDiagramMode;
    domainIds: string[];
  }) => void;
  onChangeRenderer?: (renderer: ErdCanvasRenderer) => void;
  onChangeMermaidDirection?: (direction: MermaidDirection) => void;
  onToggleMermaidSource?: () => void;
  onCopyMermaidSource?: () => void;
  onDownloadMermaidSvg?: () => void;
  onExportPng?: () => void;
  onAddTable: () => void;
  onAddNote: () => void;
  onAutoLayout: (mode?: ErdLayoutMode) => void;
  onToggleSnapToGrid: () => void;
  onChangeRoutingStyle?: (style: EdgeRoutingStyle) => void;
  onChangeDensity: (density: DiagramDensityMode) => void;
  onChangeFocusHops: (hops: ErdFocusModeHops) => void;
  onFitView: () => void;
}

/**
 * Memoized ERD canvas toolbar subscribing solely to toolbar display/mode slices
 * inside `<ErdCanvasStoreProvider>`, so hovering tables/edges or panning/zooming
 * triggers 0 toolbar re-renders. Also supports standalone prop-driven rendering in tests.
 */
export const ErdCanvasToolbar = memo(function ErdCanvasToolbar(props: ErdCanvasToolbarProps) {
  const containerRef = useRef<HTMLElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState<number | null>(null);
  const [isDisplayOpen, setIsDisplayOpen] = useState(props.isDisplayMenuDefaultOpen ?? false);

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

  const compactThreshold =
    props.focusHops > 0 ? COMPACT_WITH_FOCUS_BREAKPOINT_PX : COMPACT_TOOLBAR_BREAKPOINT_PX;
  const narrowThreshold =
    props.focusHops > 0 ? NARROW_WITH_FOCUS_BREAKPOINT_PX : NARROW_TOOLBAR_BREAKPOINT_PX;
  const isCompact = toolbarWidth !== null && toolbarWidth < compactThreshold;
  const isNarrow = toolbarWidth !== null && toolbarWidth < narrowThreshold;

  const storeActions = useOptionalErdCanvasActions();
  const renderer = useOptionalErdCanvasStore((s) => s.renderer, props.renderer ?? "interactive");
  const mermaidDirection = useOptionalErdCanvasStore((s) => s.mermaidDirection, props.mermaidDirection ?? "LR");
  const isMermaidSourceVisible = useOptionalErdCanvasStore(
    (s) => s.isMermaidSourceVisible,
    props.isMermaidSourceVisible ?? false,
  );
  const isMermaidCopied = useOptionalErdCanvasStore((s) => s.isMermaidCopied, props.isMermaidCopied ?? false);
  const canDownloadMermaidSvg = useOptionalErdCanvasStore(
    (s) => Boolean(s.mermaidSvg),
    props.canDownloadMermaidSvg ?? false,
  );
  const isExportingPng = useOptionalErdCanvasStore((s) => s.isExportingPng, props.isExportingPng ?? false);
  const activeLayoutMode = useOptionalErdCanvasStore((s) => s.layoutMode, props.layoutMode);
  const isArranging = useOptionalErdCanvasStore((s) => s.isArranging, props.isArranging ?? false);
  const routingStyle = useOptionalErdCanvasStore((s) => s.routingStyle, props.routingStyle ?? "step");
  const toolMode = useOptionalErdCanvasStore((s) => s.toolMode, props.toolMode ?? "pan");
  const showMinimap = useOptionalErdCanvasStore((s) => s.showMinimap, props.showMinimap ?? false);
  const isFullscreen = useOptionalErdCanvasStore((s) => s.isFullscreen, props.isFullscreen ?? false);
  const liveDomainSelection = useOptionalErdCanvasStore(
    (s) => s.liveDomainSelection,
    props.liveDomainSelection ?? null,
  );

  const isMermaid = renderer === "mermaid";
  const hasDomains = (props.domains?.length ?? 0) > 0;
  const showDomainCombiner = hasDomains && Boolean(storeActions || props.onChangeLiveDomainSelection);
  const canExportInteractivePng = props.canExportPng ?? props.canvasTableCount > 0;
  const isFilteredTableCount =
    props.totalTableCount > 0 && props.canvasTableCount < props.totalTableCount;
  const hasActiveDisplayState =
    props.focusHops > 0 || (!isMermaid && showMinimap);

  const layoutMenuItems: DropdownMenuOption[] = useMemo(() => {
    const activeMark = (mode: ErdLayoutMode) =>
      activeLayoutMode === mode ? <Icon icon={Check} size="sm" color="accent" /> : undefined;

    const structureItems: DropdownMenuItemData[] = [];
    if (hasDomains) {
      structureItems.push(
        {
          id: "domain_lr",
          label: "Group by Domain (L → R)",
          description: "Cluster tables by domain left-to-right",
          icon: <Icon icon={Boxes} size="sm" />,
          endContent: activeMark("domain_lr"),
          onClick: () => props.onAutoLayout("domain_lr"),
        },
        {
          id: "domain_tb",
          label: "Group by Domain (T → B)",
          description: "Cluster tables by domain top-to-bottom",
          icon: <Icon icon={Rows3} size="sm" />,
          endContent: activeMark("domain_tb"),
          onClick: () => props.onAutoLayout("domain_tb"),
        },
      );
    }
    structureItems.push(
      {
        id: "radial",
        label: "Hub & Spoke (Radial)",
        description: "Center core entity with relationship rings",
        icon: <Icon icon={Orbit} size="sm" />,
        endContent: activeMark("radial"),
        onClick: () => props.onAutoLayout("radial"),
      },
      {
        id: "grid",
        label: "Compact Grid",
        description: "Balanced low-scroll matrix ordered by domain",
        icon: <Icon icon={LayoutGrid} size="sm" />,
        endContent: activeMark("grid"),
        onClick: () => props.onAutoLayout("grid"),
      },
    );

    return [
      {
        type: "section",
        title: "Flow Layouts",
        items: [
          {
            id: "LR",
            label: "Left → Right Flow",
            description: "Dagre directional FK flow",
            icon: <Icon icon={ArrowLeftRight} size="sm" />,
            endContent: activeMark("LR"),
            onClick: () => props.onAutoLayout("LR"),
          },
          {
            id: "TB",
            label: "Top → Bottom Flow",
            description: "Dagre vertical hierarchy",
            icon: <Icon icon={ArrowDownUp} size="sm" />,
            endContent: activeMark("TB"),
            onClick: () => props.onAutoLayout("TB"),
          },
        ],
      },
      {
        type: "section",
        title: "Domain & Structure",
        items: structureItems,
      },
      {
        type: "section",
        title: "Smart Engines (ELK)",
        items: [
          {
            id: "elk_layered",
            label: "ELK Layered (Orthogonal)",
            description: "Best crossing minimization for dense schemas",
            icon: <Icon icon={Sparkles} size="sm" />,
            endContent: activeMark("elk_layered"),
            onClick: () => props.onAutoLayout("elk_layered"),
          },
          {
            id: "elk_stress",
            label: "ELK Force / Stress",
            description: "Organic clustering for mesh relationships",
            icon: <Icon icon={Waypoints} size="sm" />,
            endContent: activeMark("elk_stress"),
            onClick: () => props.onAutoLayout("elk_stress"),
          },
        ],
      },
    ];
  }, [activeLayoutMode, hasDomains, props.onAutoLayout]);

  const handleRendererChange = (next: ErdCanvasRenderer) => {
    if (storeActions) storeActions.setRenderer(next);
    props.onChangeRenderer?.(next);
  };

  const handleMermaidDirectionChange = (next: MermaidDirection) => {
    if (storeActions) storeActions.setMermaidDirection(next);
    props.onChangeMermaidDirection?.(next);
  };

  const handleToggleMermaidSource = () => {
    if (storeActions) storeActions.toggleMermaidSourceVisible();
    props.onToggleMermaidSource?.();
  };

  const handleRoutingStyleChange = (next: EdgeRoutingStyle) => {
    if (storeActions) storeActions.setRoutingStyle(next);
    props.onChangeRoutingStyle?.(next);
  };

  const handleLiveDomainSelectionChange = (selection: CanvasDomainSelection) => {
    if (storeActions) storeActions.setLiveDomainSelection(selection);
    props.onChangeLiveDomainSelection?.(selection);
  };

  const handleToolModeChange = (next: string | null) => {
    if (next === "pan" || next === "select") {
      storeActions?.setToolMode(next);
    }
  };

  const displayPopoverContent = (
    <VStack gap={3}>
      <VStack gap={1}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="label" color="secondary">
            Table detail
          </Text>
          <Text type="supporting" size="xsm" color="secondary">
            {DENSITY_HINT[props.density]}
          </Text>
        </HStack>
        <SegmentedControl
          label="Table detail density"
          size="sm"
          layout="fill"
          value={props.density}
          isDisabled={props.isReadonly && !isMermaid}
          onChange={(v) => props.onChangeDensity(v as DiagramDensityMode)}
        >
          <SegmentedControlItem value="auto" label="Auto" />
          <SegmentedControlItem value="full" label="Full" />
          <SegmentedControlItem value="keys" label="Keys" />
          <SegmentedControlItem value="header" label="Header" />
        </SegmentedControl>
      </VStack>

      {!isMermaid && (
        <VStack gap={1}>
          <Text type="label" color="secondary">
            Connector lines
          </Text>
          <SegmentedControl
            label="Connector line style"
            size="sm"
            layout="fill"
            value={routingStyle}
            onChange={(v) => handleRoutingStyleChange(v as EdgeRoutingStyle)}
          >
            <SegmentedControlItem value="step" label="Step" />
            <SegmentedControlItem value="bezier" label="Curved" />
          </SegmentedControl>
        </VStack>
      )}

      <VStack gap={1}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="label" color="secondary">
            Focus neighborhood
          </Text>
          {!props.hasSelectedTable && (
            <Text type="supporting" size="xsm" color="secondary">
              Select a table
            </Text>
          )}
        </HStack>
        <SegmentedControl
          label="Focus neighborhood mode"
          size="sm"
          layout="fill"
          value={String(props.focusHops)}
          onChange={(v) => props.onChangeFocusHops(Number(v) as ErdFocusModeHops)}
        >
          <SegmentedControlItem value="0" label="All" />
          <SegmentedControlItem value="1" label="1-Hop" isDisabled={!props.hasSelectedTable} />
          <SegmentedControlItem value="2" label="2-Hop" isDisabled={!props.hasSelectedTable} />
        </SegmentedControl>
      </VStack>

      {!isMermaid && (
        <>
          <Divider />
          <VStack gap={2}>
            <Switch
              label="Snap to grid"
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={props.isSnapToGrid}
              isDisabled={props.isReadonly}
              onChange={() => props.onToggleSnapToGrid()}
            />
            <Switch
              label="Show minimap"
              size="sm"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={showMinimap}
              onChange={() => storeActions?.toggleMinimap()}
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
        label="ERD canvas controls"
        size="sm"
        gap={1.5}
        variant="transparent"
        startContent={
          <HStack gap={1.5} align="center">
            <SegmentedControl
              label="Canvas view mode"
              size="sm"
              value={renderer}
              onChange={(v) => handleRendererChange(v as ErdCanvasRenderer)}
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

            {!props.isReadonly && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <HStack gap={0.5} align="center">
                  <Button
                    label="Add Table"
                    size="sm"
                    variant="primary"
                    isIconOnly={isNarrow}
                    tooltip={isNarrow ? "Add table" : undefined}
                    icon={<Icon icon={Plus} size="sm" />}
                    onClick={props.onAddTable}
                  />
                  {!isMermaid && (
                    <IconButton
                      label="Add sticky note"
                      tooltip="Add sticky note"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={StickyNote} size="sm" />}
                      onClick={props.onAddNote}
                    />
                  )}
                </HStack>
              </>
            )}

            {!isMermaid && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <ToggleButtonGroup
                  label="Canvas interaction tool"
                  type="single"
                  size="sm"
                  value={toolMode}
                  onChange={handleToolModeChange}
                >
                  <ToggleButton
                    value="pan"
                    label="Pan tool (H)"
                    tooltip="Pan canvas (H)"
                    size="sm"
                    isIconOnly
                    icon={<Icon icon={Hand} size="sm" />}
                  />
                  <ToggleButton
                    value="select"
                    label="Select tool (V)"
                    tooltip="Box select tables (V, hold Space to pan)"
                    size="sm"
                    isIconOnly
                    icon={<Icon icon={MousePointer2} size="sm" />}
                  />
                </ToggleButtonGroup>
              </>
            )}

            {(showDomainCombiner || !isMermaid) && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <HStack gap={0.5} align="center">
                  {showDomainCombiner && props.domains && (
                    <ErdCanvasDomainCombiner
                      domains={props.domains}
                      tableCountByDomain={props.tableCountByDomain ?? new Map()}
                      unassignedTableCount={props.unassignedTableCount ?? 0}
                      placedDomainKeys={props.placedDomainKeys ?? []}
                      diagramMode={props.diagramMode ?? "custom"}
                      liveSelection={liveDomainSelection}
                      isReadonly={props.isReadonly}
                      isCompact={isCompact}
                      onChangeLiveSelection={handleLiveDomainSelectionChange}
                      onCombineAllDomains={props.onCombineAllDomains}
                      onSaveAsDiagram={props.onSaveCombinedDomainsAsDiagram}
                    />
                  )}
                  {!isMermaid && (
                    <DropdownMenu
                      items={layoutMenuItems}
                      alignment="start"
                      menuWidth={288}
                      menuMaxHeight={480}
                      hasChevron={!isCompact}
                      button={{
                        label: isArranging ? "Arranging…" : "Arrange",
                        size: "sm",
                        variant: "ghost",
                        isIconOnly: isCompact,
                        tooltip: isCompact ? (isArranging ? "Arranging…" : "Auto-arrange tables") : undefined,
                        isDisabled: props.canvasTableCount === 0 || isArranging,
                        icon: <Icon icon={LayoutGrid} size="sm" />,
                      }}
                    />
                  )}
                </HStack>
              </>
            )}
          </HStack>
        }
        endContent={
          <HStack gap={1.5} align="center">
            {isMermaid && (
              <SegmentedControl
                label="Mermaid layout direction"
                size="sm"
                value={mermaidDirection}
                onChange={(v) => handleMermaidDirectionChange(v as MermaidDirection)}
              >
                <SegmentedControlItem value="LR" label="LR" />
                <SegmentedControlItem value="TB" label="TB" />
              </SegmentedControl>
            )}

            {props.focusHops > 0 && (
              <Token
                label={`${props.focusHops}-Hop`}
                size="sm"
                color="blue"
                icon={<Icon icon={Focus} size="xsm" />}
                onRemove={() => props.onChangeFocusHops(0)}
              />
            )}

            <Popover
              label="Canvas display options"
              placement="below"
              alignment="end"
              width={284}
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
                tooltip={isCompact ? "Display options (density, connectors, grid, minimap)" : "Display options"}
                icon={
                  <Icon
                    icon={SlidersHorizontal}
                    size="sm"
                    color={hasActiveDisplayState ? "accent" : "secondary"}
                  />
                }
                endContent={
                  isCompact ? undefined : <Icon icon={ChevronDown} size="sm" />
                }
              />
            </Popover>

            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

            <HStack gap={0.5} align="center">
              {isMermaid ? (
                <>
                  <ToggleButton
                    label={isMermaidSourceVisible ? "Show Mermaid diagram" : "View Mermaid source"}
                    tooltip={isMermaidSourceVisible ? "Show diagram" : "View Mermaid source"}
                    size="sm"
                    isIconOnly
                    isPressed={isMermaidSourceVisible}
                    isDisabled={props.canvasTableCount === 0}
                    icon={<Icon icon={Code2} size="sm" />}
                    onPressedChange={handleToggleMermaidSource}
                  />
                  <IconButton
                    label={isMermaidCopied ? "Copied Mermaid source" : "Copy Mermaid source"}
                    tooltip={isMermaidCopied ? "Copied" : "Copy Mermaid source"}
                    size="sm"
                    variant="ghost"
                    isDisabled={props.canvasTableCount === 0}
                    icon={<Icon icon={isMermaidCopied ? Check : Copy} size="sm" />}
                    onClick={() => props.onCopyMermaidSource?.()}
                  />
                  <IconButton
                    label="Download Mermaid SVG"
                    tooltip="Download Mermaid SVG"
                    size="sm"
                    variant="ghost"
                    isDisabled={!canDownloadMermaidSvg}
                    icon={<Icon icon={Download} size="sm" />}
                    onClick={() => props.onDownloadMermaidSvg?.()}
                  />
                  <IconButton
                    label="Export high-res PNG"
                    tooltip={isExportingPng ? "Exporting PNG…" : "Export high-res PNG"}
                    size="sm"
                    variant="ghost"
                    isDisabled={!canDownloadMermaidSvg || isExportingPng}
                    icon={<Icon icon={ImageDown} size="sm" />}
                    onClick={() => props.onExportPng?.()}
                  />
                  <IconButton
                    label="Fit view"
                    tooltip="Fit Mermaid diagram to viewport"
                    size="sm"
                    variant="ghost"
                    isDisabled={isMermaidSourceVisible || props.canvasTableCount === 0}
                    icon={<Icon icon={Maximize2} size="sm" />}
                    onClick={props.onFitView}
                  />
                </>
              ) : (
                <>
                  <IconButton
                    label="Fit view"
                    tooltip="Fit diagram to viewport"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Maximize2} size="sm" />}
                    onClick={props.onFitView}
                  />
                  <IconButton
                    label="Export high-res PNG"
                    tooltip={isExportingPng ? "Exporting PNG…" : "Export high-res PNG"}
                    size="sm"
                    variant="ghost"
                    isDisabled={isExportingPng || !canExportInteractivePng}
                    icon={<Icon icon={ImageDown} size="sm" />}
                    onClick={() => props.onExportPng?.()}
                  />
                </>
              )}
              <IconButton
                label={isFullscreen ? "Exit fullscreen" : "Fullscreen canvas"}
                tooltip={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen canvas (F)"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={isFullscreen ? Minimize : Maximize} size="sm" />}
                onClick={() => storeActions?.toggleFullscreen()}
              />
            </HStack>

            {!isNarrow && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Tooltip
                  content={`Showing ${props.canvasTableCount} of ${props.totalTableCount} tables on canvas`}
                  placement="below"
                  alignment="end"
                >
                  <Text
                    type="supporting"
                    size="xsm"
                    color={isFilteredTableCount ? "primary" : "secondary"}
                    hasTabularNumbers
                    textWrap="nowrap"
                  >
                    {props.canvasTableCount} / {props.totalTableCount}
                  </Text>
                </Tooltip>
              </>
            )}
          </HStack>
        }
      />
    </Section>
  );
});

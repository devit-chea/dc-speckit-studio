import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
} from "@speckit-studio/client/browser";
import {
  ChevronRight,
  Eye,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Sun,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { buildDrilldownBreadcrumbs } from "./sd-canvas-state";

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const COMPACT_HEADER_BREAKPOINT_PX = 840;
const MOBILE_HEADER_BREAKPOINT_PX = 600;

const VIEW_TYPE_LABELS: Record<string, string> = {
  context: "System Context (L1)",
  container: "Container (L2)",
  component: "Component (L3)",
  deployment: "Deployment",
  flow: "Dynamic Flow",
};

export type SharedHeaderLayoutMode = "wide" | "compact" | "mobile";

/** Resolves responsive layout tier for the shared System Design top bar from measured container width. */
export function resolveSharedHeaderLayoutMode(width: number | null): SharedHeaderLayoutMode {
  if (width === null) return "wide";
  if (width < MOBILE_HEADER_BREAKPOINT_PX) return "mobile";
  if (width < COMPACT_HEADER_BREAKPOINT_PX) return "compact";
  return "wide";
}

export interface SdSharedCanvasTopBarProps {
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  shareLabel?: string | null;
  colorMode: "light" | "dark";
  isRefreshing?: boolean;
  isDetailsOpen: boolean;
  hasSelectedElement: boolean;
  /** Optional deterministic width override for responsive UI tests. */
  initialBarWidth?: number | null;
  onSelectView: (viewId: string) => void;
  onSelectElement: (elementId: string) => void;
  onResetDrilldown: () => void;
  onToggleDetails: () => void;
  onRefresh: () => void;
  onToggleColorMode: () => void;
}

export function SdSharedCanvasTopBar(props: SdSharedCanvasTopBarProps) {
  const {
    model,
    activeView,
    shareLabel,
    colorMode,
    isRefreshing = false,
    isDetailsOpen,
    hasSelectedElement,
  } = props;

  const containerRef = useRef<HTMLElement>(null);
  const [barWidth, setBarWidth] = useState<number | null>(props.initialBarWidth ?? null);

  useEffect(() => {
    if (props.initialBarWidth !== undefined) {
      setBarWidth(props.initialBarWidth);
      return;
    }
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
  }, [props.initialBarWidth]);

  const layoutMode = resolveSharedHeaderLayoutMode(barWidth);
  const isMobile = layoutMode === "mobile";
  const isCompact = layoutMode === "compact";

  const breadcrumbs = buildDrilldownBreadcrumbs(model, activeView);
  const viewOptions = model.views.map((v) => ({
    value: v.id,
    label: v.name,
    description: VIEW_TYPE_LABELS[v.viewType] ?? v.viewType,
  }));

  const actionControls = (
    <HStack gap={0.5} align="center" style={{ flexShrink: 0 }}>
      {shareLabel && layoutMode === "wide" && (
        <Text type="supporting" size="xsm" color="secondary" maxLines={1} style={{ maxWidth: 180 }}>
          {shareLabel}
        </Text>
      )}
      <IconButton
        label="Refresh live architecture"
        tooltip="Reload latest saved architecture (resets local layout)"
        size="sm"
        variant="ghost"
        isDisabled={isRefreshing}
        icon={<Icon icon={RefreshCw} size="sm" />}
        onClick={props.onRefresh}
      />
      {hasSelectedElement && (
        <IconButton
          label={isDetailsOpen ? "Hide element details" : "Show element details"}
          tooltip={isDetailsOpen ? "Hide element details" : "Show element details"}
          size="sm"
          variant="ghost"
          icon={<Icon icon={isDetailsOpen ? PanelRightClose : PanelRightOpen} size="sm" />}
          onClick={props.onToggleDetails}
        />
      )}
      <IconButton
        label={colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        tooltip={colorMode === "dark" ? "Light mode" : "Dark mode"}
        size="sm"
        variant="ghost"
        icon={<Icon icon={colorMode === "dark" ? Sun : Moon} size="sm" />}
        onClick={props.onToggleColorMode}
      />
    </HStack>
  );

  if (isMobile) {
    return (
      <Section ref={containerRef} variant="section" paddingBlock={1.5} paddingInline={2} dividers={["bottom"]}>
        <VStack gap={1.5} width="100%">
          <HStack justify="between" align="center" gap={1.5} width="100%" style={{ minWidth: 0 }}>
            <HStack gap={1.5} align="center" style={{ minWidth: 0, flex: 1, overflow: "hidden" }}>
              <Text type="body" weight="semibold" maxLines={1} style={{ minWidth: 0, flex: "0 1 auto" }}>
                {model.name}
              </Text>
              <div style={{ flexShrink: 0 }}>
                <Badge
                  label="Read-Only"
                  variant="neutral"
                  icon={<Icon icon={Eye} size="xsm" />}
                />
              </div>
            </HStack>
            {actionControls}
          </HStack>

          {(viewOptions.length > 0 || breadcrumbs.length > 0) && (
            <HStack align="center" gap={1.5} width="100%" style={{ minWidth: 0 }}>
              {viewOptions.length > 0 && (
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Selector
                    label="Choose architecture view"
                    isLabelHidden
                    size="sm"
                    width="100%"
                    hasSearch={viewOptions.length > 4}
                    searchPlaceholder="Search views…"
                    emptySearchText="No matching views"
                    options={viewOptions}
                    value={activeView?.id ?? viewOptions[0]!.value}
                    onChange={(val) => {
                      if (typeof val === "string") props.onSelectView(val);
                    }}
                  />
                </div>
              )}
              {breadcrumbs.length > 0 && (
                <Button
                  label="Top"
                  size="sm"
                  variant="ghost"
                  onClick={props.onResetDrilldown}
                />
              )}
            </HStack>
          )}
        </VStack>
      </Section>
    );
  }

  return (
    <Section ref={containerRef} variant="section" paddingBlock={0} paddingInline={2} dividers={["bottom"]}>
      <Toolbar
        label="Shared System Design canvas header"
        size="md"
        gap={1.5}
        variant="transparent"
        startContent={
          <HStack gap={1.5} align="center" style={{ minWidth: 0, flexWrap: "nowrap" }}>
            <Text
              type="body"
              weight="semibold"
              maxLines={1}
              style={{ maxWidth: isCompact ? 150 : 220, minWidth: 0 }}
            >
              {model.name}
            </Text>
            {!isCompact && (
              <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers textWrap="nowrap">
                {`rev ${model.revision}`}
              </Text>
            )}
            <div style={{ flexShrink: 0 }}>
              <Badge
                label={isCompact ? "Read-Only" : "Shared · Read-Only"}
                variant="neutral"
                icon={<Icon icon={Eye} size="xsm" />}
              />
            </div>

            {viewOptions.length > 0 && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Selector
                  label="Choose architecture view"
                  isLabelHidden
                  size="sm"
                  variant="ghost"
                  hasSearch={viewOptions.length > 4}
                  searchPlaceholder="Search views…"
                  emptySearchText="No matching views"
                  containerStyle={{ maxWidth: isCompact ? 180 : 240, minWidth: 0 }}
                  controlStyle={{ maxWidth: "100%" }}
                  options={viewOptions}
                  value={activeView?.id ?? viewOptions[0]!.value}
                  onChange={(val) => {
                    if (typeof val === "string") props.onSelectView(val);
                  }}
                />
              </>
            )}

            {breadcrumbs.length > 0 && !isCompact && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <HStack gap={0.5} align="center" aria-label="Hierarchy drill-down breadcrumbs">
                  <Button label="Top" size="sm" variant="ghost" onClick={props.onResetDrilldown} />
                  {breadcrumbs.map((b) => (
                    <HStack key={b.id} gap={0.5} align="center">
                      <Icon icon={ChevronRight} size="xsm" color="secondary" />
                      <Button
                        label={b.name}
                        size="sm"
                        variant="ghost"
                        onClick={() => props.onSelectElement(b.id)}
                      />
                    </HStack>
                  ))}
                </HStack>
              </>
            )}
          </HStack>
        }
        endContent={actionControls}
      />
    </Section>
  );
}

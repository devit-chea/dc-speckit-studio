import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";

const INSPECTOR_PANEL = { defaultSize: 360, minSize: 280, maxSize: 560 } as const;

function slugifyPanelId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "page";
}

interface PageFrameProps {
  /** Page title rendered as the region's h1. */
  title: string;
  /** One line under the title explaining what the page is for. */
  description?: ReactNode;
  /** Inline badges/status next to the title. */
  titleAccessory?: ReactNode;
  /** Page-level actions (at most one primary). */
  actions?: ReactNode;
  /** Optional inspector rendered in a collapsible, resizable right-hand panel. */
  inspector?: ReactNode;
  inspectorLabel?: string;
  /** Persistent key for inspector visibility & width. Defaults to slugified title. */
  inspectorAutoSaveId?: string;
  /** When this token changes to a new non-nullish value, auto-expands a collapsed inspector. */
  inspectorAutoOpenKey?: string | number | null;
  /** Banners pinned between header and content (errors, notices). */
  notices?: ReactNode;
  children: ReactNode;
}

/**
 * Shared frame for every project page: pinned header, scrolling body,
 * optional collapsible inspector panel. Pages own content only — never their own chrome.
 */
export function PageFrame({
  title,
  description,
  titleAccessory,
  actions,
  inspector,
  inspectorLabel = "Inspector",
  inspectorAutoSaveId,
  inspectorAutoOpenKey,
  notices,
  children,
}: PageFrameProps) {
  const hasInspector = Boolean(inspector);
  const storageKey = inspectorAutoSaveId ?? `${slugifyPanelId(title)}-inspector`;
  const inspectorPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: inspectorLabel,
    storageKey,
    defaultOpen: true,
    isEnabled: hasInspector,
  });

  const prevAutoOpenKeyRef = useRef<string | number | null | undefined>(inspectorAutoOpenKey);
  useEffect(() => {
    if (
      inspectorAutoOpenKey !== undefined &&
      inspectorAutoOpenKey !== null &&
      inspectorAutoOpenKey !== prevAutoOpenKeyRef.current
    ) {
      inspectorPanel.setOpen(true);
    }
    prevAutoOpenKeyRef.current = inspectorAutoOpenKey;
  }, [inspectorAutoOpenKey, inspectorPanel.setOpen]);

  const inspectorResize = useResizable({
    ...INSPECTOR_PANEL,
    autoSaveId: `${storageKey}-panel`,
    collapsible: true,
    isCollapsed: !inspectorPanel.isOpen,
    onCollapseChange: (isCollapsed) => inspectorPanel.setOpen(!isCollapsed),
  });

  const toggleActionText = inspectorPanel.isOpen ? `Hide ${inspectorLabel}` : `Show ${inspectorLabel}`;
  const toggleLabel = formatTooltipWithShortcut(toggleActionText, "toggle-right-panel");

  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader hasDivider padding={5} label={`${title} header`}>
          <HStack justify="between" align="center" gap={4} wrap="wrap">
            <VStack gap={1}>
              <HStack gap={2} align="center" wrap="wrap">
                <Heading level={1} type="display-3">
                  {title}
                </Heading>
                {titleAccessory}
              </HStack>
              {description && <Text color="secondary">{description}</Text>}
            </VStack>
            {(actions || hasInspector) && (
              <HStack gap={2} align="center" wrap="wrap">
                {actions}
                {hasInspector && (
                  <IconButton
                    label={toggleLabel}
                    tooltip={toggleLabel}
                    size="sm"
                    variant={inspectorPanel.isOpen ? "secondary" : "ghost"}
                    icon={<Icon icon={inspectorPanel.isOpen ? PanelRightClose : PanelRightOpen} size="sm" />}
                    onClick={inspectorPanel.toggle}
                  />
                )}
              </HStack>
            )}
          </HStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={5} label={`${title} content`}>
          <VStack gap={5}>
            {notices}
            {children}
          </VStack>
        </LayoutContent>
      }
      end={
        hasInspector ? (
          <>
            <ResizeHandle
              direction="horizontal"
              hasDivider={inspectorPanel.isOpen}
              isReversed
              isAlwaysVisible={false}
              resizable={inspectorResize.props}
              label={`Resize ${inspectorLabel}`}
            />
            <LayoutPanel resizable={inspectorResize} padding={5} label={inspectorLabel}>
              {inspector}
            </LayoutPanel>
          </>
        ) : undefined
      }
    />
  );
}

interface PanelSectionProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/** Titled group inside a page body or inspector: heading row + content, no border. */
export function PanelSection({ title, description, actions, children }: PanelSectionProps) {
  return (
    <VStack gap={3}>
      <HStack justify="between" align="center" gap={2}>
        <VStack gap={0.5}>
          <Heading level={2} weight="semibold">
            {title}
          </Heading>
          {description && (
            <Text type="supporting" color="secondary">
              {description}
            </Text>
          )}
        </VStack>
        {actions && (
          <HStack gap={1} align="center">
            {actions}
          </HStack>
        )}
      </HStack>
      {children}
    </VStack>
  );
}

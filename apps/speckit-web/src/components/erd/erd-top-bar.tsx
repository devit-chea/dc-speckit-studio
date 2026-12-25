import { Badge } from "@astryxdesign/core/Badge";
import { BreadcrumbItem, Breadcrumbs } from "@astryxdesign/core/Breadcrumbs";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import {
  type SearchableItem,
  type SearchSource,
  Typeahead,
  TypeaheadItem,
} from "@astryxdesign/core/Typeahead";
import type {
  BrowserErdClient,
  ErdDiagnostic,
  ErdProjectSummary,
  ErdSearchHit,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Braces,
  CheckCircle2,
  Code2,
  Columns3,
  Database,
  Download,
  KeyRound,
  Layers,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Search,
  StickyNote,
  Table2,
  Undo2,
  Upload,
  Workflow,
} from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import type { ErdViewMode } from "../../routes";

export interface ErdTopBarProps {
  client: BrowserErdClient;
  project: ErdProjectSummary;
  diagrams: SubDiagramSummary[];
  activeDiagramId: string | null;
  viewMode: ErdViewMode;
  diagnostics: ErdDiagnostic[];
  canUndo: boolean;
  canRedo: boolean;
  isSaving: boolean;
  isReadonly: boolean;
  isCatalogVisible: boolean;
  onToggleCatalog: () => void;
  isInspectorVisible: boolean;
  onToggleInspector: () => void;
  onChangeView: (view: ErdViewMode) => void;
  onSelectDiagram: (diagramId: string) => void;
  onJumpToTable: (tableId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onOpenDiagnostics: () => void;
  onBackToAll: () => void;
}

type ErdSearchOption = SearchableItem<ErdSearchHit>;

const COMPACT_SEARCH_BREAKPOINT_PX = 1340;

const SEARCH_KIND_ICON: Record<ErdSearchHit["kind"], typeof Table2> = {
  table: Table2,
  column: Columns3,
  relationship: Link2,
  index: KeyRound,
  enum: Braces,
  domain: Layers,
  note: StickyNote,
};

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

export function ErdTopBar(props: ErdTopBarProps) {
  const containerRef = useRef<HTMLElement>(null);
  const [isCompactSearch, setIsCompactSearch] = useState(false);
  const [isSearchPopoverOpen, setIsSearchPopoverOpen] = useState(false);
  const [searchKey, setSearchKey] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const update = (width: number) => {
      if (width > 0) {
        setIsCompactSearch(width < COMPACT_SEARCH_BREAKPOINT_PX);
      }
    };
    update(el.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const errorCount = props.diagnostics.filter(
    (d) => d.severity === "error",
  ).length;
  const warningCount = props.diagnostics.filter(
    (d) => d.severity === "warning",
  ).length;

  const searchSource = useMemo<SearchSource<ErdSearchOption>>(
    () => ({
      async search(query: string): Promise<ErdSearchOption[]> {
        const trimmed = query.trim();
        if (!trimmed) return [];
        try {
          const res = await props.client.searchErdSchema(props.project.id, {
            q: trimmed,
            limit: 20,
          });
          return res.hits.map((hit) => ({
            id: `${hit.kind}:${hit.id}`,
            label: hit.label,
            auxiliaryData: hit,
          }));
        } catch {
          return [];
        }
      },
      bootstrap() {
        return [];
      },
    }),
    [props.client, props.project.id],
  );

  const handleSelectSearchHit = (item: ErdSearchOption | null) => {
    if (item?.auxiliaryData?.tableId) {
      props.onJumpToTable(item.auxiliaryData.tableId);
    }
    setIsSearchPopoverOpen(false);
    setSearchKey((k) => k + 1);
  };

  const renderSearchTypeahead = (opts: {
    width: number | string;
    hasAutoFocus?: boolean;
  }) => (
    <Typeahead<ErdSearchOption>
      key={searchKey}
      label="Global ERD Search"
      isLabelHidden
      size="sm"
      width={opts.width}
      hasAutoFocus={opts.hasAutoFocus}
      placeholder="Search schema…"
      emptySearchText="No matching tables or columns."
      startIcon={Search}
      searchSource={searchSource}
      value={null}
      hasClear
      debounceMs={120}
      minQueryLength={1}
      maxMenuItems={12}
      renderItem={(item) => {
        const hit = item.auxiliaryData;
        const KindIcon = hit ? SEARCH_KIND_ICON[hit.kind] : Table2;
        return (
          <TypeaheadItem
            item={item}
            icon={<Icon icon={KindIcon} size="sm" color="secondary" />}
            description={hit?.subtitle}
          />
        );
      }}
      onChange={handleSelectSearchHit}
    />
  );

  return (
    <Section ref={containerRef} variant="transparent" padding={0}>
      <Toolbar
        label="ERD workspace"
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
              icon={
                <Icon
                  icon={props.isCatalogVisible ? PanelLeftClose : PanelLeftOpen}
                  size="sm"
                />
              }
              onClick={props.onToggleCatalog}
            />
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <Breadcrumbs label="ERD workspace breadcrumb">
              <BreadcrumbItem
                startIcon={<Icon icon={Database} size="sm" />}
                onClick={props.onBackToAll}
              >
                ERD
              </BreadcrumbItem>
              <BreadcrumbItem isCurrent>
                <Text weight="semibold" maxLines={1}>
                  {props.project.name}
                </Text>
              </BreadcrumbItem>
            </Breadcrumbs>
            <Text
              type="supporting"
              size="xsm"
              color="secondary"
              hasTabularNumbers
              textWrap="nowrap"
            >
              {`rev ${props.project.revision}`}
            </Text>
            {props.diagrams.length > 0 && (
              <>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Selector
                  label="Active Sub-Diagram"
                  isLabelHidden
                  size="sm"
                  variant="ghost"
                  value={props.activeDiagramId ?? undefined}
                  onChange={(id) => id && props.onSelectDiagram(id)}
                  options={props.diagrams.map((d) => ({
                    value: d.id,
                    label: `${d.name} (${d.tableCount})`,
                  }))}
                />
              </>
            )}
          </HStack>
        }
        centerContent={
          <SegmentedControl
            label="Workspace View"
            size="sm"
            value={props.viewMode}
            onChange={(v) => props.onChangeView(v as ErdViewMode)}
          >
            <SegmentedControlItem
              value="canvas"
              label="Canvas"
              icon={<Icon icon={Workflow} size="xsm" />}
            />
            <SegmentedControlItem
              value="catalog"
              label="Catalog"
              icon={<Icon icon={Table2} size="xsm" />}
            />
            <SegmentedControlItem
              value="code"
              label="Code"
              icon={<Icon icon={Code2} size="xsm" />}
            />
            <SegmentedControlItem
              value="agent"
              label="Agent"
              icon={<Icon icon={Bot} size="xsm" />}
            />
          </SegmentedControl>
        }
        endContent={
          <HStack gap={1.5} align="center">
            {isCompactSearch ? (
              <Popover
                label="Search schema"
                placement="below"
                alignment="end"
                width={300}
                padding={2}
                isOpen={isSearchPopoverOpen}
                onOpenChange={setIsSearchPopoverOpen}
                content={renderSearchTypeahead({
                  width: "100%",
                  hasAutoFocus: true,
                })}
              >
                <IconButton
                  label="Search schema"
                  tooltip="Search tables & columns"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Search} size="sm" />}
                />
              </Popover>
            ) : (
              renderSearchTypeahead({ width: 172 })
            )}
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <HStack gap={0.5} align="center">
              <IconButton
                label="Undo"
                tooltip="Undo (⌘Z)"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Undo2} size="sm" />}
                isDisabled={!props.canUndo || props.isReadonly}
                onClick={props.onUndo}
              />
              <IconButton
                label="Redo"
                tooltip="Redo (⇧⌘Z)"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Redo2} size="sm" />}
                isDisabled={!props.canRedo || props.isReadonly}
                onClick={props.onRedo}
              />
            </HStack>
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <HStack gap={1.5} align="center">
              <SaveState
                isSaving={props.isSaving}
                revision={props.project.revision}
              />
              <DiagnosticsTrigger
                errorCount={errorCount}
                warningCount={warningCount}
                onClick={props.onOpenDiagnostics}
              />
            </HStack>
            <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
            <HStack gap={0.5} align="center">
              <IconButton
                label="Import"
                tooltip="Import project archive (.erdproj.json), SQL, or DBML"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Upload} size="sm" />}
                isDisabled={props.isReadonly}
                onClick={props.onOpenImport}
              />
              <Button
                label="Export"
                tooltip="Export entire project archive, SQL, DBML, Draw.io, or image"
                size="sm"
                variant="secondary"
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
              icon={
                <Icon
                  icon={
                    props.isInspectorVisible ? PanelRightClose : PanelRightOpen
                  }
                  size="sm"
                />
              }
              onClick={props.onToggleInspector}
            />
          </HStack>
        }
      />
    </Section>
  );
}

function DiagnosticsTrigger({
  errorCount,
  warningCount,
  onClick,
}: {
  errorCount: number;
  warningCount: number;
  onClick: () => void;
}) {
  if (errorCount > 0) {
    return (
      <Button
        label={String(errorCount)}
        size="sm"
        variant="destructive"
        icon={<Icon icon={AlertCircle} size="sm" />}
        endContent={
          warningCount > 0 ? (
            <Badge label={String(warningCount)} variant="warning" />
          ) : undefined
        }
        tooltip={
          warningCount > 0
            ? `${errorCount} error(s) and ${warningCount} warning(s) — Open Checks`
            : `${errorCount} error(s) — Open Checks`
        }
        onClick={onClick}
      />
    );
  }

  if (warningCount > 0) {
    return (
      <Button
        label={String(warningCount)}
        size="sm"
        variant="ghost"
        icon={<Icon icon={AlertTriangle} size="sm" color="warning" />}
        tooltip={`${warningCount} schema warning${warningCount === 1 ? "" : "s"} — Open Checks`}
        onClick={onClick}
      />
    );
  }

  return (
    <IconButton
      label="Schema checks: No issues"
      tooltip="Schema checks: No issues"
      size="sm"
      variant="ghost"
      icon={<Icon icon={CheckCircle2} size="sm" color="success" />}
      onClick={onClick}
    />
  );
}

function SaveState({
  isSaving,
  revision,
}: {
  isSaving: boolean;
  revision: number;
}) {
  if (isSaving) {
    return (
      <HStack gap={1} align="center">
        <StatusDot variant="accent" isPulsing label="Saving schema changes" />
        <Text type="supporting" color="secondary" textWrap="nowrap">
          Saving…
        </Text>
      </HStack>
    );
  }

  return (
    <HStack gap={1} align="center">
      <StatusDot
        variant="success"
        label={`All changes saved at revision ${revision}`}
        tooltip={`All changes saved (rev ${revision})`}
      />
      <Text type="supporting" color="secondary" textWrap="nowrap">
        Saved
      </Text>
    </HStack>
  );
}

import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon, type IconProps } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector, type SelectorOptionData, type SelectorProps } from "@astryxdesign/core/Selector";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import { VStack } from "@astryxdesign/core/VStack";
import {
  getSubtypeMeta,
  type ArchitectureElementRecord,
  type ArchitectureViewDocument,
  type CanonicalSystemDesignDocument,
  type ElementKind,
  type SdAccentKey,
  type SdDiagnostic,
  type ViewType,
} from "@speckit-studio/client/browser";
import {
  Box,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Cloud,
  Cpu,
  Folder,
  FolderTree,
  GitBranch,
  Globe,
  Layers,
  LayoutGrid,
  ListTree,
  Plus,
  Server,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { resolveElementAccentKey } from "./sd-visual-tokens";
import { resolveSdIcon } from "./sd-icon-registry";

export type SdCatalogGroupMode = "kind" | "hierarchy";

const KIND_ORDER: readonly ElementKind[] = [
  "system",
  "container",
  "component",
  "actor",
  "external_system",
];

const KIND_META: Record<
  ElementKind,
  { label: string; plural: string; icon: LucideIcon; color: IconProps["color"] }
> = {
  system: { label: "System", plural: "Systems", icon: Layers, color: "blue" },
  container: { label: "Container", plural: "Containers", icon: Server, color: "teal" },
  component: { label: "Component", plural: "Components", icon: Cpu, color: "green" },
  actor: { label: "Actor", plural: "Actors", icon: Users, color: "cyan" },
  external_system: { label: "External System", plural: "External Systems", icon: Globe, color: "secondary" },
};

const VIEW_TYPE_META: Record<ViewType, { label: string; icon: LucideIcon }> = {
  context: { label: "Context", icon: Globe },
  container: { label: "Container", icon: Layers },
  component: { label: "Component", icon: Cpu },
  deployment: { label: "Deployment", icon: Cloud },
  flow: { label: "Flow", icon: GitBranch },
  custom: { label: "Custom", icon: LayoutGrid },
};

const ACCENT_TO_ICON_COLOR: Record<SdAccentKey, IconProps["color"]> = {
  blue: "blue",
  teal: "teal",
  green: "green",
  purple: "purple",
  orange: "orange",
  cyan: "cyan",
  pink: "pink",
  slate: "secondary",
};

const MAX_VIEWS_BEFORE_SCROLL = 6;
const VIEWS_SCROLL_MAX_HEIGHT = 216;

export function pickSdCatalogIcon(el: ArchitectureElementRecord): LucideIcon {
  const meta = getSubtypeMeta(el.subtype);
  if (meta && el.subtype !== "default" && el.subtype !== "other") {
    return resolveSdIcon(meta.iconKey);
  }
  if (el.kind === "actor") return User;
  if (el.kind === "external_system") return Globe;
  if (el.kind === "system") return Layers;
  if (el.kind === "component") return Cpu;
  if (el.kind === "container") return Server;
  return Box;
}

export function formatSdElementSubtitle(el: ArchitectureElementRecord): string {
  let typeLabel: string;
  if (el.customStereotype?.trim()) {
    typeLabel = el.customStereotype.trim();
  } else if (el.subtype && el.subtype !== "default") {
    const meta = getSubtypeMeta(el.subtype);
    const rawLabel = meta?.label ?? el.subtype.replace(/_/g, " ");
    typeLabel = rawLabel.includes(" / ") ? rawLabel.split(" / ")[0]!.trim() : rawLabel;
  } else {
    typeLabel = KIND_META[el.kind]?.label ?? el.kind.replace(/_/g, " ");
  }

  const tech = el.technology.trim();
  if (tech && tech.toLowerCase() !== typeLabel.toLowerCase()) {
    return `${typeLabel} · ${tech}`;
  }
  return typeLabel;
}

export function filterSdCatalogElements(
  elements: readonly ArchitectureElementRecord[],
  opts: { query: string; kindFilter: string; contextFilter: string },
): ArchitectureElementRecord[] {
  const q = opts.query.trim().toLowerCase();
  return elements.filter((el) => {
    if (opts.kindFilter !== "all" && el.kind !== opts.kindFilter) return false;
    if (opts.contextFilter === "__none__" && el.boundedContextId !== null) return false;
    if (
      opts.contextFilter !== "all" &&
      opts.contextFilter !== "__none__" &&
      el.boundedContextId !== opts.contextFilter
    ) {
      return false;
    }
    if (!q) return true;
    const subtitle = formatSdElementSubtitle(el);
    return `${el.name} ${el.key} ${subtitle} ${el.subtype} ${el.customStereotype ?? ""} ${el.technology} ${el.owner} ${el.tags.join(" ")}`
      .toLowerCase()
      .includes(q);
  });
}

export interface SdCatalogRailProps {
  model: CanonicalSystemDesignDocument;
  activeViewId?: string | null;
  selectedElementId: string | null;
  searchQuery?: string;
  diagnostics?: readonly SdDiagnostic[];
  isReadonly?: boolean;
  defaultGroupMode?: SdCatalogGroupMode;
  onSelectElement: (elementId: string) => void;
  onSelectView?: (viewId: string) => void;
  onOpenNewView?: () => void;
  onOpenNewElement?: () => void;
}

export function SdCatalogRail({
  model,
  activeViewId = null,
  selectedElementId,
  searchQuery = "",
  diagnostics = [],
  isReadonly = false,
  defaultGroupMode,
  onSelectElement,
  onSelectView,
  onOpenNewView,
  onOpenNewElement,
}: SdCatalogRailProps) {
  const hasParentLinks = useMemo(
    () => model.elements.some((el) => el.parentElementId !== null),
    [model.elements],
  );
  const [localQuery, setLocalQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [contextFilter, setContextFilter] = useState<string>("all");
  const [groupMode, setGroupMode] = useState<SdCatalogGroupMode>(
    () => defaultGroupMode ?? (hasParentLinks ? "hierarchy" : "kind"),
  );
  const [isViewsExpanded, setIsViewsExpanded] = useState(true);

  const effectiveQuery = localQuery.trim() ? localQuery : searchQuery;
  const isFiltered =
    effectiveQuery.trim().length > 0 || kindFilter !== "all" || contextFilter !== "all";

  const diagByElement = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number }>();
    for (const d of diagnostics) {
      if (d.entityType !== "element") continue;
      const cur = map.get(d.entityId) ?? { errors: 0, warnings: 0 };
      if (d.severity === "error") cur.errors += 1;
      else cur.warnings += 1;
      map.set(d.entityId, cur);
    }
    return map;
  }, [diagnostics]);

  const countByKind = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set("all", model.elements.length);
    for (const el of model.elements) {
      counts.set(el.kind, (counts.get(el.kind) ?? 0) + 1);
    }
    return counts;
  }, [model.elements]);

  const countByContext = useMemo(() => {
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const el of model.elements) {
      if (el.boundedContextId === null) unassigned += 1;
      else counts.set(el.boundedContextId, (counts.get(el.boundedContextId) ?? 0) + 1);
    }
    counts.set("all", model.elements.length);
    counts.set("__none__", unassigned);
    return counts;
  }, [model.elements]);

  const filteredElements = useMemo(
    () =>
      filterSdCatalogElements(model.elements, {
        query: effectiveQuery,
        kindFilter,
        contextFilter,
      }),
    [model.elements, effectiveQuery, kindFilter, contextFilter],
  );

  const kindOptions = useMemo<SelectorProps["options"]>(() => {
    const options: SelectorProps["options"] = [{ value: "all", label: "All Kinds" }];
    for (const kind of KIND_ORDER) {
      options.push({ value: kind, label: KIND_META[kind].plural });
    }
    return options;
  }, []);

  const contextOptions = useMemo<SelectorProps["options"]>(() => {
    if (model.boundedContexts.length === 0) return [];
    return [
      { value: "all", label: "All Contexts" },
      { value: "__none__", label: "Unassigned" },
      { type: "divider" },
      ...model.boundedContexts.map((ctx) => ({ value: ctx.id, label: ctx.name })),
    ];
  }, [model.boundedContexts]);

  const renderKindOption = (option: SelectorOptionData) => {
    const count = countByKind.get(option.value) ?? 0;
    const kindMeta = option.value !== "all" ? KIND_META[option.value as ElementKind] : null;
    return (
      <HStack justify="between" align="center" gap={2} width="100%">
        <HStack gap={1.5} align="center">
          <Icon
            icon={kindMeta ? kindMeta.icon : Layers}
            size="sm"
            color={kindMeta ? kindMeta.color : "secondary"}
          />
          <Text size="sm" maxLines={1}>
            {option.label}
          </Text>
        </HStack>
        <Text type="supporting" size="xsm" hasTabularNumbers>
          {count}
        </Text>
      </HStack>
    );
  };

  const renderContextOption = (option: SelectorOptionData) => {
    const count = countByContext.get(option.value) ?? 0;
    const icon =
      option.value === "all" ? FolderTree : option.value === "__none__" ? CircleDashed : Folder;
    return (
      <HStack justify="between" align="center" gap={2} width="100%">
        <HStack gap={1.5} align="center">
          <Icon icon={icon} size="sm" color="secondary" />
          <Text size="sm" maxLines={1}>
            {option.label}
          </Text>
        </HStack>
        <Text type="supporting" size="xsm" hasTabularNumbers>
          {count}
        </Text>
      </HStack>
    );
  };

  const treeItems = useMemo<TreeListItemData[]>(() => {
    const buildLeafNode = (
      el: ArchitectureElementRecord,
      children?: TreeListItemData[],
    ): TreeListItemData => {
      const isSelected = el.id === selectedElementId;
      const diag = diagByElement.get(el.id);
      const accentKey = resolveElementAccentKey(el);
      const iconColor = ACCENT_TO_ICON_COLOR[accentKey];
      const ElementIcon = pickSdCatalogIcon(el);
      const hasDiag = Boolean(diag && (diag.errors > 0 || diag.warnings > 0));
      const hasChildren = Boolean(children && children.length > 0);

      return {
        id: `el:${el.id}`,
        isSelected,
        ...(hasChildren ? { isExpanded: true, children } : {}),
        startContent: <Icon icon={ElementIcon} size="sm" color={iconColor} />,
        label: (
          <Text size="sm" weight={isSelected ? "semibold" : "normal"} maxLines={1}>
            {el.name}
          </Text>
        ),
        description: formatSdElementSubtitle(el),
        endContent: hasDiag ? (
          <HStack gap={1} align="center">
            {diag && diag.errors > 0 && <Badge label={String(diag.errors)} variant="error" />}
            {diag && diag.warnings > 0 && <Badge label={String(diag.warnings)} variant="warning" />}
          </HStack>
        ) : hasChildren ? (
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {children!.length}
          </Text>
        ) : undefined,
        onClick: () => onSelectElement(el.id),
      };
    };

    const sorted = [...filteredElements].sort((a, b) => a.name.localeCompare(b.name));

    // When a specific kind is selected in kind mode, show flat left-aligned items without redundant single folder.
    if (groupMode === "kind" && kindFilter !== "all") {
      return sorted.map((el) => buildLeafNode(el));
    }

    if (groupMode === "hierarchy" && !isFiltered) {
      const visibleById = new Map(sorted.map((el) => [el.id, el]));
      const childrenByParent = new Map<string, ArchitectureElementRecord[]>();
      const roots: ArchitectureElementRecord[] = [];

      for (const el of sorted) {
        if (el.parentElementId && el.parentElementId !== el.id && visibleById.has(el.parentElementId)) {
          const list = childrenByParent.get(el.parentElementId) ?? [];
          list.push(el);
          childrenByParent.set(el.parentElementId, list);
        } else {
          roots.push(el);
        }
      }

      const buildSubtree = (el: ArchitectureElementRecord, visited: Set<string>): TreeListItemData => {
        visited.add(el.id);
        const childEls = (childrenByParent.get(el.id) ?? []).filter((c) => !visited.has(c.id));
        const childNodes = childEls.map((c) => buildSubtree(c, new Set(visited)));
        return buildLeafNode(el, childNodes.length > 0 ? childNodes : undefined);
      };

      const systemRoots = roots.filter(
        (r) => r.kind === "system" || r.kind === "container" || r.kind === "component",
      );
      const actorRoots = roots.filter((r) => r.kind === "actor");
      const externalRoots = roots.filter((r) => r.kind === "external_system");

      const nodes: TreeListItemData[] = systemRoots.map((r) => buildSubtree(r, new Set()));

      if (actorRoots.length > 0) {
        nodes.push({
          id: "group:actor",
          isExpanded: true,
          startContent: <Icon icon={KIND_META.actor.icon} size="sm" color={KIND_META.actor.color} />,
          label: (
            <Text size="sm" weight="semibold" maxLines={1}>
              {KIND_META.actor.plural}
            </Text>
          ),
          endContent: (
            <Text type="supporting" size="xsm" hasTabularNumbers>
              {actorRoots.length}
            </Text>
          ),
          children: actorRoots.map((r) => buildSubtree(r, new Set())),
        });
      }

      if (externalRoots.length > 0) {
        nodes.push({
          id: "group:external_system",
          isExpanded: true,
          startContent: (
            <Icon
              icon={KIND_META.external_system.icon}
              size="sm"
              color={KIND_META.external_system.color}
            />
          ),
          label: (
            <Text size="sm" weight="semibold" maxLines={1}>
              {KIND_META.external_system.plural}
            </Text>
          ),
          endContent: (
            <Text type="supporting" size="xsm" hasTabularNumbers>
              {externalRoots.length}
            </Text>
          ),
          children: externalRoots.map((r) => buildSubtree(r, new Set())),
        });
      }

      return nodes;
    }

    // Default / filtered "By Kind" grouping: clean 2-level tree in C4 order.
    const groups: TreeListItemData[] = [];
    for (const kind of KIND_ORDER) {
      const items = sorted.filter((el) => el.kind === kind);
      if (items.length === 0) continue;
      const meta = KIND_META[kind];
      groups.push({
        id: `kind:${kind}`,
        isExpanded: true,
        startContent: <Icon icon={meta.icon} size="sm" color={meta.color} />,
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            {meta.plural}
          </Text>
        ),
        endContent: (
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {items.length}
          </Text>
        ),
        children: items.map((el) => buildLeafNode(el)),
      });
    }
    return groups;
  }, [filteredElements, selectedElementId, diagByElement, groupMode, kindFilter, isFiltered, onSelectElement]);

  const useTwoLevelCompactTree = groupMode === "kind" || isFiltered;

  const renderViewRow = (view: ArchitectureViewDocument) => {
    const isActive = view.id === activeViewId;
    const meta = VIEW_TYPE_META[view.viewType] ?? VIEW_TYPE_META.custom;
    return (
      <ListItem
        key={view.id}
        itemKey={view.id}
        isSelected={isActive}
        startContent={
          <Icon icon={meta.icon} size="sm" color={isActive ? "accent" : "secondary"} />
        }
        label={
          <Text size="sm" weight={isActive ? "semibold" : "normal"} maxLines={1}>
            {view.name}
          </Text>
        }
        description={meta.label}
        endContent={
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {view.nodeCount}
          </Text>
        }
        onClick={() => onSelectView?.(view.id)}
      />
    );
  };

  const viewsList = (
    <List density="compact" edge="outset">
      {model.views.map(renderViewRow)}
    </List>
  );

  const resetFilters = () => {
    setLocalQuery("");
    setKindFilter("all");
    setContextFilter("all");
  };

  return (
    <VStack gap={0} width="100%" aria-label="Architecture catalog explorer">
      {onSelectView && (
        <>
          <Section variant="transparent" paddingInline={3} paddingBlock={2}>
            <VStack gap={2}>
              <HStack justify="between" align="center" gap={2}>
                <HStack gap={1} align="center">
                  <IconButton
                    label={isViewsExpanded ? "Collapse views" : "Expand views"}
                    size="sm"
                    variant="ghost"
                    icon={
                      <Icon
                        icon={isViewsExpanded ? ChevronDown : ChevronRight}
                        size="xsm"
                        color="secondary"
                      />
                    }
                    onClick={() => setIsViewsExpanded((v) => !v)}
                  />
                  <Icon icon={LayoutGrid} size="sm" color="secondary" />
                  <Text type="label" color="secondary">
                    Views
                  </Text>
                  <Text type="supporting" size="xsm" hasTabularNumbers>
                    {model.views.length}
                  </Text>
                </HStack>
                {!isReadonly && onOpenNewView && (
                  <IconButton
                    label="New architecture view"
                    tooltip="New view"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Plus} size="sm" />}
                    onClick={onOpenNewView}
                  />
                )}
              </HStack>

              {isViewsExpanded &&
                (model.views.length === 0 ? (
                  <Text type="supporting" size="xsm">
                    No views yet.
                  </Text>
                ) : model.views.length > MAX_VIEWS_BEFORE_SCROLL ? (
                  <ScrollableArea label="Architecture views" height={VIEWS_SCROLL_MAX_HEIGHT}>
                    {viewsList}
                  </ScrollableArea>
                ) : (
                  viewsList
                ))}
            </VStack>
          </Section>
          <Divider />
        </>
      )}

      <Section variant="transparent" paddingInline={3} paddingBlock={2}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={Layers} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Elements
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {isFiltered
                  ? `${filteredElements.length}/${model.elements.length}`
                  : model.elements.length}
              </Text>
            </HStack>
            <HStack gap={0.5} align="center">
              {isFiltered && (
                <Button label="Reset" size="sm" variant="ghost" onClick={resetFilters} />
              )}
              {!isReadonly && onOpenNewElement && (
                <IconButton
                  label="Add architecture element"
                  tooltip="Add element"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Plus} size="sm" />}
                  onClick={onOpenNewElement}
                />
              )}
            </HStack>
          </HStack>

          <TextInput
            label="Filter architecture elements"
            isLabelHidden
            type="search"
            size="sm"
            width="100%"
            startIcon="search"
            hasClear
            placeholder="Filter elements, tech, owner..."
            value={localQuery}
            onChange={setLocalQuery}
          />

          <HStack gap={1.5} align="center" width="100%">
            <StackItem size="fill">
              <Selector
                label="Filter by element kind"
                isLabelHidden
                size="sm"
                width="100%"
                options={kindOptions}
                value={kindFilter}
                onChange={(v) => {
                  setKindFilter(typeof v === "string" ? v : "all");
                }}
                renderOption={renderKindOption}
                renderValue={renderKindOption}
              />
            </StackItem>
            <SegmentedControl
              label="Element grouping mode"
              size="sm"
              value={groupMode}
              onChange={(v) => setGroupMode(v === "hierarchy" ? "hierarchy" : "kind")}
            >
              <SegmentedControlItem
                value="kind"
                label="Group by kind"
                isLabelHidden
                icon={<Icon icon={Layers} size="xsm" />}
              />
              <SegmentedControlItem
                value="hierarchy"
                label="C4 hierarchy"
                isLabelHidden
                icon={<Icon icon={ListTree} size="xsm" />}
              />
            </SegmentedControl>
          </HStack>

          {contextOptions.length > 0 && (
            <Selector
              label="Filter by bounded context"
              isLabelHidden
              size="sm"
              width="100%"
              hasSearch={model.boundedContexts.length > 6}
              searchPlaceholder="Search contexts..."
              options={contextOptions}
              value={contextFilter}
              onChange={(v) => {
                setContextFilter(typeof v === "string" ? v : "all");
              }}
              renderOption={renderContextOption}
              renderValue={renderContextOption}
            />
          )}

          {filteredElements.length === 0 ? (
            <EmptyState
              isCompact
              title={isFiltered ? "No matching elements" : "No elements yet"}
              description={
                isFiltered
                  ? "Adjust your search or kind filter."
                  : "Add your first system, container, or actor."
              }
              actions={
                isFiltered ? (
                  <Button
                    label="Clear filters"
                    size="sm"
                    variant="secondary"
                    onClick={resetFilters}
                  />
                ) : !isReadonly && onOpenNewElement ? (
                  <Button
                    label="Add element"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Plus} size="sm" />}
                    onClick={onOpenNewElement}
                  />
                ) : undefined
              }
            />
          ) : (
            <TreeList
              key={`${groupMode}:${kindFilter}:${contextFilter}:${effectiveQuery.trim() ? "q" : "all"}`}
              className={
                useTwoLevelCompactTree ? "sk-erd-entity-tree sk-sd-catalog-tree" : "sk-sd-catalog-tree"
              }
              items={treeItems}
              density="compact"
              variant="lineGuides"
            />
          )}
        </VStack>
      </Section>
    </VStack>
  );
}

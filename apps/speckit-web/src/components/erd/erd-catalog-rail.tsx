import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { InputGroup } from "@astryxdesign/core/InputGroup";
import { Section } from "@astryxdesign/core/Section";
import { Selector, type SelectorOptionData, type SelectorProps } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSchemaDocument,
  ErdDiagnostic,
  ErdDomain,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import {
  CircleDashed,
  Folder,
  FolderTree,
  Plus,
  Table2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DOMAIN_ICON_COLOR } from "./erd-diagram-utils";
import { ErdSubDiagramsSection } from "./erd-sub-diagrams-section";

const PAGE_WINDOW = 80;

type ActiveCreator = "domain" | "table" | null;

export interface ErdCatalogRailProps {
  schema: CanonicalSchemaDocument;
  diagrams: SubDiagramSummary[];
  activeDiagramId: string | null;
  selectedTableId: string | null;
  diagnostics: ErdDiagnostic[];
  isReadonly: boolean;
  onSelectDiagram: (diagramId: string) => void;
  onCreateDiagram: (name: string, domainId?: string | null) => void;
  onOpenCreateDiagram?: () => void;
  onEditDiagram?: (diagram: SubDiagramSummary) => void;
  onRenameDiagram?: (diagramId: string, name: string) => void | Promise<void>;
  onDuplicateDiagram?: (diagramId: string) => void | Promise<void>;
  onDeleteDiagram?: (diagramId: string) => void | Promise<void>;
  onCombineAllDomains?: () => void;
  onCreateDomain: (name: string) => void;
  onCreateTable: (name: string, domainId?: string | null) => void;
  onSelectTable: (tableId: string) => void;
  onAddTableToDiagram?: (tableId: string) => void;
}

export function ErdCatalogRail(props: ErdCatalogRailProps) {
  const [query, setQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState<string>("__all__");
  const [activeCreator, setActiveCreator] = useState<ActiveCreator>(null);
  const [newDomainName, setNewDomainName] = useState("");
  const [newTableName, setNewTableName] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_WINDOW);

  const diagByTable = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number }>();
    for (const d of props.diagnostics) {
      if (!d.tableId) continue;
      const cur = map.get(d.tableId) ?? { errors: 0, warnings: 0 };
      if (d.severity === "error") cur.errors += 1;
      else cur.warnings += 1;
      map.set(d.tableId, cur);
    }
    return map;
  }, [props.diagnostics]);

  const domainMap = useMemo(
    () => new Map<string, ErdDomain>(props.schema.domains.map((d) => [d.id, d])),
    [props.schema.domains],
  );

  const tableCountByDomain = useMemo(() => {
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const table of props.schema.tables) {
      if (table.domainId === null) {
        unassigned += 1;
      } else {
        counts.set(table.domainId, (counts.get(table.domainId) ?? 0) + 1);
      }
    }
    counts.set("__all__", props.schema.tables.length);
    counts.set("__none__", unassigned);
    return counts;
  }, [props.schema.tables]);

  const activeDomain =
    domainFilter !== "__all__" && domainFilter !== "__none__"
      ? domainMap.get(domainFilter) ?? null
      : null;

  const isFiltered = query.trim().length > 0 || domainFilter !== "__all__";

  const filteredTables = useMemo(() => {
    const q = query.trim().toLowerCase();
    return props.schema.tables.filter((t) => {
      if (domainFilter === "__none__" && t.domainId !== null) return false;
      if (domainFilter !== "__all__" && domainFilter !== "__none__" && t.domainId !== domainFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q)) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [props.schema.tables, query, domainFilter]);

  const visibleTables = filteredTables.slice(0, visibleLimit);

  const entityTreeItems = useMemo<TreeListItemData[]>(() => {
    const buildTableNode = (table: CanonicalSchemaDocument["tables"][number], dom?: ErdDomain): TreeListItemData => {
      const diag = diagByTable.get(table.id);
      const isSelected = table.id === props.selectedTableId;
      const colLabel = table.columns.length === 1 ? "1 col" : `${table.columns.length} cols`;
      const hasEndContent =
        Boolean(diag && (diag.errors > 0 || diag.warnings > 0)) ||
        Boolean(props.onAddTableToDiagram && !props.isReadonly);

      return {
        id: `table:${table.id}`,
        isSelected,
        startContent: (
          <Icon
            icon={Table2}
            size="sm"
            color={dom ? DOMAIN_ICON_COLOR[dom.colorToken] : "secondary"}
          />
        ),
        label: (
          <Text size="sm" weight={isSelected ? "semibold" : "normal"} maxLines={1}>
            {table.name}
          </Text>
        ),
        description: colLabel,
        endContent: hasEndContent ? (
          <HStack gap={1} align="center">
            {diag && diag.errors > 0 && <Badge label={String(diag.errors)} variant="error" />}
            {diag && diag.warnings > 0 && <Badge label={String(diag.warnings)} variant="warning" />}
            {props.onAddTableToDiagram && !props.isReadonly && (
              <IconButton
                label={`Add ${table.name} to diagram`}
                tooltip="Add to active sub-diagram"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Plus} size="sm" color="secondary" />}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onAddTableToDiagram?.(table.id);
                }}
              />
            )}
          </HStack>
        ) : undefined,
        onClick: () => props.onSelectTable(table.id),
      };
    };

    const groupedByDomain = new Map<string, CanonicalSchemaDocument["tables"]>();
    const unassignedTables: CanonicalSchemaDocument["tables"] = [];

    for (const table of visibleTables) {
      if (table.domainId && domainMap.has(table.domainId)) {
        const list = groupedByDomain.get(table.domainId) ?? [];
        list.push(table);
        groupedByDomain.set(table.domainId, list);
      } else {
        unassignedTables.push(table);
      }
    }

    const hasNamedDomainGroups = groupedByDomain.size > 0;
    if (!hasNamedDomainGroups && props.schema.domains.length === 0) {
      return unassignedTables.map((table) => buildTableNode(table));
    }

    const groups: TreeListItemData[] = [];

    for (const dom of props.schema.domains) {
      const tables = groupedByDomain.get(dom.id);
      if (!tables || tables.length === 0) continue;
      groups.push({
        id: `domain:${dom.id}`,
        isExpanded: true,
        startContent: <Icon icon={Folder} size="sm" color={DOMAIN_ICON_COLOR[dom.colorToken]} />,
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            {dom.name}
          </Text>
        ),
        endContent: (
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {tables.length}
          </Text>
        ),
        children: tables.map((table) => buildTableNode(table, dom)),
      });
    }

    if (unassignedTables.length > 0) {
      groups.push({
        id: "domain:__none__",
        isExpanded: true,
        startContent: <Icon icon={CircleDashed} size="sm" color="secondary" />,
        label: (
          <Text size="sm" weight="semibold" color="secondary" maxLines={1}>
            Unassigned
          </Text>
        ),
        endContent: (
          <Text type="supporting" size="xsm" hasTabularNumbers>
            {unassignedTables.length}
          </Text>
        ),
        children: unassignedTables.map((table) => buildTableNode(table)),
      });
    }

    return groups;
  }, [
    visibleTables,
    props.schema.domains,
    props.selectedTableId,
    props.onAddTableToDiagram,
    props.isReadonly,
    props.onSelectTable,
    diagByTable,
    domainMap,
  ]);

  const domainOptions = useMemo<SelectorProps["options"]>(() => {
    const base: SelectorProps["options"] = [
      { value: "__all__", label: "All Domains" },
      { value: "__none__", label: "Unassigned" },
    ];
    if (props.schema.domains.length === 0) return base;
    return [
      ...base,
      { type: "divider" },
      ...props.schema.domains.map((d) => ({
        value: d.id,
        label: d.name,
      })),
    ];
  }, [props.schema.domains]);

  const renderDomainItem = (option: SelectorOptionData) => {
    const count = tableCountByDomain.get(option.value) ?? 0;
    const domain = domainMap.get(option.value);
    const iconElement =
      option.value === "__all__" ? (
        <Icon icon={FolderTree} size="sm" color="secondary" />
      ) : option.value === "__none__" ? (
        <Icon icon={CircleDashed} size="sm" color="secondary" />
      ) : (
        <Icon
          icon={Folder}
          size="sm"
          color={domain ? DOMAIN_ICON_COLOR[domain.colorToken] : "secondary"}
        />
      );

    return (
      <HStack justify="between" align="center" gap={2} width="100%">
        <HStack gap={1.5} align="center">
          {iconElement}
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

  const toggleCreator = (target: Exclude<ActiveCreator, null>) => {
    setActiveCreator((cur) => (cur === target ? null : target));
  };

  const submitDomain = () => {
    const name = newDomainName.trim();
    if (!name) return;
    props.onCreateDomain(name);
    setNewDomainName("");
    setActiveCreator(null);
  };

  const submitTable = () => {
    const name = newTableName.trim();
    if (!name) return;
    props.onCreateTable(name, activeDomain ? activeDomain.id : null);
    setNewTableName("");
    setActiveCreator(null);
  };

  return (
    <VStack gap={0}>
      {/* Sub-Diagrams */}
      <ErdSubDiagramsSection
        schema={props.schema}
        diagrams={props.diagrams}
        activeDiagramId={props.activeDiagramId}
        activeDomainId={activeDomain ? activeDomain.id : null}
        isReadonly={props.isReadonly}
        onSelectDiagram={props.onSelectDiagram}
        onCreateDiagram={props.onCreateDiagram}
        onOpenCreateDiagram={props.onOpenCreateDiagram}
        onEditDiagram={props.onEditDiagram}
        onRenameDiagram={props.onRenameDiagram}
        onDuplicateDiagram={props.onDuplicateDiagram}
        onDeleteDiagram={props.onDeleteDiagram}
        onCombineAllDomains={props.onCombineAllDomains}
      />

      <Divider />

      {/* Domains */}
      <Section variant="transparent" paddingInline={3} paddingBlock={2}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={FolderTree} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Domains
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {props.schema.domains.length}
              </Text>
            </HStack>
            <HStack gap={0.5} align="center">
              {domainFilter !== "__all__" && (
                <Button
                  label="Reset"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDomainFilter("__all__");
                    setVisibleLimit(PAGE_WINDOW);
                  }}
                />
              )}
              {!props.isReadonly && (
                <IconButton
                  label={activeCreator === "domain" ? "Cancel new domain" : "New domain"}
                  tooltip={activeCreator === "domain" ? "Cancel" : "Add domain"}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={activeCreator === "domain" ? X : Plus} size="sm" />}
                  onClick={() => toggleCreator("domain")}
                />
              )}
            </HStack>
          </HStack>

          {!props.isReadonly && activeCreator === "domain" && (
            <InputGroup label="New domain" isLabelHidden size="sm">
              <TextInput
                label="Domain name"
                isLabelHidden
                size="sm"
                placeholder="Domain name..."
                hasAutoFocus
                value={newDomainName}
                onChange={setNewDomainName}
                onEnter={submitDomain}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setNewDomainName("");
                    setActiveCreator(null);
                  }
                }}
              />
              <Button
                label="Add"
                size="sm"
                variant="primary"
                isDisabled={!newDomainName.trim()}
                onClick={submitDomain}
              />
            </InputGroup>
          )}

          <Selector
            label="Filter by domain"
            isLabelHidden
            size="sm"
            width="100%"
            hasSearch={props.schema.domains.length > 6}
            searchPlaceholder="Search domains..."
            value={domainFilter}
            onChange={(v) => {
              setDomainFilter(v ?? "__all__");
              setVisibleLimit(PAGE_WINDOW);
            }}
            options={domainOptions}
            renderOption={renderDomainItem}
            renderValue={renderDomainItem}
          />
        </VStack>
      </Section>

      <Divider />

      {/* Entities */}
      <Section variant="transparent" paddingInline={3} paddingBlock={2}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={Table2} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Entities
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {isFiltered
                  ? `${filteredTables.length}/${props.schema.tables.length}`
                  : props.schema.tables.length}
              </Text>
            </HStack>
            {!props.isReadonly && (
              <IconButton
                label={activeCreator === "table" ? "Cancel new table" : "Quick add table"}
                tooltip={activeCreator === "table" ? "Cancel" : "Quick add table"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={activeCreator === "table" ? X : Plus} size="sm" />}
                onClick={() => toggleCreator("table")}
              />
            )}
          </HStack>

          {!props.isReadonly && activeCreator === "table" && (
            <InputGroup label="Quick add table" isLabelHidden size="sm">
              <TextInput
                label="New table name"
                isLabelHidden
                size="sm"
                placeholder={
                  activeDomain ? `Add table in ${activeDomain.name}...` : "Table name..."
                }
                hasAutoFocus
                value={newTableName}
                onChange={setNewTableName}
                onEnter={submitTable}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setNewTableName("");
                    setActiveCreator(null);
                  }
                }}
              />
              <Button
                label="Add"
                size="sm"
                variant="primary"
                isDisabled={!newTableName.trim()}
                onClick={submitTable}
              />
            </InputGroup>
          )}

          <TextInput
            label="Filter entities"
            isLabelHidden
            type="search"
            size="sm"
            width="100%"
            startIcon="search"
            hasClear
            placeholder="Filter tables or columns..."
            value={query}
            onChange={(v) => {
              setQuery(v);
              setVisibleLimit(PAGE_WINDOW);
            }}
          />

          {visibleTables.length === 0 ? (
            <EmptyState
              isCompact
              title={isFiltered ? "No matching entities" : "No entities yet"}
              description={
                isFiltered
                  ? "Adjust your search or domain filter."
                  : "Create your first table to start modeling."
              }
              actions={
                isFiltered ? (
                  <Button
                    label="Clear filters"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setQuery("");
                      setDomainFilter("__all__");
                      setVisibleLimit(PAGE_WINDOW);
                    }}
                  />
                ) : !props.isReadonly ? (
                  <Button
                    label="Add table"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Plus} size="sm" />}
                    onClick={() => setActiveCreator("table")}
                  />
                ) : undefined
              }
            />
          ) : (
            <TreeList
              key={`${domainFilter}:${query.trim() ? "filtered" : "all"}`}
              className="sk-erd-entity-tree"
              items={entityTreeItems}
              density="compact"
              variant="lineGuides"
            />
          )}

          {filteredTables.length > visibleLimit && (
            <Button
              label={`Show more (${filteredTables.length - visibleLimit} remaining)`}
              size="sm"
              variant="ghost"
              width="100%"
              onClick={() => setVisibleLimit((v) => v + PAGE_WINDOW)}
            />
          )}
        </VStack>
      </Section>
    </VStack>
  );
}

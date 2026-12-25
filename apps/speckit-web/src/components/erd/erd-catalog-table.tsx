import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Selector } from "@astryxdesign/core/Selector";
import {
  Table,
  type TableColumn,
  type TablePlugin,
  type TableSortState,
  paginateData,
  pixel,
  proportional,
  useTableSortable,
  useTableSortableState,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSchemaDocument,
  ErdDiagnostic,
} from "@speckit-studio/client/browser";
import { Eye, Focus, Search } from "lucide-react";
import { useMemo, useState } from "react";

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type CatalogSortKey =
  | "name"
  | "namespaceName"
  | "domainName"
  | "columnCount"
  | "totalRelations"
  | "diagnosticSeverityRank";

interface CatalogRow extends Record<string, unknown> {
  id: string;
  name: string;
  note: string;
  namespaceName: string;
  domainName: string | null;
  columnCount: number;
  outgoingCount: number;
  incomingCount: number;
  totalRelations: number;
  errorCount: number;
  warningCount: number;
  diagnosticSeverityRank: number;
}

export interface ErdCatalogTableProps {
  schema: CanonicalSchemaDocument;
  diagnostics: ErdDiagnostic[];
  selectedTableId: string | null;
  onSelectTable: (tableId: string) => void;
  onFocusOnCanvas: (tableId: string) => void;
}

const CATALOG_COMPARATORS: Partial<
  Record<CatalogSortKey, (a: CatalogRow, b: CatalogRow) => number>
> = {
  totalRelations: (a, b) =>
    a.totalRelations - b.totalRelations || a.outgoingCount - b.outgoingCount,
  diagnosticSeverityRank: (a, b) =>
    a.diagnosticSeverityRank - b.diagnosticSeverityRank,
};

export function ErdCatalogTable(props: ErdCatalogTableProps) {
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState("__all__");
  const [namespaceFilter, setNamespaceFilter] = useState("__all__");
  const [statusFilter, setStatusFilter] = useState<"all" | "issues">("all");
  const [sort, setSort] = useState<TableSortState<CatalogSortKey>>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const diagCounts = useMemo(() => {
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

  const relCounts = useMemo(() => {
    const map = new Map<string, { incoming: number; outgoing: number }>();
    for (const r of props.schema.relationships) {
      const s = map.get(r.sourceTableId) ?? { incoming: 0, outgoing: 0 };
      s.outgoing += 1;
      map.set(r.sourceTableId, s);
      const t = map.get(r.targetTableId) ?? { incoming: 0, outgoing: 0 };
      t.incoming += 1;
      map.set(r.targetTableId, t);
    }
    return map;
  }, [props.schema.relationships]);

  const domainById = useMemo(
    () => new Map(props.schema.domains.map((d) => [d.id, d.name])),
    [props.schema.domains],
  );
  const nsById = useMemo(
    () => new Map(props.schema.namespaces.map((n) => [n.id, n.name])),
    [props.schema.namespaces],
  );

  const filteredRows = useMemo<CatalogRow[]>(() => {
    const q = search.trim().toLowerCase();
    return props.schema.tables
      .filter((t) => {
        if (
          domainFilter !== "__all__" &&
          (t.domainId ?? "__none__") !== domainFilter
        ) {
          return false;
        }
        if (
          namespaceFilter !== "__all__" &&
          t.namespaceId !== namespaceFilter
        ) {
          return false;
        }
        if (statusFilter === "issues" && !diagCounts.has(t.id)) return false;
        if (!q) return true;
        return (
          t.name.toLowerCase().includes(q) ||
          t.note.toLowerCase().includes(q) ||
          t.columns.some(
            (c) =>
              c.name.toLowerCase().includes(q) ||
              c.dataType.toLowerCase().includes(q),
          )
        );
      })
      .map((t) => {
        const diag = diagCounts.get(t.id);
        const rels = relCounts.get(t.id) ?? { incoming: 0, outgoing: 0 };
        const errorCount = diag?.errors ?? 0;
        const warningCount = diag?.warnings ?? 0;
        return {
          id: t.id,
          name: t.name,
          note: t.note,
          namespaceName: nsById.get(t.namespaceId) ?? "public",
          domainName: t.domainId ? (domainById.get(t.domainId) ?? "Domain") : null,
          columnCount: t.columns.length,
          outgoingCount: rels.outgoing,
          incomingCount: rels.incoming,
          totalRelations: rels.outgoing + rels.incoming,
          errorCount,
          warningCount,
          diagnosticSeverityRank: errorCount * 1000 + warningCount,
        };
      });
  }, [
    props.schema.tables,
    search,
    domainFilter,
    namespaceFilter,
    statusFilter,
    diagCounts,
    relCounts,
    nsById,
    domainById,
  ]);

  const { sortedData, sortConfig } = useTableSortableState<
    CatalogRow,
    CatalogSortKey
  >({
    data: filteredRows,
    sort,
    onSortChange: (nextSort) => {
      setSort(nextSort);
      setPage(1);
    },
    comparators: CATALOG_COMPARATORS,
  });

  const sortPlugin = useTableSortable<CatalogRow, CatalogSortKey>(sortConfig);

  const selectedRowPlugin = useMemo<TablePlugin<CatalogRow>>(
    () => ({
      rowModel: "flat",
      transformBodyRow(rowProps, item) {
        if (item.id !== props.selectedTableId) return rowProps;
        return {
          ...rowProps,
          htmlProps: {
            ...rowProps.htmlProps,
            "aria-selected": true,
            style: {
              ...rowProps.htmlProps.style,
              backgroundColor: "var(--color-background-muted)",
            },
          },
        };
      },
    }),
    [props.selectedTableId],
  );

  const totalItems = sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => paginateData(sortedData, currentPage, pageSize),
    [sortedData, currentPage, pageSize],
  );

  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem =
    totalItems === 0 ? 0 : Math.min(currentPage * pageSize, totalItems);

  const hasActiveFilters =
    search.trim().length > 0 ||
    domainFilter !== "__all__" ||
    namespaceFilter !== "__all__" ||
    statusFilter !== "all";

  const handleClearFilters = () => {
    setSearch("");
    setDomainFilter("__all__");
    setNamespaceFilter("__all__");
    setStatusFilter("all");
    setPage(1);
  };

  const columns = useMemo<TableColumn<CatalogRow>[]>(
    () => [
      {
        key: "name",
        header: "Table",
        sortable: true,
        width: proportional(2, { minWidth: 160 }),
        renderCell: (row) => (
          <Text size="sm" weight="semibold">
            {row.name}
          </Text>
        ),
      },
      {
        key: "namespaceName",
        header: "Namespace",
        sortable: true,
        width: proportional(0.9, { minWidth: 112 }),
        renderCell: (row) => (
          <Text size="sm" color="secondary">
            {row.namespaceName}
          </Text>
        ),
      },
      {
        key: "domainName",
        header: "Domain",
        sortable: true,
        width: proportional(1.2, { minWidth: 128 }),
        renderCell: (row) =>
          row.domainName ? (
            <Badge label={row.domainName} variant="neutral" />
          ) : (
            <Text size="sm" color="secondary">
              —
            </Text>
          ),
      },
      {
        key: "columnCount",
        header: "Columns",
        sortable: true,
        align: "end",
        width: pixel(116),
        renderCell: (row) => (
          <Text size="sm" hasTabularNumbers>
            {row.columnCount}
          </Text>
        ),
      },
      {
        key: "totalRelations",
        header: "Relations",
        sortable: true,
        width: proportional(1.1, { minWidth: 132 }),
        renderCell: (row) => (
          <Text size="sm" color="secondary" hasTabularNumbers textWrap="nowrap">
            {`${row.outgoingCount} out · ${row.incomingCount} in`}
          </Text>
        ),
      },
      {
        key: "diagnosticSeverityRank",
        header: "Diagnostics",
        sortable: true,
        width: proportional(1, { minWidth: 132 }),
        renderCell: (row) =>
          row.errorCount === 0 && row.warningCount === 0 ? (
            <Badge label="Clean" variant="success" />
          ) : (
            <HStack gap={1} align="center">
              {row.errorCount > 0 && (
                <Badge label={`${row.errorCount} err`} variant="error" />
              )}
              {row.warningCount > 0 && (
                <Badge label={`${row.warningCount} warn`} variant="warning" />
              )}
            </HStack>
          ),
      },
      {
        key: "actions",
        header: "Actions",
        align: "end",
        width: pixel(228),
        renderCell: (row) => (
          <HStack gap={1} justify="end" align="center" wrap="nowrap">
            <Button
              label="Inspect"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Eye} size="xsm" />}
              style={{ flexShrink: 0 }}
              onClick={() => props.onSelectTable(row.id)}
            />
            <Button
              label="Focus"
              tooltip="Focus table on canvas"
              size="sm"
              variant="ghost"
              icon={<Icon icon={Focus} size="xsm" />}
              style={{ flexShrink: 0 }}
              onClick={() => props.onFocusOnCanvas(row.id)}
            />
          </HStack>
        ),
      },
    ],
    [props.onSelectTable, props.onFocusOnCanvas],
  );

  const summaryText =
    totalPages > 1
      ? `Showing ${startItem}–${endItem} of ${totalItems} entities`
      : `Showing ${pageRows.length} of ${totalItems} entities`;

  return (
    <VStack gap={3} padding={4} style={{ minHeight: "100%" }}>
      <HStack gap={2} wrap="wrap" align="center" justify="between">
        <HStack gap={2} wrap="wrap" align="center">
          <TextInput
            label="Search catalog"
            isLabelHidden
            size="sm"
            width={260}
            startIcon={Search}
            hasClear
            placeholder={`Search ${props.schema.tables.length} tables, columns…`}
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <Selector
            label="Domain"
            isLabelHidden
            size="sm"
            value={domainFilter}
            onChange={(v) => {
              setDomainFilter(v ?? "__all__");
              setPage(1);
            }}
            options={[
              { value: "__all__", label: "All Domains" },
              { value: "__none__", label: "Unassigned" },
              ...props.schema.domains.map((d) => ({
                value: d.id,
                label: d.name,
              })),
            ]}
          />
          <Selector
            label="Namespace"
            isLabelHidden
            size="sm"
            value={namespaceFilter}
            onChange={(v) => {
              setNamespaceFilter(v ?? "__all__");
              setPage(1);
            }}
            options={[
              { value: "__all__", label: "All Namespaces" },
              ...props.schema.namespaces.map((n) => ({
                value: n.id,
                label: n.name,
              })),
            ]}
          />
          <Selector
            label="Diagnostics"
            isLabelHidden
            size="sm"
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter((v as "all" | "issues") ?? "all");
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Status" },
              { value: "issues", label: "With Diagnostics Only" },
            ]}
          />
          {hasActiveFilters && (
            <Button
              label="Clear filters"
              size="sm"
              variant="ghost"
              onClick={handleClearFilters}
            />
          )}
        </HStack>
        <Text size="sm" color="secondary" hasTabularNumbers textWrap="nowrap">
          {summaryText}
        </Text>
      </HStack>

      <Table<CatalogRow>
        data={pageRows}
        columns={columns}
        idKey="id"
        density="balanced"
        dividers="rows"
        hasHover
        rowIndexStart={startItem > 0 ? startItem : 1}
        rowCount={totalItems}
        plugins={{
          sort: sortPlugin,
          selectedRow: selectedRowPlugin,
        }}
        emptyState={
          <EmptyState
            isCompact
            title={
              hasActiveFilters
                ? "No matching entities"
                : "No tables in schema yet"
            }
            description={
              hasActiveFilters
                ? "Try adjusting your search query or filters to see more entities."
                : "Create a table from the catalog rail, import SQL/DBML, or ask the AI Agent to generate your schema."
            }
            actions={
              hasActiveFilters ? (
                <Button
                  label="Clear filters"
                  size="sm"
                  variant="secondary"
                  onClick={handleClearFilters}
                />
              ) : undefined
            }
          />
        }
      />

      {totalItems > 0 && (
        <Pagination
          page={currentPage}
          onChange={setPage}
          totalItems={totalItems}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
          variant="pages"
          size="sm"
          label="Catalog table pagination"
        />
      )}
    </VStack>
  );
}

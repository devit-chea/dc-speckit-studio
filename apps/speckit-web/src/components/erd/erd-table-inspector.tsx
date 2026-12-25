import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import {
  DropdownMenu,
  type DropdownMenuOption,
} from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import {
  Selector,
  type SelectorOptionType,
} from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSchemaDocument,
  ErdColumn,
  ErdDiagnostic,
  ErdTable,
  ReferentialAction,
  RelationshipCardinality,
  SchemaMutationOp,
} from "@speckit-studio/client/browser";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CircleSlash,
  Code2,
  Columns3,
  KeyRound,
  Link2,
  MoreHorizontal,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { dbmlLanguage } from "./dbml-language";

type ActiveInspectorCreator = "column" | "index" | "relationship" | null;

const CUSTOM_DATA_TYPE = "__custom__";

const DATA_TYPE_SECTIONS: SelectorOptionType[] = [
  {
    type: "section",
    title: "Text & Identity",
    options: [
      { value: "uuid", label: "uuid" },
      { value: "varchar", label: "varchar" },
      { value: "text", label: "text" },
      { value: "char", label: "char" },
    ],
  },
  {
    type: "section",
    title: "Numbers",
    options: [
      { value: "integer", label: "integer" },
      { value: "bigint", label: "bigint" },
      { value: "smallint", label: "smallint" },
      { value: "decimal", label: "decimal" },
      { value: "numeric", label: "numeric" },
      { value: "float", label: "float" },
    ],
  },
  {
    type: "section",
    title: "Boolean",
    options: [{ value: "boolean", label: "boolean" }],
  },
  {
    type: "section",
    title: "Date & Time",
    options: [
      { value: "timestamptz", label: "timestamptz" },
      { value: "timestamp", label: "timestamp" },
      { value: "date", label: "date" },
      { value: "time", label: "time" },
    ],
  },
  {
    type: "section",
    title: "Structured & Binary",
    options: [
      { value: "json", label: "json" },
      { value: "jsonb", label: "jsonb" },
      { value: "binary", label: "binary" },
    ],
  },
];

function formatColType(c: ErdColumn): string {
  if (c.precision !== null) {
    return c.scale !== null
      ? `${c.dataType}(${c.precision},${c.scale})`
      : `${c.dataType}(${c.precision})`;
  }
  if (c.length !== null) return `${c.dataType}(${c.length})`;
  return c.dataType;
}

function buildTableDdlPreview(
  table: ErdTable,
  schema: CanonicalSchemaDocument,
  mode: "sql" | "dbml",
): string {
  const ns =
    schema.namespaces.find((n) => n.id === table.namespaceId)?.name ?? "public";
  const prefix = ns === "public" ? "" : `${ns}.`;
  if (mode === "dbml") {
    const cols = table.columns.map((c) => {
      const attrs: string[] = [];
      if (c.isPrimaryKey) attrs.push("pk");
      if (!c.isNullable) attrs.push("not null");
      if (c.isUnique) attrs.push("unique");
      if (c.isAutoIncrement) attrs.push("increment");
      if (c.defaultValue) attrs.push(`default: \`${c.defaultValue}\``);
      if (c.note) attrs.push(`note: '${c.note.replace(/'/g, "\\'")}'`);
      return `  ${c.name} ${formatColType(c)}${attrs.length ? ` [${attrs.join(", ")}]` : ""}`;
    });
    const idxBlock =
      table.indexes.length > 0
        ? [
            "",
            "  indexes {",
            ...table.indexes.map((i) => {
              const names = i.columnIds.map(
                (id) => table.columns.find((c) => c.id === id)?.name ?? id,
              );
              return `    (${names.join(", ")}) [name: '${i.name}'${i.isUnique ? ", unique" : ""}]`;
            }),
            "  }",
          ]
        : [];
    return [`Table ${prefix}${table.name} {`, ...cols, ...idxBlock, "}"].join(
      "\n",
    );
  }

  const lines: string[] = [];
  for (const c of table.columns) {
    const parts = [`  ${c.name} ${formatColType(c)}`];
    if (!c.isNullable) parts.push("NOT NULL");
    if (c.isUnique && !c.isPrimaryKey) parts.push("UNIQUE");
    if (c.defaultValue) parts.push(`DEFAULT ${c.defaultValue}`);
    lines.push(parts.join(" "));
  }
  const pks = table.columns
    .filter((c) => c.isPrimaryKey)
    .sort((a, b) => (a.pkOrder ?? a.order) - (b.pkOrder ?? b.order));
  if (pks.length > 0) {
    lines.push(`  PRIMARY KEY (${pks.map((c) => c.name).join(", ")})`);
  }
  for (const c of table.constraints) {
    if (c.kind === "unique" && c.columnIds.length > 0) {
      const names = c.columnIds.map(
        (id) => table.columns.find((col) => col.id === id)?.name ?? id,
      );
      lines.push(`  CONSTRAINT ${c.name} UNIQUE (${names.join(", ")})`);
    } else if (c.kind === "check" && c.expression) {
      lines.push(`  CONSTRAINT ${c.name} CHECK (${c.expression})`);
    }
  }
  const out = [
    `CREATE TABLE ${prefix}${table.name} (\n${lines.join(",\n")}\n);`,
  ];
  for (const i of table.indexes) {
    const names = i.columnIds.map(
      (id) => table.columns.find((col) => col.id === id)?.name ?? id,
    );
    out.push(
      `CREATE ${i.isUnique ? "UNIQUE " : ""}INDEX ${i.name} ON ${prefix}${table.name} (${names.join(", ")});`,
    );
  }
  return out.join("\n");
}

function resolveColumnNames(table: ErdTable | undefined, ids: string[]): string {
  if (!table) return ids.join(", ");
  return ids
    .map((id) => table.columns.find((c) => c.id === id)?.name ?? id)
    .join(", ");
}

export interface ErdTableInspectorProps {
  schema: CanonicalSchemaDocument;
  table: ErdTable | null;
  diagnostics: ErdDiagnostic[];
  isReadonly: boolean;
  onApplyOps: (ops: SchemaMutationOp[], label: string) => Promise<boolean>;
  onSelectTable: (tableId: string) => void;
}

export function ErdTableInspector(props: ErdTableInspectorProps) {
  const { table, schema, isReadonly } = props;
  const [tableName, setTableName] = useState("");
  const [tableNote, setTableNote] = useState("");
  const [activeCreator, setActiveCreator] =
    useState<ActiveInspectorCreator>(null);
  const [newColName, setNewColName] = useState("");
  const [newColType, setNewColType] = useState("varchar");
  const [customColType, setCustomColType] = useState("");
  const [newColPk, setNewColPk] = useState(false);
  const [newColNullable, setNewColNullable] = useState(true);
  const [newIdxName, setNewIdxName] = useState("");
  const [newIdxColId, setNewIdxColId] = useState<string>("");
  const [newIdxUnique, setNewIdxUnique] = useState(false);
  const [newRelSrcCol, setNewRelSrcCol] = useState<string>("");
  const [newRelTargetTable, setNewRelTargetTable] = useState<string>("");
  const [newRelTargetCol, setNewRelTargetCol] = useState<string>("");
  const [newRelCard, setNewRelCard] = useState<RelationshipCardinality>("1:N");
  const [newRelOnDelete, setNewRelOnDelete] =
    useState<ReferentialAction>("RESTRICT");
  const [previewMode, setPreviewMode] = useState<"sql" | "dbml">("sql");

  useEffect(() => {
    if (table) {
      setTableName(table.name);
      setTableNote(table.note);
      setNewIdxColId(table.columns[0]?.id ?? "");
      setNewRelSrcCol(table.columns[0]?.id ?? "");
    }
    setActiveCreator(null);
  }, [table?.id, table?.name, table?.note]);

  const targetTableObj = useMemo(
    () => schema.tables.find((t) => t.id === newRelTargetTable) ?? null,
    [schema.tables, newRelTargetTable],
  );

  useEffect(() => {
    if (targetTableObj) {
      const pk =
        targetTableObj.columns.find((c) => c.isPrimaryKey) ??
        targetTableObj.columns[0];
      setNewRelTargetCol(pk?.id ?? "");
    } else {
      setNewRelTargetCol("");
    }
  }, [targetTableObj?.id]);

  const dataTypeOptions = useMemo<SelectorOptionType[]>(
    () => [
      ...DATA_TYPE_SECTIONS,
      ...(schema.enums.length > 0
        ? [
            {
              type: "section" as const,
              title: "Schema Enums",
              options: schema.enums.map((e) => ({
                value: e.name,
                label: e.name,
              })),
            },
          ]
        : []),
      { type: "divider" },
      { value: CUSTOM_DATA_TYPE, label: "Custom type…" },
    ],
    [schema.enums],
  );

  const resolvedColType =
    newColType === CUSTOM_DATA_TYPE ? customColType.trim() : newColType.trim();

  if (!table) {
    return (
      <Section variant="transparent" padding={6}>
        <EmptyState
          isCompact
          icon={<Icon icon={Table2} size="lg" color="secondary" />}
          title="Detail View"
          description="Select any table from the left catalog, global search, or diagram canvas to inspect and edit its columns, keys, indexes, constraints, relationships, and portable DDL/DBML preview."
        />
      </Section>
    );
  }

  const tableDiags = props.diagnostics.filter((d) => d.tableId === table.id);
  const outgoing = schema.relationships.filter(
    (r) => r.sourceTableId === table.id,
  );
  const incoming = schema.relationships.filter(
    (r) => r.targetTableId === table.id,
  );
  const fkColumnIds = new Set(outgoing.flatMap((r) => r.sourceColumnIds));
  const previewCode = buildTableDdlPreview(table, schema, previewMode);

  const toggleCreator = (kind: Exclude<ActiveInspectorCreator, null>) => {
    setActiveCreator((cur) => (cur === kind ? null : kind));
  };

  const commitTableMeta = async () => {
    if (isReadonly || !tableName.trim()) return;
    if (tableName.trim() === table.name && tableNote === table.note) return;
    await props.onApplyOps(
      [
        {
          op: "update_table",
          id: table.id,
          name: tableName.trim(),
          note: tableNote,
        },
      ],
      `Update table ${table.name}`,
    );
  };

  const handleAddColumn = async () => {
    if (isReadonly || !newColName.trim() || !resolvedColType) return;
    const ok = await props.onApplyOps(
      [
        {
          op: "add_column",
          tableId: table.id,
          column: {
            name: newColName.trim(),
            dataType: resolvedColType,
            isPrimaryKey: newColPk,
            isNullable: newColPk ? false : newColNullable,
          },
        },
      ],
      `Add column ${table.name}.${newColName.trim()}`,
    );
    if (ok) {
      setNewColName("");
      setCustomColType("");
      setNewColPk(false);
      setNewColNullable(true);
      setActiveCreator(null);
    }
  };

  const handleAddIndex = async () => {
    if (isReadonly || !newIdxName.trim() || !newIdxColId) return;
    const ok = await props.onApplyOps(
      [
        {
          op: "create_index",
          tableId: table.id,
          name: newIdxName.trim(),
          columnIds: [newIdxColId],
          isUnique: newIdxUnique,
        },
      ],
      `Add index ${newIdxName.trim()}`,
    );
    if (ok) {
      setNewIdxName("");
      setNewIdxUnique(false);
      setActiveCreator(null);
    }
  };

  const handleAddRelationship = async () => {
    if (isReadonly || !newRelSrcCol || !newRelTargetTable || !newRelTargetCol) {
      return;
    }
    const ok = await props.onApplyOps(
      [
        {
          op: "create_relationship",
          sourceTableId: table.id,
          sourceColumnIds: [newRelSrcCol],
          targetTableId: newRelTargetTable,
          targetColumnIds: [newRelTargetCol],
          cardinality: newRelCard,
          onDelete: newRelOnDelete,
        },
      ],
      `Link ${table.name} -> ${targetTableObj?.name ?? newRelTargetTable}`,
    );
    if (ok) {
      setNewRelTargetTable("");
      setActiveCreator(null);
    }
  };

  return (
    <VStack gap={0}>
      {/* Header & Table Metadata */}
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <VStack gap={3}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={2} align="center">
              <Icon icon={Table2} size="sm" color="secondary" />
              <Heading level={4}>{table.name}</Heading>
            </HStack>
            {!isReadonly && (
              <IconButton
                label={`Delete table ${table.name}`}
                tooltip="Delete table"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Trash2} size="sm" />}
                onClick={() =>
                  void props.onApplyOps(
                    [{ op: "delete_table", id: table.id }],
                    `Delete table ${table.name}`,
                  )
                }
              />
            )}
          </HStack>

          {tableDiags.length > 0 && (
            <VStack gap={1.5}>
              {tableDiags.map((d) => (
                <Banner
                  key={d.id}
                  status={d.severity === "error" ? "error" : "warning"}
                  title={d.code}
                  description={d.message}
                />
              ))}
            </VStack>
          )}

          <VStack gap={2}>
            <TextInput
              label="Table name"
              size="sm"
              width="100%"
              value={tableName}
              isDisabled={isReadonly}
              onChange={setTableName}
              onBlur={() => void commitTableMeta()}
            />
            <Grid columns={2} gap={2}>
              <Selector
                label="Namespace"
                size="sm"
                width="100%"
                value={table.namespaceId}
                isDisabled={isReadonly}
                onChange={(nsId) => {
                  if (nsId && nsId !== table.namespaceId) {
                    void props.onApplyOps(
                      [{ op: "update_table", id: table.id, namespaceId: nsId }],
                      `Move ${table.name} namespace`,
                    );
                  }
                }}
                options={schema.namespaces.map((n) => ({
                  value: n.id,
                  label: n.name,
                }))}
              />
              <Selector
                label="Domain"
                size="sm"
                width="100%"
                value={table.domainId ?? "__none__"}
                isDisabled={isReadonly}
                onChange={(domId) => {
                  const next = domId === "__none__" ? null : domId;
                  if (next !== table.domainId) {
                    void props.onApplyOps(
                      [{ op: "update_table", id: table.id, domainId: next }],
                      `Assign ${table.name} domain`,
                    );
                  }
                }}
                options={[
                  { value: "__none__", label: "Unassigned" },
                  ...schema.domains.map((d) => ({
                    value: d.id,
                    label: d.name,
                  })),
                ]}
              />
            </Grid>
            <TextArea
              label="Notes"
              size="sm"
              rows={2}
              placeholder="Add table documentation…"
              value={tableNote}
              isDisabled={isReadonly}
              onChange={setTableNote}
              onBlur={() => void commitTableMeta()}
            />
          </VStack>
        </VStack>
      </Section>

      <Divider />

      {/* Columns */}
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={Columns3} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Columns
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {table.columns.length}
              </Text>
            </HStack>
            {!isReadonly && (
              <IconButton
                label={
                  activeCreator === "column"
                    ? "Cancel add column"
                    : "Add column"
                }
                tooltip={activeCreator === "column" ? "Cancel" : "Add column"}
                size="sm"
                variant="ghost"
                icon={
                  <Icon
                    icon={activeCreator === "column" ? X : Plus}
                    size="sm"
                  />
                }
                onClick={() => toggleCreator("column")}
              />
            )}
          </HStack>

          {!isReadonly && activeCreator === "column" && (
            <Card padding={3}>
              <VStack gap={2}>
                <Grid columns={2} gap={2}>
                  <TextInput
                    label="Column name"
                    size="sm"
                    width="100%"
                    placeholder="column_name"
                    hasAutoFocus
                    value={newColName}
                    onChange={setNewColName}
                    onEnter={() => void handleAddColumn()}
                  />
                  <Selector
                    label="Data type"
                    size="sm"
                    width="100%"
                    hasSearch
                    searchPlaceholder="Search data types…"
                    value={newColType}
                    onChange={(v) => setNewColType(v ?? "varchar")}
                    options={dataTypeOptions}
                  />
                </Grid>
                {newColType === CUSTOM_DATA_TYPE && (
                  <TextInput
                    label="Custom data type"
                    size="sm"
                    width="100%"
                    placeholder="e.g. varchar(255), inet, bytea"
                    hasAutoFocus
                    value={customColType}
                    onChange={setCustomColType}
                    onEnter={() => void handleAddColumn()}
                  />
                )}
                <HStack gap={4} align="center">
                  <CheckboxInput
                    label="Primary key"
                    size="sm"
                    value={newColPk}
                    onChange={setNewColPk}
                  />
                  <CheckboxInput
                    label="Nullable"
                    size="sm"
                    value={newColPk ? false : newColNullable}
                    isDisabled={newColPk}
                    onChange={setNewColNullable}
                  />
                </HStack>
                <HStack gap={1.5} justify="end">
                  <Button
                    label="Cancel"
                    size="sm"
                    variant="ghost"
                    onClick={() => setActiveCreator(null)}
                  />
                  <Button
                    label="Add Column"
                    size="sm"
                    variant="primary"
                    isDisabled={!newColName.trim() || !resolvedColType}
                    onClick={() => void handleAddColumn()}
                  />
                </HStack>
              </VStack>
            </Card>
          )}

          {table.columns.length === 0 ? (
            <Text size="sm" color="secondary">
              No columns yet.
            </Text>
          ) : (
            <List density="compact" hasDividers edge="outset">
              {table.columns.map((col) => {
                const isFk = fkColumnIds.has(col.id);
                const colMenuItems: DropdownMenuOption[] = [
                  {
                    label: col.isPrimaryKey
                      ? "Remove Primary Key"
                      : "Set as Primary Key",
                    icon: <Icon icon={KeyRound} size="sm" />,
                    onClick: () =>
                      void props.onApplyOps(
                        [
                          {
                            op: "update_column",
                            tableId: table.id,
                            columnId: col.id,
                            patch: {
                              isPrimaryKey: !col.isPrimaryKey,
                              ...(!col.isPrimaryKey
                                ? { isNullable: false }
                                : {}),
                            },
                          },
                        ],
                        `Toggle PK on ${table.name}.${col.name}`,
                      ),
                  },
                  {
                    label: col.isNullable ? "Set Not Null" : "Allow Null",
                    icon: (
                      <Icon
                        icon={col.isNullable ? CircleSlash : Check}
                        size="sm"
                      />
                    ),
                    isDisabled: col.isPrimaryKey,
                    onClick: () =>
                      void props.onApplyOps(
                        [
                          {
                            op: "update_column",
                            tableId: table.id,
                            columnId: col.id,
                            patch: { isNullable: !col.isNullable },
                          },
                        ],
                        `Toggle nullability on ${table.name}.${col.name}`,
                      ),
                  },
                  {
                    label: col.isUnique ? "Remove Unique" : "Set Unique",
                    icon: <Icon icon={Sparkles} size="sm" />,
                    isDisabled: col.isPrimaryKey,
                    onClick: () =>
                      void props.onApplyOps(
                        [
                          {
                            op: "update_column",
                            tableId: table.id,
                            columnId: col.id,
                            patch: { isUnique: !col.isUnique },
                          },
                        ],
                        `Toggle unique on ${table.name}.${col.name}`,
                      ),
                  },
                  { type: "divider" },
                  {
                    label: "Delete column",
                    variant: "destructive",
                    icon: <Icon icon={Trash2} size="sm" />,
                    onClick: () =>
                      void props.onApplyOps(
                        [
                          {
                            op: "delete_column",
                            tableId: table.id,
                            columnId: col.id,
                          },
                        ],
                        `Delete column ${table.name}.${col.name}`,
                      ),
                  },
                ];

                const detailParts = [
                  formatColType(col),
                  col.isNullable ? "NULL" : "NOT NULL",
                  ...(col.defaultValue ? [`default ${col.defaultValue}`] : []),
                ];

                return (
                  <ListItem
                    key={col.id}
                    itemKey={col.id}
                    startContent={
                      <Icon
                        icon={
                          col.isPrimaryKey
                            ? KeyRound
                            : isFk
                              ? Link2
                              : Columns3
                        }
                        size="sm"
                        color={col.isPrimaryKey ? "accent" : "secondary"}
                      />
                    }
                    label={
                      <HStack gap={1.5} align="center">
                        <Text
                          size="sm"
                          weight={col.isPrimaryKey ? "semibold" : "medium"}
                          maxLines={1}
                        >
                          {col.name}
                        </Text>
                        {col.isPrimaryKey && (
                          <Badge label="PK" variant="info" />
                        )}
                        {isFk && <Badge label="FK" variant="neutral" />}
                        {col.isUnique && !col.isPrimaryKey && (
                          <Badge label="UQ" variant="neutral" />
                        )}
                      </HStack>
                    }
                    description={
                      <Text
                        type="supporting"
                        size="xsm"
                        color="secondary"
                        maxLines={1}
                      >
                        {detailParts.join(" · ")}
                      </Text>
                    }
                    endContent={
                      !isReadonly ? (
                        <DropdownMenu
                          items={colMenuItems}
                          hasChevron={false}
                          alignment="end"
                          button={{
                            label: `Actions for column ${col.name}`,
                            isIconOnly: true,
                            size: "sm",
                            variant: "ghost",
                            icon: <Icon icon={MoreHorizontal} size="xsm" />,
                          }}
                        />
                      ) : undefined
                    }
                  />
                );
              })}
            </List>
          )}
        </VStack>
      </Section>

      <Divider />

      {/* Indexes */}
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={KeyRound} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Indexes
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {table.indexes.length}
              </Text>
            </HStack>
            {!isReadonly && table.columns.length > 0 && (
              <IconButton
                label={
                  activeCreator === "index" ? "Cancel add index" : "Add index"
                }
                tooltip={activeCreator === "index" ? "Cancel" : "Add index"}
                size="sm"
                variant="ghost"
                icon={
                  <Icon
                    icon={activeCreator === "index" ? X : Plus}
                    size="sm"
                  />
                }
                onClick={() => toggleCreator("index")}
              />
            )}
          </HStack>

          {!isReadonly && activeCreator === "index" && (
            <Card padding={3}>
              <VStack gap={2}>
                <TextInput
                  label="Index name"
                  size="sm"
                  width="100%"
                  placeholder={`idx_${table.name}_col`}
                  hasAutoFocus
                  value={newIdxName}
                  onChange={setNewIdxName}
                  onEnter={() => void handleAddIndex()}
                />
                <Selector
                  label="Column"
                  size="sm"
                  width="100%"
                  value={newIdxColId}
                  onChange={(v) => setNewIdxColId(v ?? "")}
                  options={table.columns.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
                <HStack justify="between" align="center" gap={2}>
                  <CheckboxInput
                    label="Unique"
                    size="sm"
                    value={newIdxUnique}
                    onChange={setNewIdxUnique}
                  />
                  <HStack gap={1.5}>
                    <Button
                      label="Cancel"
                      size="sm"
                      variant="ghost"
                      onClick={() => setActiveCreator(null)}
                    />
                    <Button
                      label="Add Index"
                      size="sm"
                      variant="primary"
                      isDisabled={!newIdxName.trim() || !newIdxColId}
                      onClick={() => void handleAddIndex()}
                    />
                  </HStack>
                </HStack>
              </VStack>
            </Card>
          )}

          {table.indexes.length === 0 ? (
            activeCreator !== "index" && (
              <Text size="sm" color="secondary">
                No indexes defined.
              </Text>
            )
          ) : (
            <List density="compact" hasDividers edge="outset">
              {table.indexes.map((idx) => (
                <ListItem
                  key={idx.id}
                  itemKey={idx.id}
                  label={
                    <Text size="sm" weight="medium" maxLines={1}>
                      {idx.name}
                    </Text>
                  }
                  description={
                    <Text
                      type="supporting"
                      size="xsm"
                      color="secondary"
                      maxLines={1}
                    >
                      {`(${resolveColumnNames(table, idx.columnIds)})`}
                    </Text>
                  }
                  endContent={
                    <HStack gap={1} align="center">
                      <Badge
                        label={idx.isUnique ? "UNIQUE" : "INDEX"}
                        variant={idx.isUnique ? "info" : "neutral"}
                      />
                      {!isReadonly && (
                        <IconButton
                          label={`Delete index ${idx.name}`}
                          tooltip="Delete index"
                          size="sm"
                          variant="ghost"
                          icon={<Icon icon={Trash2} size="xsm" />}
                          onClick={() =>
                            void props.onApplyOps(
                              [
                                {
                                  op: "delete_index",
                                  tableId: table.id,
                                  indexId: idx.id,
                                },
                              ],
                              `Delete index ${idx.name}`,
                            )
                          }
                        />
                      )}
                    </HStack>
                  }
                />
              ))}
            </List>
          )}
        </VStack>
      </Section>

      <Divider />

      {/* Relationships */}
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={Link2} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Relationships
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {`${outgoing.length} out · ${incoming.length} in`}
              </Text>
            </HStack>
            {!isReadonly &&
              table.columns.length > 0 &&
              schema.tables.length > 0 && (
                <IconButton
                  label={
                    activeCreator === "relationship"
                      ? "Cancel add relationship"
                      : "Add relationship"
                  }
                  tooltip={
                    activeCreator === "relationship"
                      ? "Cancel"
                      : "Add relationship"
                  }
                  size="sm"
                  variant="ghost"
                  icon={
                    <Icon
                      icon={activeCreator === "relationship" ? X : Plus}
                      size="sm"
                    />
                  }
                  onClick={() => toggleCreator("relationship")}
                />
              )}
          </HStack>

          {!isReadonly && activeCreator === "relationship" && (
            <Card padding={3}>
              <VStack gap={2}>
                <Grid columns={2} gap={2}>
                  <Selector
                    label="From column"
                    size="sm"
                    width="100%"
                    value={newRelSrcCol}
                    onChange={(v) => setNewRelSrcCol(v ?? "")}
                    options={table.columns.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                  <Selector
                    label="To table"
                    size="sm"
                    width="100%"
                    hasSearch
                    placeholder="Select table…"
                    value={newRelTargetTable || undefined}
                    onChange={(v) => setNewRelTargetTable(v ?? "")}
                    options={schema.tables.map((t) => ({
                      value: t.id,
                      label: t.name,
                    }))}
                  />
                </Grid>
                {targetTableObj && (
                  <Selector
                    label="To column"
                    size="sm"
                    width="100%"
                    value={newRelTargetCol}
                    onChange={(v) => setNewRelTargetCol(v ?? "")}
                    options={targetTableObj.columns.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                )}
                <Grid columns={2} gap={2}>
                  <Selector
                    label="Cardinality"
                    size="sm"
                    width="100%"
                    value={newRelCard}
                    onChange={(v) =>
                      setNewRelCard((v as RelationshipCardinality) ?? "1:N")
                    }
                    options={[
                      { value: "1:1", label: "1:1" },
                      { value: "1:N", label: "1:N" },
                      { value: "0..1:N", label: "0..1:N" },
                      { value: "M:N", label: "M:N" },
                    ]}
                  />
                  <Selector
                    label="On Delete"
                    size="sm"
                    width="100%"
                    value={newRelOnDelete}
                    onChange={(v) =>
                      setNewRelOnDelete((v as ReferentialAction) ?? "RESTRICT")
                    }
                    options={[
                      { value: "NO ACTION", label: "NO ACTION" },
                      { value: "RESTRICT", label: "RESTRICT" },
                      { value: "CASCADE", label: "CASCADE" },
                      { value: "SET NULL", label: "SET NULL" },
                      { value: "SET DEFAULT", label: "SET DEFAULT" },
                    ]}
                  />
                </Grid>
                <HStack gap={1.5} justify="end">
                  <Button
                    label="Cancel"
                    size="sm"
                    variant="ghost"
                    onClick={() => setActiveCreator(null)}
                  />
                  <Button
                    label="Add Link"
                    size="sm"
                    variant="primary"
                    isDisabled={
                      !newRelSrcCol || !newRelTargetTable || !newRelTargetCol
                    }
                    onClick={() => void handleAddRelationship()}
                  />
                </HStack>
              </VStack>
            </Card>
          )}

          {outgoing.length === 0 && incoming.length === 0 ? (
            activeCreator !== "relationship" && (
              <Text size="sm" color="secondary">
                No relationships linked.
              </Text>
            )
          ) : (
            <List density="compact" hasDividers edge="outset">
              {outgoing.map((r) => {
                const target = schema.tables.find(
                  (t) => t.id === r.targetTableId,
                );
                const srcCols = resolveColumnNames(table, r.sourceColumnIds);
                const tgtCols = resolveColumnNames(target, r.targetColumnIds);
                return (
                  <ListItem
                    key={r.id}
                    itemKey={r.id}
                    startContent={
                      <Icon icon={ArrowUpRight} size="sm" color="accent" />
                    }
                    label={
                      <Text size="sm" weight="medium" maxLines={1}>
                        {`${target?.name ?? r.targetTableId} (${r.cardinality})`}
                      </Text>
                    }
                    description={
                      <Text
                        type="supporting"
                        size="xsm"
                        color="secondary"
                        maxLines={1}
                      >
                        {`${srcCols} → ${tgtCols}`}
                      </Text>
                    }
                    endContent={
                      <HStack
                        gap={1}
                        align="center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Badge label={r.onDelete} variant="neutral" />
                        {!isReadonly && (
                          <IconButton
                            label={`Delete relationship ${r.name}`}
                            tooltip="Delete relationship"
                            size="sm"
                            variant="ghost"
                            icon={<Icon icon={Trash2} size="xsm" />}
                            onClick={() =>
                              void props.onApplyOps(
                                [{ op: "delete_relationship", id: r.id }],
                                `Delete relationship ${r.name}`,
                              )
                            }
                          />
                        )}
                      </HStack>
                    }
                    onClick={() => props.onSelectTable(r.targetTableId)}
                  />
                );
              })}
              {incoming.map((r) => {
                const source = schema.tables.find(
                  (t) => t.id === r.sourceTableId,
                );
                const srcCols = resolveColumnNames(source, r.sourceColumnIds);
                const tgtCols = resolveColumnNames(table, r.targetColumnIds);
                return (
                  <ListItem
                    key={r.id}
                    itemKey={r.id}
                    startContent={
                      <Icon icon={ArrowDownLeft} size="sm" color="secondary" />
                    }
                    label={
                      <Text size="sm" weight="medium" maxLines={1}>
                        {`${source?.name ?? r.sourceTableId} (${r.cardinality})`}
                      </Text>
                    }
                    description={
                      <Text
                        type="supporting"
                        size="xsm"
                        color="secondary"
                        maxLines={1}
                      >
                        {`${srcCols} → ${tgtCols}`}
                      </Text>
                    }
                    endContent={<Badge label="IN" variant="neutral" />}
                    onClick={() => props.onSelectTable(r.sourceTableId)}
                  />
                );
              })}
            </List>
          )}
        </VStack>
      </Section>

      <Divider />

      {/* Live Portable DDL / DBML Preview */}
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1.5} align="center">
              <Icon icon={Code2} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Schema Definition
              </Text>
            </HStack>
            <SegmentedControl
              label="Preview format"
              size="sm"
              value={previewMode}
              onChange={(v) => setPreviewMode(v as "sql" | "dbml")}
            >
              <SegmentedControlItem value="sql" label="SQL" />
              <SegmentedControlItem value="dbml" label="DBML" />
            </SegmentedControl>
          </HStack>
          <CodeBlock
            code={previewCode}
            language={previewMode === "sql" ? "sql" : dbmlLanguage}
            size="sm"
            width="100%"
          />
        </VStack>
      </Section>
    </VStack>
  );
}

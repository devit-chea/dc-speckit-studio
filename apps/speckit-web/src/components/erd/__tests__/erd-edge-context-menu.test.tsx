import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ContextMenuItemData, ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import { Theme } from "@astryxdesign/core/theme";
import type {
  CanonicalSchemaDocument,
  ErdRelationship,
  ErdTable,
  SubDiagramDocument,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdCanvas } from "../erd-canvas";
import { buildErdEdgeContextMenuItems, formatErdRelationshipMenuTitle } from "../erd-edge-context-menu";

const now = "2026-12-16T00:00:00.000Z";

function isSection(
  opt: ContextMenuOption,
): opt is { type: "section"; title?: string; items: ContextMenuItemData[] } {
  return "type" in opt && opt.type === "section";
}

function isActionItem(opt: ContextMenuOption): opt is ContextMenuItemData {
  return !("type" in opt);
}

const ordersTable: ErdTable = {
  id: "tbl_orders",
  namespaceId: "ns_public",
  domainId: null,
  name: "orders",
  note: "",
  tags: [],
  columns: [
    {
      id: "col_order_id",
      name: "id",
      dataType: "uuid",
      length: null,
      precision: null,
      scale: null,
      isPrimaryKey: true,
      pkOrder: 1,
      isNullable: false,
      isUnique: true,
      isAutoIncrement: false,
      defaultValue: null,
      note: "",
      order: 0,
    },
    {
      id: "col_entity_12_id",
      name: "entity_12_id",
      dataType: "uuid",
      length: null,
      precision: null,
      scale: null,
      isPrimaryKey: false,
      pkOrder: null,
      isNullable: false,
      isUnique: false,
      isAutoIncrement: false,
      defaultValue: null,
      note: "",
      order: 1,
    },
  ],
  indexes: [],
  constraints: [],
  createdAt: now,
  updatedAt: now,
};

const entity12Table: ErdTable = {
  id: "tbl_entity_12",
  namespaceId: "ns_public",
  domainId: null,
  name: "entity_12",
  note: "",
  tags: [],
  columns: [
    {
      id: "col_entity_pk",
      name: "id",
      dataType: "uuid",
      length: null,
      precision: null,
      scale: null,
      isPrimaryKey: true,
      pkOrder: 1,
      isNullable: false,
      isUnique: true,
      isAutoIncrement: false,
      defaultValue: null,
      note: "",
      order: 0,
    },
  ],
  indexes: [],
  constraints: [],
  createdAt: now,
  updatedAt: now,
};

const sampleRelationship: ErdRelationship = {
  id: "rel_orders_entity12",
  name: "fk_orders_entity_12",
  sourceTableId: ordersTable.id,
  sourceColumnIds: ["col_entity_12_id"],
  targetTableId: entity12Table.id,
  targetColumnIds: ["col_entity_pk"],
  cardinality: "1:N",
  isIdentifying: false,
  onDelete: "RESTRICT",
  onUpdate: "NO ACTION",
  note: "",
  createdAt: now,
  updatedAt: now,
};

describe("ERD line connector ContextMenu", () => {
  it("should format the relationship menu title from column names with name and table fallbacks", () => {
    expect(formatErdRelationshipMenuTitle(sampleRelationship, ordersTable, entity12Table)).toBe(
      "entity_12_id → id",
    );

    expect(
      formatErdRelationshipMenuTitle(
        { ...sampleRelationship, sourceColumnIds: ["missing_col"] },
        ordersTable,
        entity12Table,
      ),
    ).toBe("fk_orders_entity_12");

    expect(
      formatErdRelationshipMenuTitle(
        { ...sampleRelationship, name: "   ", sourceColumnIds: ["missing_col"] },
        ordersTable,
        entity12Table,
      ),
    ).toBe("orders → entity_12");
  });

  it("should include Remove, Cardinality, On Delete, and table inspection actions when editable", () => {
    const onInspectTable = vi.fn();
    const onChangeCardinality = vi.fn();
    const onChangeOnDelete = vi.fn();
    const onRemove = vi.fn();

    const items = buildErdEdgeContextMenuItems({
      relationship: sampleRelationship,
      sourceTable: ordersTable,
      targetTable: entity12Table,
      isReadonly: false,
      onInspectTable,
      onChangeCardinality,
      onChangeOnDelete,
      onRemove,
    });

    const section = items.find(isSection);
    expect(section?.title).toBe("entity_12_id → id");
    expect(section?.items.map((item) => item.label)).toEqual(["Inspect orders", "Inspect entity_12"]);

    section?.items[0]?.onClick?.({} as never);
    section?.items[1]?.onClick?.({} as never);
    expect(onInspectTable).toHaveBeenNthCalledWith(1, ordersTable.id);
    expect(onInspectTable).toHaveBeenNthCalledWith(2, entity12Table.id);

    const actionItems = items.filter(isActionItem);
    const cardinalityMenu = actionItems.find((item) => item.label === "Cardinality (1:N)");
    const cardinalityItems = (cardinalityMenu?.items ?? []).filter(isActionItem);
    expect(cardinalityItems.map((item) => item.label)).toEqual(["1:1", "1:N", "0..1:N", "M:N"]);
    expect(cardinalityItems.find((item) => item.label === "1:N")?.isDisabled).toBe(true);
    cardinalityItems.find((item) => item.label === "1:1")?.onClick?.({} as never);
    expect(onChangeCardinality).toHaveBeenCalledWith(sampleRelationship, "1:1");

    const onDeleteMenu = actionItems.find((item) => item.label === "On Delete (RESTRICT)");
    const onDeleteItems = (onDeleteMenu?.items ?? []).filter(isActionItem);
    expect(onDeleteItems.find((item) => item.label === "RESTRICT")?.isDisabled).toBe(true);
    onDeleteItems.find((item) => item.label === "CASCADE")?.onClick?.({} as never);
    expect(onChangeOnDelete).toHaveBeenCalledWith(sampleRelationship, "CASCADE");

    const removeItem = actionItems.find((item) => item.label === "Remove");
    expect(removeItem).toBeDefined();
    expect(removeItem?.variant).toBe("destructive");
    removeItem?.onClick?.({} as never);
    expect(onRemove).toHaveBeenCalledWith(sampleRelationship);
  });

  it("should omit mutating actions in readonly mode and deduplicate self-referencing inspection entries", () => {
    const selfRel: ErdRelationship = {
      ...sampleRelationship,
      targetTableId: ordersTable.id,
      targetColumnIds: ["col_order_id"],
    };

    const items = buildErdEdgeContextMenuItems({
      relationship: selfRel,
      sourceTable: ordersTable,
      targetTable: ordersTable,
      isReadonly: true,
      onInspectTable: vi.fn(),
      onChangeCardinality: vi.fn(),
      onChangeOnDelete: vi.fn(),
      onRemove: vi.fn(),
    });

    const section = items.find(isSection);
    expect(section?.items.map((item) => item.label)).toEqual(["Inspect orders"]);
    const actionItems = items.filter(isActionItem);
    expect(actionItems.find((item) => item.label === "Remove")).toBeUndefined();
    expect(items).toHaveLength(1);
  });

  it("should render ErdCanvas with the Astryx ContextMenu viewport wrapper", () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "proj_ctx",
      revision: 1,
      namespaces: [{ id: "ns_public", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [],
      enums: [],
      tables: [ordersTable, entity12Table],
      relationships: [sampleRelationship],
      createdAt: now,
      updatedAt: now,
    };

    const diagram: SubDiagramDocument = {
      id: "diag_ctx",
      projectId: "proj_ctx",
      name: "Main",
      description: "",
      mode: "all",
      domainIds: [],
      density: "full",
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        { tableId: ordersTable.id, x: 40, y: 60 },
        { tableId: entity12Table.id, x: 420, y: 60 },
      ],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      createdAt: now,
      updatedAt: now,
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCanvas
          schema={schema}
          diagram={diagram}
          diagnostics={[]}
          selectedTableId={null}
          focusHops={0}
          isReadonly={false}
          colorMode="dark"
          onSelectTable={vi.fn()}
          onChangeFocusHops={vi.fn()}
          onSaveDiagram={vi.fn().mockResolvedValue(undefined)}
          onApplySchemaOps={vi.fn().mockResolvedValue(true)}
        />
      </Theme>,
    );

    expect(html).toContain('data-erd-viewport="true"');
    expect(html).toContain("sk-diagram-context-menu-host");
    expect(html).toContain('data-canvas-graph="true"');
    expect(html).not.toContain("contain:layout style paint");
  });

  it("should exclude [popover] elements from the ContextMenu viewport flex-fill CSS rule", () => {
    const stylesCss = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(stylesCss).toContain(".sk-diagram-context-menu-host > div:not([popover])");
    expect(stylesCss).not.toMatch(/\.sk-diagram-context-menu-host\s*>\s*div\s*\{/);
  });
});

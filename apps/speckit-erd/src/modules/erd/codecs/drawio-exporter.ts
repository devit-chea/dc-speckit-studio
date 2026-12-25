import type {
  CanonicalSchemaDocument,
  ErdColumn,
  RelationshipCardinality,
  SubDiagramDocument,
} from "../erd.types.js";

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtType(col: ErdColumn): string {
  if (col.precision !== null && col.precision !== undefined) {
    return col.scale !== null && col.scale !== undefined
      ? `${col.dataType}(${col.precision},${col.scale})`
      : `${col.dataType}(${col.precision})`;
  }
  if (col.length !== null && col.length !== undefined) {
    return `${col.dataType}(${col.length})`;
  }
  return col.dataType;
}

function drawioCrowFootArrows(cardinality: RelationshipCardinality): { startArrow: string; endArrow: string } {
  switch (cardinality) {
    case "1:1":
      return { startArrow: "ERone", endArrow: "ERone" };
    case "0..1:N":
      return { startArrow: "ERzeroToMany", endArrow: "ERzeroToOne" };
    case "M:N":
      return { startArrow: "ERmany", endArrow: "ERmany" };
    case "1:N":
    default:
      return { startArrow: "ERmany", endArrow: "ERone" };
  }
}

/**
 * Generates standard draw.io (diagrams.net) mxGraph XML with Entity Relation `shape=table`
 * blocks and Crow's Foot connectors (`ERone`, `ERzeroToOne`, `ERmany`, `ERzeroToMany`).
 */
export function exportToDrawioXml(
  schema: CanonicalSchemaDocument,
  diagramName: string,
  diagram?: SubDiagramDocument,
): string {
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const fkCols = new Set<string>();
  for (const r of schema.relationships) {
    for (const cid of r.sourceColumnIds) fkCols.add(`${r.sourceTableId}:${cid}`);
  }

  const placements = diagram
    ? diagram.nodes
    : schema.tables.map((t, idx) => ({
        tableId: t.id,
        x: (idx % 5) * 300 + 40,
        y: Math.floor(idx / 5) * 260 + 40,
        width: 240,
      }));

  const placedIds = new Set(placements.map((p) => p.tableId));
  const cells: string[] = [
    `        <mxCell id="0" />`,
    `        <mxCell id="1" parent="0" />`,
  ];

  // Domain frames as swimlane containers
  for (const frame of diagram?.domainFrames ?? []) {
    cells.push(
      `        <mxCell id="${escapeXml(frame.id)}" value="${escapeXml(frame.label)}" style="swimlane;startSize=28;dashed=1;rounded=1;fillColor=#f8fafc;strokeColor=#64748b;fontStyle=1;" vertex="1" parent="1">`,
      `          <mxGeometry x="${Math.round(frame.x)}" y="${Math.round(frame.y)}" width="${Math.round(frame.width)}" height="${Math.round(frame.height)}" as="geometry" />`,
      `        </mxCell>`,
    );
  }

  // Table shapes
  for (const node of placements) {
    const table = tableById.get(node.tableId);
    if (!table) continue;
    const width = Math.round(node.width ?? 240);
    const headerHeight = 32;
    const rowHeight = 22;
    const height = headerHeight + Math.max(1, table.columns.length) * rowHeight + 8;

    const rowsText = [...table.columns]
      .sort((a, b) => a.order - b.order)
      .map((col) => {
        const badges = [
          col.isPrimaryKey ? "PK" : "",
          fkCols.has(`${table.id}:${col.id}`) ? "FK" : "",
        ]
          .filter(Boolean)
          .join("/");
        const prefix = badges ? `[${badges}] ` : "";
        return `${prefix}${col.name}: ${fmtType(col)}${col.isNullable ? "" : " NN"}`;
      })
      .join("&#xa;");

    const label = `${escapeXml(table.name)}&#xa;----------------&#xa;${escapeXml(rowsText).replace(/&amp;#xa;/g, "&#xa;")}`;

    cells.push(
      `        <mxCell id="${escapeXml(table.id)}" value="${label}" style="shape=table;startSize=${headerHeight};container=1;collapsible=1;childLayout=tableLayout;fixedRows=1;rowLines=1;fontStyle=0;align=left;verticalAlign=top;strokeColor=#475569;fillColor=#ffffff;fontColor=#0f172a;spacingLeft=6;spacingRight=6;" vertex="1" parent="1">`,
      `          <mxGeometry x="${Math.round(node.x)}" y="${Math.round(node.y)}" width="${width}" height="${height}" as="geometry" />`,
      `        </mxCell>`,
    );
  }

  // Sticky notes
  for (const note of diagram?.notes ?? []) {
    cells.push(
      `        <mxCell id="${escapeXml(note.id)}" value="${escapeXml(note.text)}" style="shape=note;whiteSpace=wrap;html=1;backgroundOutline=1;fillColor=#fffbeb;strokeColor=#d97706;align=left;verticalAlign=top;spacing=6;" vertex="1" parent="1">`,
      `          <mxGeometry x="${Math.round(note.x)}" y="${Math.round(note.y)}" width="${Math.round(note.width)}" height="${Math.round(note.height)}" as="geometry" />`,
      `        </mxCell>`,
    );
  }

  // Crow's Foot edges
  for (const rel of schema.relationships) {
    if (!placedIds.has(rel.sourceTableId) || !placedIds.has(rel.targetTableId)) continue;
    const { startArrow, endArrow } = drawioCrowFootArrows(rel.cardinality);
    const dashed = rel.isIdentifying ? "0" : "1";
    const style = `edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;startArrow=${startArrow};startFill=0;endArrow=${endArrow};endFill=0;dashed=${dashed};strokeWidth=1.5;`;
    cells.push(
      `        <mxCell id="${escapeXml(rel.id)}" value="${escapeXml(rel.cardinality)}" style="${style}" edge="1" parent="1" source="${escapeXml(rel.sourceTableId)}" target="${escapeXml(rel.targetTableId)}">`,
      `          <mxGeometry relative="1" as="geometry" />`,
      `        </mxCell>`,
    );
  }

  return [
    `<mxfile host="speckit-studio" version="1.0">`,
    `  <diagram name="${escapeXml(diagramName)}" id="${escapeXml(diagram?.id ?? "erd_export")}">`,
    `    <mxGraphModel dx="1400" dy="900" grid="1" gridSize="16" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="1000" math="0" shadow="0">`,
    `      <root>`,
    ...cells,
    `      </root>`,
    `    </mxGraphModel>`,
    `  </diagram>`,
    `</mxfile>`,
    "",
  ].join("\n");
}

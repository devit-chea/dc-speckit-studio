import type { CanonicalSchemaDocument, SubDiagramDocument } from "@speckit-studio/client/browser";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Pure deterministic vector SVG renderer for an ERD Sub-Diagram (works even for
 * off-viewport virtualized nodes and produces clean Crow's Foot edges).
 */
export function renderDiagramToSvg(schema: CanonicalSchemaDocument, diagram: SubDiagramDocument): string {
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const placements =
    diagram.nodes.length > 0
      ? diagram.nodes
      : schema.tables.slice(0, 60).map((t, i) => ({
          tableId: t.id,
          x: (i % 5) * 300 + 40,
          y: Math.floor(i / 5) * 240 + 40,
          width: 240,
        }));

  const boxById = new Map<string, { x: number; y: number; w: number; h: number }>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const p of placements) {
    const t = tableById.get(p.tableId);
    if (!t) continue;
    const w = p.width ?? 240;
    const h = 34 + Math.max(1, t.columns.length) * 22 + 8;
    boxById.set(t.id, { x: p.x, y: p.y, w, h });
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + w);
    maxY = Math.max(maxY, p.y + h);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 800;
    maxY = 400;
  }

  const pad = 48;
  const vbX = Math.round(minX - pad);
  const vbY = Math.round(minY - pad);
  const vbW = Math.max(400, Math.round(maxX - minX + pad * 2));
  const vbH = Math.max(240, Math.round(maxY - minY + pad * 2));

  const edgeSvg: string[] = [];
  for (const rel of schema.relationships) {
    const src = boxById.get(rel.sourceTableId);
    const tgt = boxById.get(rel.targetTableId);
    if (!src || !tgt) continue;
    const x1 = Math.round(src.x + src.w);
    const y1 = Math.round(src.y + src.h / 2);
    const x2 = Math.round(tgt.x);
    const y2 = Math.round(tgt.y + tgt.h / 2);
    const midX = Math.round((x1 + x2) / 2);
    const dash = rel.isIdentifying ? "" : ` stroke-dasharray="5 4"`;
    edgeSvg.push(
      `  <path d="M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}" fill="none" stroke="#64748b" stroke-width="1.5"${dash} />`,
      `  <text x="${midX}" y="${Math.round((y1 + y2) / 2) - 4}" font-size="10" fill="#475569" text-anchor="middle">${esc(rel.cardinality)}</text>`,
    );
  }

  const nodeSvg: string[] = [];
  for (const [id, b] of boxById) {
    const t = tableById.get(id)!;
    nodeSvg.push(
      `  <g transform="translate(${Math.round(b.x)},${Math.round(b.y)})">`,
      `    <rect width="${b.w}" height="${b.h}" rx="8" fill="#ffffff" stroke="#475569" stroke-width="1.2" />`,
      `    <rect width="${b.w}" height="30" rx="8" fill="#f1f5f9" />`,
      `    <text x="10" y="20" font-size="12" font-weight="600" fill="#0f172a">${esc(t.name)}</text>`,
    );
    t.columns.forEach((c, idx) => {
      const y = 48 + idx * 22;
      const pk = c.isPrimaryKey ? "PK " : "";
      nodeSvg.push(
        `    <text x="10" y="${y}" font-size="11" fill="#1e293b">${esc(pk + c.name)}</text>`,
        `    <text x="${b.w - 10}" y="${y}" font-size="10" fill="#64748b" text-anchor="end">${esc(c.dataType)}</text>`,
      );
    });
    nodeSvg.push(`  </g>`);
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}" style="font-family:system-ui,sans-serif;background:#ffffff">`,
    ...edgeSvg,
    ...nodeSvg,
    `</svg>`,
  ].join("\n");
}

export function downloadSvgFile(svg: string, filename: string): void {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadPngFromSvg(svg: string, filename: string, scale = 2): Promise<void> {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not rasterize SVG"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.width * scale;
    canvas.height = img.height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, img.width, img.height);
    ctx.drawImage(img, 0, 0);
    const pngUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = pngUrl;
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

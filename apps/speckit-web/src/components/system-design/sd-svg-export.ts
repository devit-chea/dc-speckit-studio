import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
} from "@speckit-studio/client/browser";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Generates a clean, self-contained vector SVG snapshot of the current System Design view. */
export function renderSystemDesignSvg(
  title: string,
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  positions: ReadonlyMap<string, { x: number; y: number }>,
): string {
  const coords = elements.map((el, i) => {
    const p = positions.get(el.id) ?? { x: (i % 4) * 280 + 40, y: Math.floor(i / 4) * 170 + 60 };
    return { el, x: p.x, y: p.y, w: 220, h: 96 };
  });
  const byId = new Map(coords.map((c) => [c.el.id, c]));

  const minX = coords.length ? Math.min(...coords.map((c) => c.x)) - 40 : 0;
  const minY = coords.length ? Math.min(...coords.map((c) => c.y)) - 60 : 0;
  const maxX = coords.length ? Math.max(...coords.map((c) => c.x + c.w)) + 40 : 640;
  const maxY = coords.length ? Math.max(...coords.map((c) => c.y + c.h)) + 40 : 400;
  const width = Math.max(480, maxX - minX);
  const height = Math.max(320, maxY - minY);

  const edgeSvg = relationships
    .map((rel) => {
      const s = byId.get(rel.sourceElementId);
      const t = byId.get(rel.targetElementId);
      if (!s || !t) return "";
      const x1 = s.x + s.w / 2 - minX;
      const y1 = s.y + s.h / 2 - minY;
      const x2 = t.x + t.w / 2 - minX;
      const y2 = t.y + t.h / 2 - minY;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 6;
      const dash = rel.communicationMode === "async" || rel.communicationMode === "batch" ? ' stroke-dasharray="6 4"' : "";
      const label = rel.protocol ? `${rel.label} [${rel.protocol}]` : rel.label;
      return `<g><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#64748b" stroke-width="1.5"${dash} marker-end="url(#arrow)" /><text x="${mx}" y="${my}" text-anchor="middle" font-size="11" fill="#334155" font-family="system-ui,sans-serif">${esc(label)}</text></g>`;
    })
    .join("");

  const nodeSvg = coords
    .map(({ el, x, y, w, h }) => {
      const nx = x - minX;
      const ny = y - minY;
      const dash = el.kind === "external_system" ? ' stroke-dasharray="5 3"' : "";
      const badge = el.kind === "container" ? el.subtype : el.kind;
      return `<g transform="translate(${nx},${ny})"><rect width="${w}" height="${h}" rx="10" fill="#ffffff" stroke="#3b82f6" stroke-width="1.5"${dash} /><text x="12" y="24" font-size="10" fill="#64748b" font-family="system-ui,sans-serif">${esc(badge.toUpperCase())}</text><text x="12" y="46" font-size="14" font-weight="600" fill="#0f172a" font-family="system-ui,sans-serif">${esc(el.name)}</text><text x="12" y="66" font-size="11" fill="#475569" font-family="system-ui,sans-serif">${esc(el.technology || el.responsibility.slice(0, 32))}</text></g>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" /></marker></defs><rect width="100%" height="100%" fill="#f8fafc" /><text x="20" y="28" font-size="15" font-weight="700" fill="#0f172a" font-family="system-ui,sans-serif">${esc(title)}</text>${edgeSvg}${nodeSvg}</svg>`;
}

export function triggerTextDownload(content: string, filename: string, mime = "text/plain;charset=utf-8"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function triggerSvgAsPngDownload(svgContent: string, filename: string): Promise<void> {
  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Unable to rasterize SVG"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, img.width * 2);
    canvas.height = Math.max(1, img.height * 2);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(2, 2);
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

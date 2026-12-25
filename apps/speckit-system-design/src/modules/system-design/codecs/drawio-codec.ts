import type { CanonicalSystemDesignDocument, ElementKind, ElementSubtype } from "../sd.types.js";

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function shapeStyle(kind: ElementKind, subtype: ElementSubtype): string {
  if (kind === "actor") return "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;";
  if (kind === "external_system") return "rounded=1;whiteSpace=wrap;html=1;dashed=1;fillColor=#f5f5f5;strokeColor=#666666;";
  if (kind === "system") return "rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;fontStyle=1;";
  if (kind === "component") return "rounded=1;whiteSpace=wrap;html=1;fillColor=#e1d5e7;strokeColor=#9673a6;";
  if (
    subtype === "database" ||
    subtype === "embedded_db" ||
    subtype === "cache" ||
    subtype === "object_storage" ||
    subtype === "data_warehouse" ||
    subtype === "vector_store" ||
    subtype === "search_index" ||
    subtype === "file_system"
  ) {
    return "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=14;fillColor=#d5e8d4;strokeColor=#82b366;";
  }
  if (subtype === "queue" || subtype === "event_stream") return "shape=hexagon;perimeter=hexagonPerimeter2;whiteSpace=wrap;html=1;fillColor=#fff2cc;strokeColor=#d6b656;";
  return "rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;";
}

/** Exports draw.io-compatible mxGraph XML preserving element shapes, positions, and sync/async edge styles. */
export function exportDrawioXml(doc: CanonicalSystemDesignDocument): string {
  const activeView = doc.views[0];
  const nodePos = new Map(
    (activeView?.nodes ?? [])
      .filter((n) => n.elementId)
      .map((n) => [n.elementId!, { x: n.x, y: n.y, w: n.width ?? 220, h: n.height ?? 100 }]),
  );

  const cells: string[] = [
    `<mxCell id="0" />`,
    `<mxCell id="1" parent="0" />`,
  ];

  const idByEl = new Map<string, string>();
  let seq = 2;

  doc.elements.forEach((el, idx) => {
    const cid = `el_${seq++}`;
    idByEl.set(el.id, cid);
    const pos = nodePos.get(el.id) ?? { x: (idx % 4) * 280 + 40, y: Math.floor(idx / 4) * 180 + 40, w: 220, h: 100 };
    const badge = el.customStereotype || (el.subtype !== "default" ? el.subtype : el.kind);
    const subtitle = el.technology ? `&#10;[${xmlEsc(badge)} · ${xmlEsc(el.technology)}]` : `&#10;[${xmlEsc(badge)}]`;
    const label = `${xmlEsc(el.name)}${subtitle}`;
    cells.push(
      `<mxCell id="${cid}" value="${label}" style="${shapeStyle(el.kind, el.subtype)}" vertex="1" parent="1"><mxGeometry x="${Math.round(pos.x)}" y="${Math.round(pos.y)}" width="${Math.round(pos.w)}" height="${Math.round(pos.h)}" as="geometry" /></mxCell>`,
    );
  });

  for (const rel of doc.relationships) {
    const src = idByEl.get(rel.sourceElementId);
    const tgt = idByEl.get(rel.targetElementId);
    if (!src || !tgt) continue;
    const eid = `rel_${seq++}`;
    const dashed =
      rel.communicationMode === "async" ||
      rel.communicationMode === "batch" ||
      rel.communicationMode === "pubsub" ||
      rel.communicationMode === "offline_sync"
        ? "dashed=1;"
        : "";
    const label = xmlEsc(rel.protocol ? `${rel.label} [${rel.protocol}]` : rel.label);
    cells.push(
      `<mxCell id="${eid}" value="${label}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;${dashed}" edge="1" parent="1" source="${src}" target="${tgt}"><mxGeometry relative="1" as="geometry" /></mxCell>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="speckit-system-design"><diagram id="sd-view" name="${xmlEsc(activeView?.name ?? doc.name)}"><mxGraphModel><root>${cells.join("")}</root></mxGraphModel></diagram></mxfile>\n`;
}

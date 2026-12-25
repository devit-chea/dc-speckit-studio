import type { CanonicalSystemDesignDocument, SdImportPreview, SystemDesignMutationOp } from "../sd.types.js";

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

function esc(s: string): string {
  return s.replace(/"/g, "'").replace(/\r?\n/g, " ");
}

/** Exports Mermaid C4 diagrams for structural/deployment views and sequenceDiagram for Runtime Flow views. */
export function exportMermaid(doc: CanonicalSystemDesignDocument): string {
  const activeView = doc.views.length === 1 ? doc.views[0] : undefined;
  const elMap = new Map(doc.elements.map((e) => [e.id, e]));

  if (activeView?.viewType === "flow" && activeView.flowId) {
    const flow = doc.runtimeFlows.find((f) => f.id === activeView.flowId);
    const lines = ["sequenceDiagram", `  %% Flow: ${esc(flow?.name ?? activeView.name)}`];
    for (const el of doc.elements) {
      const pKind = el.kind === "actor" ? "actor" : "participant";
      lines.push(`  ${pKind} ${sanitizeId(el.key)} as ${esc(el.name)}`);
    }
    for (const step of flow?.steps ?? []) {
      const src = elMap.get(step.sourceElementId);
      const tgt = elMap.get(step.targetElementId);
      if (!src || !tgt) continue;
      const arrow = step.stepType === "async" ? "-->>" : "->>";
      const label = `${step.stepLabel || step.stepOrder}. ${esc(step.description)}`;
      lines.push(`  ${sanitizeId(src.key)}${arrow}${sanitizeId(tgt.key)}: ${label}`);
    }
    return `${lines.join("\n")}\n`;
  }

  const header =
    activeView?.viewType === "context"
      ? "C4Context"
      : activeView?.viewType === "component"
        ? "C4Component"
        : activeView?.viewType === "deployment"
          ? "C4Deployment"
          : "C4Container";

  const lines = [header, `  title ${esc(activeView ? `${doc.name} — ${activeView.name}` : doc.name)}`];

  for (const el of doc.elements) {
    const id = sanitizeId(el.key);
    const name = esc(el.name);
    const tech = esc(el.technology || el.customStereotype || el.subtype);
    const resp = esc(el.responsibility);
    if (el.kind === "actor") {
      lines.push(`  Person(${id}, "${name}", "${resp}")`);
    } else if (el.kind === "external_system") {
      lines.push(`  System_Ext(${id}, "${name}", "${resp}")`);
    } else if (el.kind === "system") {
      lines.push(`  System(${id}, "${name}", "${resp}")`);
    } else if (el.kind === "component") {
      lines.push(`  Component(${id}, "${name}", "${tech}", "${resp}")`);
    } else if (
      el.subtype === "database" ||
      el.subtype === "embedded_db" ||
      el.subtype === "cache" ||
      el.subtype === "object_storage" ||
      el.subtype === "data_warehouse" ||
      el.subtype === "vector_store" ||
      el.subtype === "search_index" ||
      el.subtype === "file_system"
    ) {
      lines.push(`  ContainerDb(${id}, "${name}", "${tech}", "${resp}")`);
    } else if (el.subtype === "queue" || el.subtype === "event_stream") {
      lines.push(`  ContainerQueue(${id}, "${name}", "${tech}", "${resp}")`);
    } else {
      lines.push(`  Container(${id}, "${name}", "${tech}", "${resp}")`);
    }
  }

  for (const rel of doc.relationships) {
    const src = elMap.get(rel.sourceElementId);
    const tgt = elMap.get(rel.targetElementId);
    if (!src || !tgt) continue;
    const proto = esc(rel.protocol || rel.communicationMode);
    lines.push(`  Rel(${sanitizeId(src.key)}, ${sanitizeId(tgt.key)}, "${esc(rel.label)}", "${proto}")`);
  }

  return `${lines.join("\n")}\n`;
}

/** Parses a Mermaid C4 or flowchart subset into previewable SystemDesignMutationOps. */
export function parseMermaidImport(content: string): SdImportPreview {
  const ops: SystemDesignMutationOp[] = [];
  const seenKeys = new Set<string>();
  const skippedStatements: string[] = [];
  const warnings: string[] = [];
  let elements = 0;
  let relationships = 0;
  let relSeq = 1;

  const normalizeKey = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^[^a-z0-9]+/, "")
      .slice(0, 60) || `el_${elements + 1}`;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      !line ||
      line.startsWith("%%") ||
      /^(C4Context|C4Container|C4Component|C4Deployment|flowchart|graph|sequenceDiagram|title\s)/i.test(line)
    ) {
      continue;
    }

    const c4El = /^(Person|System|System_Ext|Container|ContainerDb|ContainerQueue|Component)\(([^,]+),\s*"([^"]+)"(?:,\s*"([^"]*)")?(?:,\s*"([^"]*)")?\)/.exec(
      line,
    );
    if (c4El) {
      const fn = c4El[1]!;
      const key = normalizeKey(c4El[2]!.trim());
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        const kind =
          fn === "Person"
            ? "actor"
            : fn === "System"
              ? "system"
              : fn === "System_Ext"
                ? "external_system"
                : fn === "Component"
                  ? "component"
                  : "container";
        const subtype =
          fn === "ContainerDb" ? "database" : fn === "ContainerQueue" ? "queue" : kind === "container" ? "service" : "default";
        ops.push({
          op: "create_element",
          key,
          name: c4El[3]!,
          kind,
          subtype,
          technology: kind === "container" || kind === "component" ? (c4El[4] ?? "") : "",
          responsibility: kind === "container" || kind === "component" ? (c4El[5] ?? "") : (c4El[4] ?? ""),
        });
        elements++;
      }
      continue;
    }

    const c4Rel = /^Rel\(([^,]+),\s*([^,]+),\s*"([^"]+)"(?:,\s*"([^"]*)")?\)/.exec(line);
    if (c4Rel) {
      const src = normalizeKey(c4Rel[1]!.trim());
      const tgt = normalizeKey(c4Rel[2]!.trim());
      ops.push({
        op: "create_relationship",
        key: `rel_${relSeq++}`,
        sourceKeyOrId: src,
        targetKeyOrId: tgt,
        label: c4Rel[3]!,
        protocol: c4Rel[4] ?? "",
      });
      relationships++;
      continue;
    }

    const flowEdge = /^([a-zA-Z0-9_-]+)(?:\[([^\]]+)\])?\s*-->\s*(?:\|([^|]+)\|\s*)?([a-zA-Z0-9_-]+)(?:\[([^\]]+)\])?$/.exec(line);
    if (flowEdge) {
      const srcKey = normalizeKey(flowEdge[1]!);
      const tgtKey = normalizeKey(flowEdge[4]!);
      if (!seenKeys.has(srcKey)) {
        seenKeys.add(srcKey);
        ops.push({ op: "create_element", key: srcKey, name: flowEdge[2] || flowEdge[1]!, kind: "container", subtype: "service" });
        elements++;
      }
      if (!seenKeys.has(tgtKey)) {
        seenKeys.add(tgtKey);
        ops.push({ op: "create_element", key: tgtKey, name: flowEdge[5] || flowEdge[4]!, kind: "container", subtype: "service" });
        elements++;
      }
      ops.push({
        op: "create_relationship",
        key: `rel_${relSeq++}`,
        sourceKeyOrId: srcKey,
        targetKeyOrId: tgtKey,
        label: flowEdge[3]?.trim() || "Calls",
      });
      relationships++;
      continue;
    }

    skippedStatements.push(line);
  }

  if (skippedStatements.length > 0) {
    warnings.push(`${skippedStatements.length} unsupported Mermaid line(s) were skipped.`);
  }

  return {
    format: "mermaid",
    operations: ops,
    summary: { elements, relationships, flows: 0, nfrs: 0, adrs: 0 },
    skippedStatements,
    warnings,
  };
}

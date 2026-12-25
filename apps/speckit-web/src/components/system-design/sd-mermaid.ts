import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  RuntimeFlowRecord,
  ViewDensity,
} from "@speckit-studio/client/browser";
import type { SdConnectorLabelMode } from "./sd-visual-tokens";

export type SdMermaidSyntax = "flowchart" | "c4" | "sequence";
export type SdMermaidDirection = "LR" | "TB";
export type SdMermaidGroupBy = "none" | "trust_boundary" | "bounded_context" | "deployment";

export interface SdMermaidBuildOptions {
  /** Pre-filtered visible elements for the current view / isolation state. */
  elements: readonly ArchitectureElementRecord[];
  /** Pre-filtered visible relationships for the current view / isolation state. */
  relationships: readonly ArchitectureRelationshipRecord[];
  /** Active view metadata (used for C4 header level, view title, etc.). */
  activeView?: ArchitectureViewDocument | null;
  /** Optional active runtime flow (enables sequenceDiagram mode). */
  activeFlow?: RuntimeFlowRecord | null;
  /** Optional highlighted step index for runtime flow sequence views. */
  activeFlowStepIndex?: number | null;
  /** Optional focus neighborhood element IDs (when Focus 1-hop / 2-hop is enabled). */
  focusedElementIds?: ReadonlySet<string> | null;
  /** Mermaid diagram style. */
  syntax?: SdMermaidSyntax;
  /** Flowchart direction (`LR` or `TB`). */
  direction?: SdMermaidDirection;
  /** Structural grouping mode for subgraphs / boundaries. */
  groupBy?: SdMermaidGroupBy;
  /** Detail density for node labels. */
  density?: ViewDensity;
  /** Connector label verbosity. */
  labelMode?: SdConnectorLabelMode;
  /** Perspective overlay (`none`, `security`, `ownership`, `criticality`). */
  perspective?: string;
  /** Currently selected element ID to visually emphasize. */
  selectedElementId?: string | null;
}

export interface SdMermaidResult {
  code: string;
  syntax: SdMermaidSyntax;
  nodeIdToElementId: Record<string, string>;
  elementIdToNodeId: Record<string, string>;
  elementCount: number;
  relationshipCount: number;
}

const RESERVED_MERMAID_KEYWORDS = new Set([
  "end",
  "subgraph",
  "graph",
  "flowchart",
  "direction",
  "class",
  "classdef",
  "style",
  "linkstyle",
  "click",
  "call",
  "href",
  "default",
  "tb",
  "td",
  "bt",
  "lr",
  "rl",
  "participant",
  "actor",
  "note",
  "loop",
  "alt",
  "else",
  "opt",
  "par",
  "and",
  "critical",
  "option",
  "break",
  "rect",
  "activate",
  "deactivate",
  "autonumber",
  "title",
  "acctitle",
  "accdescr",
]);

const MAX_COMPACT_LABEL = 36;
const MAX_FULL_LABEL = 64;
const MAX_SUBTITLE_LEN = 38;

export function sanitizeSdMermaidId(raw: string): string {
  let id = raw
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!id || !/^[A-Za-z]/.test(id)) {
    id = `el_${id || "node"}`;
  }
  if (RESERVED_MERMAID_KEYWORDS.has(id.toLowerCase())) {
    id = `${id}_el`;
  }
  return id;
}

function escapeQuotedText(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .replace(/"/g, "'")
    .replace(/`/g, "'")
    .replace(/[<>]/g, "")
    .trim();
}

function escapeEdgeLabel(raw: string): string {
  return escapeQuotedText(raw).replace(/\|/g, "/");
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function formatSubtypeLabel(el: ArchitectureElementRecord): string {
  const raw = el.kind === "container" && el.subtype !== "default" ? el.subtype : el.kind;
  return raw.replace(/_/g, " ");
}

function formatFlowchartNodeText(
  el: ArchitectureElementRecord,
  density: ViewDensity,
  perspective: string,
  trustBoundaryName?: string,
): string {
  const name = escapeQuotedText(el.name || el.key);
  if (density === "minimal") {
    return name;
  }

  const lines: string[] = [name];
  const tech = escapeQuotedText(el.technology || formatSubtypeLabel(el));
  if (tech) {
    lines.push(truncateText(tech, MAX_SUBTITLE_LEN));
  }

  if (density !== "compact") {
    if (perspective === "security" && trustBoundaryName) {
      lines.push(`[Zone: ${escapeQuotedText(trustBoundaryName)}]`);
    } else if (perspective === "ownership" && el.owner) {
      lines.push(`[Owner: ${escapeQuotedText(el.owner)}]`);
    } else if (perspective === "criticality") {
      lines.push(`[${el.criticality.toUpperCase()}]`);
    } else if (el.criticality === "critical") {
      lines.push("[Critical]");
    }
  }

  return lines.join("\n");
}

function formatFlowchartNodeDeclaration(nodeId: string, el: ArchitectureElementRecord, label: string): string {
  const q = `"${label}"`;
  if (el.kind === "actor") {
    return `${nodeId}([${q}])`;
  }
  if (el.subtype === "database" || el.subtype === "object_storage" || el.subtype === "search_index") {
    return `${nodeId}[(${q})]`;
  }
  if (el.subtype === "queue") {
    return `${nodeId}[[${q}]]`;
  }
  if (
    el.subtype === "cache" ||
    el.subtype === "api_gateway" ||
    el.subtype === "load_balancer" ||
    el.subtype === "cdn" ||
    el.subtype === "ai_agent"
  ) {
    return `${nodeId}{{${q}}}`;
  }
  if (el.kind === "external_system") {
    return `${nodeId}[${q}]`;
  }
  return `${nodeId}(${q})`;
}

function formatFlowchartArrow(rel: ArchitectureRelationshipRecord): string {
  if (rel.communicationMode === "async" || rel.communicationMode === "batch") {
    return "-.->";
  }
  if (rel.communicationMode === "streaming") {
    return "==>";
  }
  return "-->";
}

function formatFlowchartEdgeLabel(
  rel: ArchitectureRelationshipRecord,
  labelMode: SdConnectorLabelMode,
  crossesTrustBoundary: boolean,
): string | null {
  if (labelMode === "none" || labelMode === "hover") return null;

  const proto = escapeEdgeLabel(rel.protocol || "");
  const label = escapeEdgeLabel(rel.label || "");

  if (labelMode === "protocol") {
    const text = proto || truncateText(label, 24) || rel.communicationMode;
    return crossesTrustBoundary ? `${text} [zone]` : text;
  }

  if (labelMode === "full") {
    const parts: string[] = [];
    if (label) parts.push(truncateText(label, MAX_FULL_LABEL));
    if (proto) parts.push(`[${proto}]`);
    if (rel.communicationMode !== "sync") parts.push(`(${rel.communicationMode})`);
    if (crossesTrustBoundary) parts.push("[cross-zone]");
    return parts.join(" ") || null;
  }

  // compact
  const parts: string[] = [];
  if (label) parts.push(truncateText(label, MAX_COMPACT_LABEL));
  if (proto) parts.push(`[${proto}]`);
  return parts.join(" ") || null;
}

interface ElementGroupBucket {
  id: string;
  label: string;
  elements: ArchitectureElementRecord[];
}

function groupElements(
  model: CanonicalSystemDesignDocument,
  elements: readonly ArchitectureElementRecord[],
  groupBy: SdMermaidGroupBy,
): { groups: ElementGroupBucket[]; ungrouped: ArchitectureElementRecord[] } {
  if (groupBy === "none") {
    return { groups: [], ungrouped: [...elements] };
  }

  const bucketById = new Map<string, ElementGroupBucket>();
  const orderedGroups: ElementGroupBucket[] = [];
  const ungrouped: ArchitectureElementRecord[] = [];

  const pushToBucket = (rawId: string, label: string, el: ArchitectureElementRecord) => {
    let bucket = bucketById.get(rawId);
    if (!bucket) {
      bucket = { id: rawId, label, elements: [] };
      bucketById.set(rawId, bucket);
      orderedGroups.push(bucket);
    }
    bucket.elements.push(el);
  };

  if (groupBy === "trust_boundary") {
    const tbMap = new Map(model.trustBoundaries.map((t) => [t.id, t]));
    for (const el of elements) {
      const tb = el.trustBoundaryId ? tbMap.get(el.trustBoundaryId) : undefined;
      if (tb) {
        pushToBucket(`tb_${tb.key || tb.id}`, `${tb.name} (${tb.securityTier})`, el);
      } else {
        ungrouped.push(el);
      }
    }
    return { groups: orderedGroups, ungrouped };
  }

  if (groupBy === "bounded_context") {
    const bcMap = new Map(model.boundedContexts.map((b) => [b.id, b]));
    for (const el of elements) {
      const bc = el.boundedContextId ? bcMap.get(el.boundedContextId) : undefined;
      if (bc) {
        pushToBucket(`bc_${bc.key || bc.id}`, bc.name, el);
      } else {
        ungrouped.push(el);
      }
    }
    return { groups: orderedGroups, ungrouped };
  }

  // deployment
  const dnMap = new Map(model.deploymentNodes.map((d) => [d.id, d]));
  const primaryPlacementByElement = new Map<string, string>();
  for (const placement of model.deploymentPlacements) {
    if (!primaryPlacementByElement.has(placement.elementId)) {
      primaryPlacementByElement.set(placement.elementId, placement.deploymentNodeId);
    }
  }
  for (const el of elements) {
    const dnId = primaryPlacementByElement.get(el.id);
    const dn = dnId ? dnMap.get(dnId) : undefined;
    if (dn) {
      const envSuffix = dn.environment ? ` (${dn.environment})` : "";
      pushToBucket(`dn_${dn.key || dn.id}`, `${dn.name}${envSuffix}`, el);
    } else {
      ungrouped.push(el);
    }
  }
  return { groups: orderedGroups, ungrouped };
}

function assignMermaidNodeIds(elements: readonly ArchitectureElementRecord[]): {
  nodeIdToElementId: Record<string, string>;
  elementIdToNodeId: Record<string, string>;
} {
  const nodeIdToElementId: Record<string, string> = {};
  const elementIdToNodeId: Record<string, string> = {};
  const usedIds = new Set<string>();

  for (const el of elements) {
    const baseId = sanitizeSdMermaidId(el.key || el.name || el.id);
    let candidate = baseId;
    let suffix = 2;
    while (usedIds.has(candidate.toLowerCase())) {
      candidate = `${baseId}_${suffix++}`;
    }
    usedIds.add(candidate.toLowerCase());
    nodeIdToElementId[candidate] = el.id;
    elementIdToNodeId[el.id] = candidate;
  }

  return { nodeIdToElementId, elementIdToNodeId };
}

function buildFlowchartMermaid(
  model: CanonicalSystemDesignDocument,
  visibleElements: readonly ArchitectureElementRecord[],
  visibleRelationships: readonly ArchitectureRelationshipRecord[],
  options: SdMermaidBuildOptions,
): SdMermaidResult {
  const direction: SdMermaidDirection = options.direction ?? "LR";
  const groupBy: SdMermaidGroupBy = options.groupBy ?? "none";
  const density: ViewDensity = options.density ?? "auto";
  const labelMode: SdConnectorLabelMode = options.labelMode ?? "compact";
  const perspective = options.perspective ?? "none";
  const selectedElementId = options.selectedElementId ?? null;

  const { nodeIdToElementId, elementIdToNodeId } = assignMermaidNodeIds(visibleElements);
  const elById = new Map(visibleElements.map((e) => [e.id, e]));
  const tbNameById = new Map(model.trustBoundaries.map((t) => [t.id, t.name]));

  const lines: string[] = [`flowchart ${direction}`];
  const { groups, ungrouped } = groupElements(model, visibleElements, groupBy);

  const usedGroupIds = new Set<string>(Object.keys(nodeIdToElementId).map((id) => id.toLowerCase()));
  const nextGroupId = (raw: string) => {
    const base = sanitizeSdMermaidId(`grp_${raw}`);
    let candidate = base;
    let suffix = 2;
    while (usedGroupIds.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix++}`;
    }
    usedGroupIds.add(candidate.toLowerCase());
    return candidate;
  };

  for (const group of groups) {
    const sgId = nextGroupId(group.id);
    lines.push(`  subgraph ${sgId}["${escapeQuotedText(group.label)}"]`);
    for (const el of group.elements) {
      const nodeId = elementIdToNodeId[el.id]!;
      const label = formatFlowchartNodeText(
        el,
        density,
        perspective,
        el.trustBoundaryId ? tbNameById.get(el.trustBoundaryId) : undefined,
      );
      lines.push(`    ${formatFlowchartNodeDeclaration(nodeId, el, label)}`);
    }
    lines.push("  end");
  }

  for (const el of ungrouped) {
    const nodeId = elementIdToNodeId[el.id]!;
    const label = formatFlowchartNodeText(
      el,
      density,
      perspective,
      el.trustBoundaryId ? tbNameById.get(el.trustBoundaryId) : undefined,
    );
    lines.push(`  ${formatFlowchartNodeDeclaration(nodeId, el, label)}`);
  }

  let relationshipCount = 0;
  for (const rel of visibleRelationships) {
    const srcNodeId = elementIdToNodeId[rel.sourceElementId];
    const tgtNodeId = elementIdToNodeId[rel.targetElementId];
    if (!srcNodeId || !tgtNodeId) continue;

    const src = elById.get(rel.sourceElementId);
    const tgt = elById.get(rel.targetElementId);
    const crossesTb = Boolean(
      src && tgt && src.trustBoundaryId !== tgt.trustBoundaryId && (src.trustBoundaryId || tgt.trustBoundaryId),
    );
    const arrow = formatFlowchartArrow(rel);
    const edgeLabel = formatFlowchartEdgeLabel(rel, labelMode, crossesTb);

    if (edgeLabel) {
      lines.push(`  ${srcNodeId} ${arrow}|"${edgeLabel}"| ${tgtNodeId}`);
    } else {
      lines.push(`  ${srcNodeId} ${arrow} ${tgtNodeId}`);
    }
    relationshipCount += 1;
  }

  const externalNodeIds = visibleElements
    .filter((el) => el.kind === "external_system")
    .map((el) => elementIdToNodeId[el.id])
    .filter((id): id is string => Boolean(id));

  if (externalNodeIds.length > 0) {
    lines.push("  classDef sdExternal stroke-dasharray:5 4");
    lines.push(`  class ${externalNodeIds.join(",")} sdExternal`);
  }

  if (selectedElementId && elementIdToNodeId[selectedElementId]) {
    lines.push("  classDef sdSelected stroke-width:3px");
    lines.push(`  class ${elementIdToNodeId[selectedElementId]} sdSelected`);
  }

  return {
    code: `${lines.join("\n")}\n`,
    syntax: "flowchart",
    nodeIdToElementId,
    elementIdToNodeId,
    elementCount: visibleElements.length,
    relationshipCount,
  };
}

function buildC4ElementLine(nodeId: string, el: ArchitectureElementRecord, indent: string, density: ViewDensity): string {
  const name = escapeQuotedText(el.name || el.key);
  const tech = escapeQuotedText(el.technology || formatSubtypeLabel(el));
  const resp = density === "minimal" || density === "compact" ? "" : escapeQuotedText(truncateText(el.responsibility || "", 72));

  if (el.kind === "actor") {
    return `${indent}Person(${nodeId}, "${name}", "${resp}")`;
  }
  if (el.kind === "external_system") {
    return `${indent}System_Ext(${nodeId}, "${name}", "${resp}")`;
  }
  if (el.kind === "system") {
    return `${indent}System(${nodeId}, "${name}", "${resp}")`;
  }
  if (el.kind === "component") {
    return `${indent}Component(${nodeId}, "${name}", "${tech}", "${resp}")`;
  }
  if (el.subtype === "database" || el.subtype === "cache" || el.subtype === "object_storage" || el.subtype === "search_index") {
    return `${indent}ContainerDb(${nodeId}, "${name}", "${tech}", "${resp}")`;
  }
  if (el.subtype === "queue") {
    return `${indent}ContainerQueue(${nodeId}, "${name}", "${tech}", "${resp}")`;
  }
  return `${indent}Container(${nodeId}, "${name}", "${tech}", "${resp}")`;
}

function buildC4Mermaid(
  model: CanonicalSystemDesignDocument,
  visibleElements: readonly ArchitectureElementRecord[],
  visibleRelationships: readonly ArchitectureRelationshipRecord[],
  options: SdMermaidBuildOptions,
): SdMermaidResult {
  const activeView = options.activeView ?? null;
  const groupBy: SdMermaidGroupBy = options.groupBy ?? "none";
  const density: ViewDensity = options.density ?? "auto";
  const { nodeIdToElementId, elementIdToNodeId } = assignMermaidNodeIds(visibleElements);

  const header =
    activeView?.viewType === "context"
      ? "C4Context"
      : activeView?.viewType === "component"
        ? "C4Component"
        : activeView?.viewType === "deployment"
          ? "C4Deployment"
          : "C4Container";

  const title = escapeQuotedText(activeView ? `${model.name} — ${activeView.name}` : model.name);
  const lines: string[] = [header, `  title ${title}`];
  const { groups, ungrouped } = groupElements(model, visibleElements, groupBy);

  for (const group of groups) {
    const boundaryId = sanitizeSdMermaidId(`bnd_${group.id}`);
    const boundaryFn = groupBy === "deployment" && header === "C4Deployment" ? "Deployment_Node" : "Boundary";
    lines.push(`  ${boundaryFn}(${boundaryId}, "${escapeQuotedText(group.label)}") {`);
    for (const el of group.elements) {
      lines.push(buildC4ElementLine(elementIdToNodeId[el.id]!, el, "    ", density));
    }
    lines.push("  }");
  }

  for (const el of ungrouped) {
    lines.push(buildC4ElementLine(elementIdToNodeId[el.id]!, el, "  ", density));
  }

  let relationshipCount = 0;
  for (const rel of visibleRelationships) {
    const srcNodeId = elementIdToNodeId[rel.sourceElementId];
    const tgtNodeId = elementIdToNodeId[rel.targetElementId];
    if (!srcNodeId || !tgtNodeId) continue;
    const label = escapeQuotedText(truncateText(rel.label || "Calls", MAX_FULL_LABEL));
    const proto = escapeQuotedText(rel.protocol || rel.communicationMode);
    lines.push(`  Rel(${srcNodeId}, ${tgtNodeId}, "${label}", "${proto}")`);
    relationshipCount += 1;
  }

  return {
    code: `${lines.join("\n")}\n`,
    syntax: "c4",
    nodeIdToElementId,
    elementIdToNodeId,
    elementCount: visibleElements.length,
    relationshipCount,
  };
}

function escapeSequenceLabel(raw: string): string {
  return raw
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .replace(/;/g, ",")
    .replace(/#/g, "")
    .trim();
}

function buildSequenceMermaid(
  model: CanonicalSystemDesignDocument,
  flow: RuntimeFlowRecord,
  visibleElements: readonly ArchitectureElementRecord[],
  activeFlowStepIndex: number | null,
): SdMermaidResult {
  const allById = new Map(model.elements.map((e) => [e.id, e]));
  const visibleIdSet = new Set(visibleElements.map((e) => e.id));
  const sortedSteps = [...flow.steps].sort((a, b) => a.stepOrder - b.stepOrder);

  // Preserve step-appearance order for clean left-to-right participant ordering
  const participants: ArchitectureElementRecord[] = [];
  const seen = new Set<string>();
  for (const step of sortedSteps) {
    for (const id of [step.sourceElementId, step.targetElementId]) {
      if (seen.has(id)) continue;
      const el = allById.get(id);
      if (!el) continue;
      if (visibleIdSet.size > 0 && !visibleIdSet.has(id)) continue;
      seen.add(id);
      participants.push(el);
    }
  }

  if (participants.length === 0) {
    return {
      code: "",
      syntax: "sequence",
      nodeIdToElementId: {},
      elementIdToNodeId: {},
      elementCount: 0,
      relationshipCount: 0,
    };
  }

  const { nodeIdToElementId, elementIdToNodeId } = assignMermaidNodeIds(participants);
  const lines: string[] = ["sequenceDiagram", "  autonumber"];

  for (const el of participants) {
    const nodeId = elementIdToNodeId[el.id]!;
    const pKind = el.kind === "actor" ? "actor" : "participant";
    lines.push(`  ${pKind} ${nodeId} as ${escapeSequenceLabel(el.name || el.key)}`);
  }

  let relationshipCount = 0;
  sortedSteps.forEach((step, idx) => {
    const srcId = elementIdToNodeId[step.sourceElementId];
    const tgtId = elementIdToNodeId[step.targetElementId];
    if (!srcId || !tgtId) return;

    const arrow = step.stepType === "async" ? "-->>" : "->>";
    const condPrefix = step.conditionLabel?.trim() ? `[${escapeSequenceLabel(step.conditionLabel)}] ` : "";
    const desc = escapeSequenceLabel(step.description || step.stepLabel || `Step ${step.stepOrder}`);
    const isActive = activeFlowStepIndex !== null && idx === activeFlowStepIndex;

    if (isActive) {
      lines.push("  rect rgba(59, 130, 246, 0.14)");
      lines.push(`    ${srcId}${arrow}${tgtId}: ${condPrefix}${desc}`);
      lines.push("  end");
    } else {
      lines.push(`  ${srcId}${arrow}${tgtId}: ${condPrefix}${desc}`);
    }
    relationshipCount += 1;
  });

  return {
    code: `${lines.join("\n")}\n`,
    syntax: "sequence",
    nodeIdToElementId,
    elementIdToNodeId,
    elementCount: participants.length,
    relationshipCount,
  };
}

/**
 * Generates deterministic, strictly valid Mermaid v12 syntax (`flowchart`, `C4*`, or
 * `sequenceDiagram`) for the active System Design canvas view, honoring active
 * isolation, focus neighborhood, grouping, density, and label preferences.
 */
export function buildSdMermaid(
  model: CanonicalSystemDesignDocument,
  options: SdMermaidBuildOptions,
): SdMermaidResult {
  const { focusedElementIds = null, activeFlow = null, activeFlowStepIndex = null } = options;

  const visibleElements = focusedElementIds
    ? options.elements.filter((e) => focusedElementIds.has(e.id))
    : [...options.elements];
  const visibleIdSet = new Set(visibleElements.map((e) => e.id));
  const visibleRelationships = options.relationships.filter(
    (r) => visibleIdSet.has(r.sourceElementId) && visibleIdSet.has(r.targetElementId),
  );

  const requestedSyntax: SdMermaidSyntax = options.syntax ?? "flowchart";
  const effectiveSyntax: SdMermaidSyntax =
    requestedSyntax === "sequence" && (!activeFlow || activeFlow.steps.length === 0)
      ? "flowchart"
      : requestedSyntax;

  if (visibleElements.length === 0) {
    return {
      code: "",
      syntax: effectiveSyntax,
      nodeIdToElementId: {},
      elementIdToNodeId: {},
      elementCount: 0,
      relationshipCount: 0,
    };
  }

  if (effectiveSyntax === "sequence" && activeFlow) {
    return buildSequenceMermaid(model, activeFlow, visibleElements, activeFlowStepIndex);
  }

  if (effectiveSyntax === "c4") {
    return buildC4Mermaid(model, visibleElements, visibleRelationships, options);
  }

  return buildFlowchartMermaid(model, visibleElements, visibleRelationships, options);
}

/**
 * Resolves a canonical System Design element ID from a click target inside a
 * Mermaid v12 SVG (`flowchart`, `C4*`, or `sequenceDiagram`).
 */
export function resolveElementIdFromMermaidTarget(
  target: Element | null,
  nodeIdToElementId: Readonly<Record<string, string>>,
): string | null {
  const entries = Object.entries(nodeIdToElementId);
  if (!target || entries.length === 0) return null;

  const matchPrefixedId = (rest: string): string | null => {
    let bestMatch: string | null = null;
    let bestLen = -1;
    for (const [nodeId, elementId] of entries) {
      if ((rest === nodeId || rest.startsWith(`${nodeId}-`)) && nodeId.length > bestLen) {
        bestMatch = elementId;
        bestLen = nodeId.length;
      }
    }
    return bestMatch;
  };

  let cur: Element | null = target;
  while (cur) {
    const dataId = cur.getAttribute?.("data-id");
    if (dataId && nodeIdToElementId[dataId]) {
      return nodeIdToElementId[dataId]!;
    }

    const nameAttr = cur.getAttribute?.("name");
    if (nameAttr && nodeIdToElementId[nameAttr]) {
      return nodeIdToElementId[nameAttr]!;
    }

    const id = cur.getAttribute?.("id");
    if (id) {
      if (nodeIdToElementId[id]) {
        return nodeIdToElementId[id]!;
      }
      if (id.startsWith("flowchart-")) {
        const matched = matchPrefixedId(id.slice("flowchart-".length));
        if (matched) return matched;
      }
      if (id.startsWith("entity-")) {
        const matched = matchPrefixedId(id.slice("entity-".length));
        if (matched) return matched;
      }
    }

    if (cur.tagName?.toLowerCase() === "svg") break;
    cur = cur.parentElement;
  }

  return null;
}

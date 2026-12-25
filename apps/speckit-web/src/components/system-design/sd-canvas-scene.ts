import {
  DEPLOYMENT_NODE_KIND_MAP,
  type ArchitectureElementRecord,
  type ArchitectureRelationshipRecord,
  type ArchitectureViewDocument,
  type CanonicalSystemDesignDocument,
  type DeploymentNodeRecord,
  type SdAccentKey,
  type SdIconKey,
  type ViewFrameLayout,
  type ViewNoteLayout,
} from "@speckit-studio/client/browser";
import type {
  DiagramEdgeEntry,
  DiagramNodeEntry,
  DiagramScene,
  Point2D,
  Rect,
} from "@speckit-studio/canvas-graph";
import type { EffectiveDensity } from "./sd-canvas-state";
import type { RoutedEdgePath } from "./sd-edge-routing";
import {
  resolveElementAccentKey,
  resolveElementIconKey,
  resolveElementKindLabel,
  type SdConnectorLabelMode,
} from "./sd-visual-tokens";

export interface SdElementSceneData {
  readonly type: "sdElement";
  readonly element: ArchitectureElementRecord;
  readonly density: EffectiveDensity;
  readonly accentKey: SdAccentKey;
  readonly iconKey: SdIconKey | undefined;
  readonly kindLabel: string;
  readonly perspectiveBadge: string | null;
  readonly diagnosticCount: number;
  readonly hasChildren: boolean;
}

export interface SdDeploymentSceneData {
  readonly type: "sdDeployment";
  readonly node: DeploymentNodeRecord;
  readonly iconKey: SdIconKey;
  readonly kindLabel: string;
  readonly hostedServices: ReadonlyArray<{ name: string; replicas: number; scalingMode: string }>;
}

export interface SdBoundarySceneData {
  readonly type: "sdBoundary";
  readonly frame: ViewFrameLayout;
  readonly isTrust: boolean;
}

export interface SdNoteSceneData {
  readonly type: "sdNote";
  readonly note: ViewNoteLayout;
}

export type SdSceneNodeData =
  | SdElementSceneData
  | SdDeploymentSceneData
  | SdBoundarySceneData
  | SdNoteSceneData;

export interface SdSceneEdgeData {
  readonly relationship: ArchitectureRelationshipRecord;
  readonly routedPath: RoutedEdgePath;
  readonly crossesTrustBoundary: boolean;
  readonly sourceAccentKey: SdAccentKey;
  readonly targetAccentKey: SdAccentKey;
  readonly sourceName?: string;
  readonly targetName?: string;
}

export const SD_GRID_SIZE = 16;

/**
 * Deterministic System Design element card dimensions per density level.
 * Eliminates DOM ResizeObserver measurement latency and post-mount layout jumps.
 */
export function computeSdElementCardSize(
  element: ArchitectureElementRecord,
  density: EffectiveDensity,
  perspectiveBadge: string | null,
): { width: number; height: number } {
  const width = density === "minimal" ? 204 : 268;
  // Matches Astryx Card: 31px header + body padding (16 minimal / 20 compact|full) + title (18px)
  const gap = 6; // VStack gap={1.5} = 0.375rem = 6px
  let height = 31 + (density === "minimal" ? 16 : 20) + 18;

  if (density !== "minimal" && element.technology?.trim()) {
    height += gap + 16;
  }
  if (density === "full" && element.responsibility?.trim()) {
    // At 10.5px Figtree inside 244px body width, ~44 chars fit per line; clamped to 2 lines
    const len = element.responsibility.trim().length;
    height += gap + (len > 42 ? 33 : 16.5);
  }
  if (perspectiveBadge) {
    // paddingTop: 2px + 22px Astryx solid pill Badge
    height += gap + 24;
  }

  const minH = density === "minimal" ? 72 : 90;
  return { width, height: Math.max(minH, Math.ceil(height)) };
}

export function computeSdDeploymentCardSize(
  node: DeploymentNodeRecord,
  hostedServicesCount: number,
): { width: number; height: number } {
  let height = 32 + 24 + 22; // top tags + padding + title
  if (node.technology?.trim()) height += 18;
  if (hostedServicesCount > 0) height += 8 + hostedServicesCount * 24;
  return { width: 260, height: Math.max(108, height) };
}

export function estimateSdEdgeLabelWidth(
  rel: ArchitectureRelationshipRecord,
  labelMode: SdConnectorLabelMode,
): number {
  if (labelMode === "none") return 0;
  if (labelMode === "hover") return 64;
  if (labelMode === "protocol") {
    const text = rel.protocol || rel.label || "";
    return Math.max(64, Math.min(124, Math.round(text.length * 6.2 + 28)));
  }
  const labelLen = (rel.label ?? "").length;
  const protoLen = labelMode === "full" ? (rel.protocol ?? "").length + 2 : 0;
  const approx = (labelLen + protoLen) * 6.2 + 30;
  const maxW = labelMode === "full" ? 232 : 168;
  return Math.max(76, Math.min(maxW, Math.round(approx)));
}

export function computePolylineBBox(points: readonly Point2D[], pad = 12): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(1, maxX - minX + pad * 2),
    height: Math.max(1, maxY - minY + pad * 2),
  };
}

export interface BuildSdSceneParams {
  readonly model: CanonicalSystemDesignDocument;
  readonly activeView: ArchitectureViewDocument | null;
  readonly visibleElements: readonly ArchitectureElementRecord[];
  readonly visibleRelationships: readonly ArchitectureRelationshipRecord[];
  readonly elMap: ReadonlyMap<string, ArchitectureElementRecord>;
  readonly positionsById: ReadonlyMap<string, Point2D>;
  readonly routedById: ReadonlyMap<string, RoutedEdgePath>;
  readonly density: EffectiveDensity;
  readonly labelMode: SdConnectorLabelMode;
  readonly diagCountByElement: ReadonlyMap<string, number>;
  readonly childParentSet: ReadonlySet<string>;
  readonly perspectiveBadgeByElement: ReadonlyMap<string, string | null>;
  readonly isReadonly: boolean;
}

/**
 * Compiles canonical System Design records, layout positions, and routed edge geometry
 * into a domain-agnostic `DiagramScene` consumed by `<DiagramCanvasHost>`.
 */
export function buildSdDiagramScene(
  params: BuildSdSceneParams,
): DiagramScene<SdSceneNodeData, SdSceneEdgeData> {
  const {
    model,
    activeView,
    visibleElements,
    visibleRelationships,
    elMap,
    positionsById,
    routedById,
    density,
    labelMode,
    diagCountByElement,
    childParentSet,
    perspectiveBadgeByElement,
    isReadonly,
  } = params;

  const nodes: DiagramNodeEntry<SdSceneNodeData>[] = [];
  const edges: DiagramEdgeEntry<SdSceneEdgeData>[] = [];

  // 1. Boundary / domain frames (background containers)
  for (const frame of activeView?.frames ?? []) {
    const pos = positionsById.get(frame.id) ?? { x: frame.x, y: frame.y };
    nodes.push({
      id: frame.id,
      kind: "sdBoundary",
      x: pos.x,
      y: pos.y,
      width: Math.max(120, frame.width || 360),
      height: Math.max(80, frame.height || 240),
      zIndex: -10,
      isContainer: true,
      selectable: true,
      draggable: !isReadonly,
      connectable: false,
      data: {
        type: "sdBoundary",
        frame,
        isTrust: frame.frameKind === "trust_boundary",
      },
    });
  }

  // 2. Architecture element cards
  for (let i = 0; i < visibleElements.length; i++) {
    const el = visibleElements[i]!;
    const pos = positionsById.get(el.id) ?? { x: (i % 4) * 384 + 64, y: Math.floor(i / 4) * 320 + 64 };
    const perspectiveBadge = perspectiveBadgeByElement.get(el.id) ?? null;
    const size = computeSdElementCardSize(el, density, perspectiveBadge);
    nodes.push({
      id: el.id,
      kind: "sdElement",
      x: pos.x,
      y: pos.y,
      width: size.width,
      height: size.height,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: !isReadonly,
      connectable: !isReadonly,
      data: {
        type: "sdElement",
        element: el,
        density,
        accentKey: resolveElementAccentKey(el),
        iconKey: resolveElementIconKey(el),
        kindLabel: resolveElementKindLabel(el),
        perspectiveBadge,
        diagnosticCount: diagCountByElement.get(el.id) ?? 0,
        hasChildren: childParentSet.has(el.id),
      },
    });
  }

  // 3. Deployment nodes (when activeView is a deployment view)
  if (activeView?.viewType === "deployment") {
    for (let i = 0; i < model.deploymentNodes.length; i++) {
      const dn = model.deploymentNodes[i]!;
      const pos = positionsById.get(dn.id) ?? { x: (i % 3) * 340 + 64, y: Math.floor(i / 3) * 260 + 64 };
      const hostedServices = model.deploymentPlacements
        .filter((p) => p.deploymentNodeId === dn.id)
        .map((p) => ({
          name: elMap.get(p.elementId)?.name ?? p.elementId,
          replicas: p.replicas,
          scalingMode: p.scalingMode,
        }));
      const kindMeta = DEPLOYMENT_NODE_KIND_MAP.get(dn.nodeKind);
      const size = computeSdDeploymentCardSize(dn, hostedServices.length);
      nodes.push({
        id: dn.id,
        kind: "sdDeployment",
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
        zIndex: 10,
        isContainer: false,
        selectable: true,
        draggable: !isReadonly,
        connectable: !isReadonly,
        data: {
          type: "sdDeployment",
          node: dn,
          iconKey: (kindMeta?.iconKey as SdIconKey | undefined) ?? "cloud",
          kindLabel: (kindMeta?.label ?? dn.nodeKind.replace(/_/g, " ")).toUpperCase(),
          hostedServices,
        },
      });
    }
  }

  // 4. Annotation sticky notes
  for (const note of activeView?.notes ?? []) {
    const pos = positionsById.get(note.id) ?? { x: note.x, y: note.y };
    nodes.push({
      id: note.id,
      kind: "sdNote",
      x: pos.x,
      y: pos.y,
      width: Math.max(140, note.width || 220),
      height: Math.max(76, note.height || 100),
      zIndex: 12,
      isContainer: false,
      selectable: true,
      draggable: !isReadonly,
      connectable: false,
      data: {
        type: "sdNote",
        note,
      },
    });
  }

  // 5. Routed relationship connectors
  for (const rel of visibleRelationships) {
    const routed = routedById.get(rel.id);
    if (!routed) continue;
    const srcEl = elMap.get(rel.sourceElementId);
    const tgtEl = elMap.get(rel.targetElementId);
    const crossesTrustBoundary = Boolean(
      srcEl &&
        tgtEl &&
        srcEl.trustBoundaryId !== tgtEl.trustBoundaryId &&
        (srcEl.trustBoundaryId || tgtEl.trustBoundaryId),
    );
    const estW = Math.max(64, estimateSdEdgeLabelWidth(rel, labelMode === "none" ? "compact" : labelMode));
    const pillH = 24;
    const labelRect: Rect = {
      x: routed.labelX - estW / 2,
      y: routed.labelY - pillH / 2,
      width: estW,
      height: pillH,
    };

    edges.push({
      id: rel.id,
      sourceId: rel.sourceElementId,
      targetId: rel.targetElementId,
      points: routed.points,
      path: routed.path,
      bridgesPath: routed.bridgesPath,
      bbox: computePolylineBBox(routed.points, 14),
      labelRect,
      zIndex: 5,
      interactive: true,
      data: {
        relationship: rel,
        routedPath: routed,
        crossesTrustBoundary,
        sourceAccentKey: srcEl ? resolveElementAccentKey(srcEl) : "blue",
        targetAccentKey: tgtEl ? resolveElementAccentKey(tgtEl) : "blue",
        sourceName: srcEl?.name,
        targetName: tgtEl?.name,
      },
    });
  }

  // 6. Compute tight union content bounds across all nodes and routed edges
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  for (const e of edges) {
    minX = Math.min(minX, e.bbox.x);
    minY = Math.min(minY, e.bbox.y);
    maxX = Math.max(maxX, e.bbox.x + e.bbox.width);
    maxY = Math.max(maxY, e.bbox.y + e.bbox.height);
  }

  const contentBounds: Rect | null =
    Number.isFinite(minX) && Number.isFinite(minY)
      ? { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
      : null;

  return {
    nodes,
    edges,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    edgeById: new Map(edges.map((e) => [e.id, e])),
    contentBounds,
    showGrid: activeView?.isGridVisible ?? true,
    gridSize: SD_GRID_SIZE,
  };
}

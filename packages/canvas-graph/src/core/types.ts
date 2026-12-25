export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type AnchorSide = "top" | "right" | "bottom" | "left";

export const AnchorPosition = {
  Top: "top",
  Right: "right",
  Bottom: "bottom",
  Left: "left",
} as const satisfies Record<string, AnchorSide>;

export interface CameraTransform {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export type DiagramAccentKey = "blue" | "teal" | "green" | "purple" | "orange" | "cyan" | "pink" | "slate";

export interface DiagramThemeTokens {
  readonly colorScheme: "light" | "dark";
  readonly backgroundBody: string;
  readonly backgroundSurface: string;
  readonly backgroundCard: string;
  readonly backgroundMuted: string;
  readonly border: string;
  readonly borderEmphasized: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textGray: string;
  readonly danger: string;
  readonly warning: string;
  readonly info: string;
  readonly onDanger: string;
  readonly onWarning: string;
  readonly onInfo: string;
  readonly accents: Readonly<Record<DiagramAccentKey, string>>;
  readonly fontSans: string;
  readonly radiusContainer: number;
}

export type CssVarCandidate = string | readonly string[];

export interface ThemeCssVarMap {
  readonly backgroundBody: CssVarCandidate;
  readonly backgroundSurface: CssVarCandidate;
  readonly backgroundCard: CssVarCandidate;
  readonly backgroundMuted: CssVarCandidate;
  readonly border: CssVarCandidate;
  readonly borderEmphasized: CssVarCandidate;
  readonly textPrimary: CssVarCandidate;
  readonly textSecondary: CssVarCandidate;
  readonly textGray: CssVarCandidate;
  readonly danger: CssVarCandidate;
  readonly warning: CssVarCandidate;
  readonly info: CssVarCandidate;
  readonly onDanger: CssVarCandidate;
  readonly onWarning: CssVarCandidate;
  readonly onInfo: CssVarCandidate;
  readonly fontSans: CssVarCandidate;
  readonly radiusContainer: CssVarCandidate;
  readonly accents: Readonly<Record<DiagramAccentKey, CssVarCandidate>>;
}

export interface ThemeResolverOptions {
  readonly cssVarMap?: Partial<Omit<ThemeCssVarMap, "accents">> & {
    readonly accents?: Partial<Record<DiagramAccentKey, CssVarCandidate>>;
  };
  readonly colorScheme?: "light" | "dark";
  readonly defaults?: Partial<Omit<DiagramThemeTokens, "accents">> & {
    readonly accents?: Partial<Record<DiagramAccentKey, string>>;
  };
  readonly overrides?: Partial<Omit<DiagramThemeTokens, "accents">> & {
    readonly accents?: Partial<Record<DiagramAccentKey, string>>;
  };
  readonly themeScopeSelector?: string;
}

export type VectorIconNode = readonly [tag: string, attrs: Record<string, string | number | undefined>];

export interface VectorIconDefinition {
  readonly nodes: readonly VectorIconNode[];
  readonly viewBoxSize?: number;
}

export interface StructuralRenderIcon {
  readonly render: (
    props: Record<string, unknown>,
    ref: null,
  ) => { readonly props?: { readonly iconNode?: readonly VectorIconNode[] } } | null;
}

export interface StructuralExoticIcon {
  readonly $$typeof: symbol;
}

export type VectorIconSource =
  | readonly VectorIconNode[]
  | VectorIconDefinition
  | StructuralRenderIcon
  | StructuralExoticIcon;

export interface DiagramNodeEntry<TData = unknown> {
  readonly id: string;
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly zIndex: number;
  readonly isContainer: boolean;
  readonly selectable: boolean;
  readonly draggable: boolean;
  readonly connectable: boolean;
  readonly data: TData;
}

export interface DiagramEdgeEntry<TData = unknown> {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly points: readonly Point2D[];
  readonly path: string;
  readonly bridgesPath?: string;
  readonly bbox: Rect;
  readonly labelRect: Rect | null;
  readonly zIndex: number;
  readonly interactive: boolean;
  readonly data: TData;
}

export interface DiagramScene<TNodeData = unknown, TEdgeData = unknown> {
  readonly nodes: readonly DiagramNodeEntry<TNodeData>[];
  readonly edges: readonly DiagramEdgeEntry<TEdgeData>[];
  readonly nodeById: ReadonlyMap<string, DiagramNodeEntry<TNodeData>>;
  readonly edgeById: ReadonlyMap<string, DiagramEdgeEntry<TEdgeData>>;
  readonly contentBounds: Rect | null;
  readonly showGrid: boolean;
  readonly gridSize: number;
}

export type HitTarget =
  | { readonly kind: "none" }
  | { readonly kind: "node-action"; readonly nodeId: string; readonly actionId: string; readonly cursor: string }
  | { readonly kind: "handle"; readonly nodeId: string; readonly side: AnchorSide }
  | { readonly kind: "node"; readonly nodeId: string }
  | { readonly kind: "edge-label"; readonly edgeId: string }
  | { readonly kind: "edge"; readonly edgeId: string }
  | { readonly kind: "container"; readonly nodeId: string };

export interface NodeActionHitRect {
  readonly actionId: string;
  readonly rect: Rect;
  readonly cursor: string;
}

export interface ConnectionPreviewState {
  readonly sourceNodeId: string;
  readonly sourceSide: AnchorSide;
  readonly sourcePoint: Point2D;
  readonly pointerWorld: Point2D;
  readonly targetNodeId: string | null;
  readonly targetSide: AnchorSide | null;
}

export interface MarqueeState {
  readonly startWorld: Point2D;
  readonly currentWorld: Point2D;
  readonly rect: Rect;
}

export interface DragEdgeOverride {
  readonly path: string;
  readonly points: readonly Point2D[];
  readonly labelX: number;
  readonly labelY: number;
}

export interface DrawFrameContext {
  readonly ctx: CanvasRenderingContext2D;
  readonly camera: CameraTransform;
  readonly viewport: ViewportSize;
  readonly theme: DiagramThemeTokens;
  readonly animationClockMs: number;
  readonly prefersReducedMotion: boolean;
  readonly isExport: boolean;
  readonly isViewportMoving: boolean;
  readonly dragOffsets: ReadonlyMap<string, Point2D>;
  readonly hoveredHandle: { readonly nodeId: string; readonly side: AnchorSide } | null;
  readonly connectionPreview: ConnectionPreviewState | null;
}

export interface DiagramRendererDelegate<TNodeData = unknown, TEdgeData = unknown> {
  drawBackground?: (frame: DrawFrameContext, scene: DiagramScene<TNodeData, TEdgeData>) => void;
  drawContainer: (frame: DrawFrameContext, node: DiagramNodeEntry<TNodeData>) => void;
  drawEdge: (frame: DrawFrameContext, edge: DiagramEdgeEntry<TEdgeData>) => void;
  drawNode: (frame: DrawFrameContext, node: DiagramNodeEntry<TNodeData>) => void;
  drawEdgeLabel: (frame: DrawFrameContext, edge: DiagramEdgeEntry<TEdgeData>) => void;
  drawConnectionPreview?: (frame: DrawFrameContext, preview: ConnectionPreviewState) => void;
  drawMinimapNode: (
    ctx: CanvasRenderingContext2D,
    node: DiagramNodeEntry<TNodeData>,
    theme: DiagramThemeTokens,
  ) => void;
  isEdgeDimmed: (edge: DiagramEdgeEntry<TEdgeData>) => boolean;
  isEdgeFocused: (edge: DiagramEdgeEntry<TEdgeData>) => boolean;
  isEdgeLabelVisible: (edge: DiagramEdgeEntry<TEdgeData>) => boolean;
  getNodeActionRects?: (node: DiagramNodeEntry<TNodeData>) => readonly NodeActionHitRect[];
  getDragEdgeOverride?: (
    edge: DiagramEdgeEntry<TEdgeData>,
    dragOffsets: ReadonlyMap<string, Point2D>,
  ) => DragEdgeOverride | null;
}

export interface DiagramInteractionCallbacks {
  onHoverNode: (nodeId: string | null) => void;
  onHoverEdge: (edgeId: string | null) => void;
  onSelectNodes: (nodeIds: readonly string[], opts: { additive: boolean }) => void;
  onSelectEdge: (edgeId: string) => void;
  onEdgeContextMenu?: (
    edgeId: string,
    info: { readonly screenPoint: Point2D; readonly clientPoint: Point2D },
  ) => void;
  onClearSelection: () => void;
  onNodeAction: (nodeId: string, actionId: string) => void;
  onNodeDoubleClick: (nodeId: string) => void;
  onDragStart: (nodeIds: readonly string[]) => void;
  onDragMove?: (nodeIds: readonly string[], delta: Point2D) => void;
  onDragEnd: (finalPositions: ReadonlyMap<string, Point2D>, movedIds: ReadonlySet<string>) => void;
  onDragCancel: () => void;
  onConnect: (sourceNodeId: string, targetNodeId: string, sourceSide: AnchorSide, targetSide: AnchorSide) => void;
  onMoveStart: (isUserInitiated: boolean) => void;
  onMoveEnd: (camera: CameraTransform) => void;
}

export interface DiagramCanvasHostHandle {
  fitView(opts?: { padding?: number; maxZoom?: number; durationMs?: number }): void;
  zoomBy(factor: number, opts?: { screenPoint?: Point2D; durationMs?: number }): void;
  setZoom(zoom: number, opts?: { screenPoint?: Point2D; durationMs?: number }): void;
  focusBounds(
    bounds: Rect,
    opts?: { instant?: boolean; sidePadPx?: number; topPadPx?: number; bottomReservePx?: number; maxZoom?: number },
  ): void;
  getCamera(): CameraTransform;
  setCamera(camera: CameraTransform, opts?: { notifyMove?: boolean }): void;
  getViewportSize(): ViewportSize;
  hitTestAtScreen(screenPoint: Point2D, opts?: { includeDimmedEdges?: boolean; allowHandles?: boolean }): HitTarget;
  markDirty(): void;
  getThemeTokens(): DiagramThemeTokens;
}

export function getNodeHandlePosition(
  node: Pick<DiagramNodeEntry, "x" | "y" | "width" | "height">,
  side: AnchorSide,
): Point2D {
  switch (side) {
    case "left":
      return { x: node.x, y: node.y + node.height / 2 };
    case "right":
      return { x: node.x + node.width, y: node.y + node.height / 2 };
    case "top":
      return { x: node.x + node.width / 2, y: node.y };
    case "bottom":
      return { x: node.x + node.width / 2, y: node.y + node.height };
  }
}

export function clampDpr(rawDpr: number | undefined): number {
  const safe = typeof rawDpr === "number" && Number.isFinite(rawDpr) ? rawDpr : 1;
  return Math.min(Math.max(safe, 1), 3);
}

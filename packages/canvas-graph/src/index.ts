export {
  AnchorPosition,
  clampDpr,
  getNodeHandlePosition,
  type AnchorSide,
  type CameraTransform,
  type ConnectionPreviewState,
  type CssVarCandidate,
  type DiagramAccentKey,
  type DiagramCanvasHostHandle,
  type DiagramEdgeEntry,
  type DiagramInteractionCallbacks,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
  type DiagramThemeTokens,
  type DragEdgeOverride,
  type DrawFrameContext,
  type HitTarget,
  type MarqueeState,
  type NodeActionHitRect,
  type Point2D,
  type Rect,
  type StructuralExoticIcon,
  type StructuralRenderIcon,
  type ThemeCssVarMap,
  type ThemeResolverOptions,
  type VectorIconDefinition,
  type VectorIconNode,
  type VectorIconSource,
  type ViewportSize,
} from "./core/types.js";

export {
  CameraAnimator,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  clampZoom,
  computeFitBoundsCamera,
  computeFocusBoundsCamera,
  getVisibleWorldBounds,
  screenToWorld,
  worldRectToScreenRect,
  worldToScreen,
  zoomAtPoint,
  type CameraTweenState,
} from "./core/camera.js";

export {
  SpatialGrid,
  createSpatialGrid,
  distanceToPolylineSq,
  distanceToSegmentSq,
  pointInRect,
  rectsIntersect,
  type HitTestOptions,
  type VisibleSceneSlice,
} from "./core/spatial-index.js";

export { RenderScheduler, type RenderSchedulerOptions } from "./core/render-scheduler.js";

export {
  InteractionController,
  type GestureMode,
  type InteractionControllerContext,
  type PointerInput,
  type WheelInput,
} from "./core/interaction-controller.js";

export {
  DEFAULT_THEME_SCOPE_SELECTOR,
  DEFAULT_THEME_VAR_MAP,
  FALLBACK_DARK_THEME,
  FALLBACK_LIGHT_THEME,
  mixColors,
  observeThemeChanges,
  resolveThemeTokens,
  withAlpha,
} from "./core/theme-resolver.js";

export {
  drawArrowhead,
  drawDotGrid,
  drawPillBadge,
  drawVectorIcon,
  getCachedEdgePaths,
  getCachedVectorIcon,
  strokeEdgePath,
  tracePolylineFallback,
  traceRoundedRect,
  traceTopRoundedRect,
  truncateTextToWidth,
  wrapTextClamped,
  type CachedEdgePaths,
  type CachedVectorIcon,
} from "./core/canvas-primitives.js";

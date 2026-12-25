import {
  drawPillBadge,
  drawVectorIcon,
  getNodeHandlePosition,
  mixColors,
  strokeEdgePath,
  traceRoundedRect,
  traceTopRoundedRect,
  truncateTextToWidth,
  withAlpha,
  wrapTextClamped,
  type AnchorSide,
  type ConnectionPreviewState,
  type DiagramEdgeEntry,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
  type DiagramThemeTokens,
  type DragEdgeOverride,
  type DrawFrameContext,
  type NodeActionHitRect,
  type Point2D,
} from "@speckit-studio/canvas-graph";
import { X } from "lucide-react";
import type { ErdCanvasStoreApi, ErdCanvasStoreState } from "./canvas-store/erd-canvas-store";
import {
  ERD_TABLE_BODY_PAD_Y,
  type ErdDomainSceneData,
  type ErdNoteSceneData,
  type ErdSceneEdgeData,
  type ErdSceneNodeData,
  type ErdTableSceneData,
} from "./erd-canvas-scene";
import { buildObstacleSafeCurvedPath, routeFastErdDragEdge, type NodeBox } from "./erd-edge-routing";
import { resolveErdAccentColor, type CrowFootMarkerKind } from "./erd-visual-tokens";

const HANDLE_SIDES: readonly AnchorSide[] = ["left", "right", "top", "bottom"];
const ZERO_POINT: Point2D = { x: 0, y: 0 };

/**
 * Draws an analytical Crow's Foot cardinality marker (`one`, `zero-one`, `many`, `zero-many`)
 * anchored at `tip` on the table border, extending into the line along `inwardAngleRad`.
 * Geometry mirrors the Astryx Studio SVG marker coordinates for pixel-accurate parity at any zoom/DPI.
 */
export function drawCrowFootMarker(
  ctx: CanvasRenderingContext2D,
  kind: CrowFootMarkerKind,
  tip: Point2D,
  inwardAngleRad: number,
  strokeColor: string,
  fillBgColor: string,
  lineWidth: number,
): void {
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(inwardAngleRad);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([]);

  switch (kind) {
    case "one": {
      // Mandatory One (||): two crisp perpendicular ticks at x = 6 and x = 10.5 inward from border
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(10.5, 0);
      ctx.moveTo(6, -4.5);
      ctx.lineTo(6, 4.5);
      ctx.moveTo(10.5, -4.5);
      ctx.lineTo(10.5, 4.5);
      ctx.stroke();
      break;
    }
    case "zero-one": {
      // Optional One (o|): perpendicular tick near border (x = 8) + open circle further inward (x = 15.5)
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(12.5, 0);
      ctx.moveTo(8, -4.5);
      ctx.lineTo(8, 4.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(15.5, 0, 3, 0, Math.PI * 2);
      ctx.fillStyle = fillBgColor;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case "many": {
      // Mandatory Many (|<): crow's foot fork opening onto table border + perpendicular tick behind (x = 16)
      ctx.beginPath();
      ctx.moveTo(0.5, -5);
      ctx.lineTo(11.5, 0);
      ctx.lineTo(0.5, 5);
      ctx.moveTo(0.5, 0);
      ctx.lineTo(16, 0);
      ctx.moveTo(16, -4.5);
      ctx.lineTo(16, 4.5);
      ctx.stroke();
      break;
    }
    case "zero-many": {
      // Optional Many (o<): crow's foot fork opening onto table border + open circle behind (x = 18.5)
      ctx.beginPath();
      ctx.moveTo(0.5, -5);
      ctx.lineTo(11.5, 0);
      ctx.lineTo(0.5, 5);
      ctx.moveTo(0.5, 0);
      ctx.lineTo(15.5, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(18.5, 0, 3, 0, Math.PI * 2);
      ctx.fillStyle = fillBgColor;
      ctx.fill();
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function computeEndpointInwardAngle(points: readonly Point2D[], isSource: boolean): number | null {
  if (points.length < 2) return null;
  if (isSource) {
    const start = points[0]!;
    for (let i = 1; i < points.length; i++) {
      const next = points[i]!;
      if (Math.hypot(next.x - start.x, next.y - start.y) > 0.5) {
        return Math.atan2(next.y - start.y, next.x - start.x);
      }
    }
    return null;
  }
  const end = points[points.length - 1]!;
  for (let i = points.length - 2; i >= 0; i--) {
    const prev = points[i]!;
    if (Math.hypot(prev.x - end.x, prev.y - end.y) > 0.5) {
      return Math.atan2(prev.y - end.y, prev.x - end.x);
    }
  }
  return null;
}

export interface CreateErdCanvasPainterParams {
  readonly storeApi: ErdCanvasStoreApi;
  readonly getScene: () => DiagramScene<ErdSceneNodeData, ErdSceneEdgeData>;
}

/**
 * Pure Canvas 2D renderer delegate for the ERD interactive workspace.
 * Reads volatile hover/selection/focus/spotlight/routingStyle state imperatively from
 * `storeApi.getState()` inside `draw*` so React triggers 0 re-renders on hover/pan/zoom.
 */
export function createErdCanvasPainter(
  params: CreateErdCanvasPainterParams,
): DiagramRendererDelegate<ErdSceneNodeData, ErdSceneEdgeData> {
  const { storeApi, getScene } = params;

  /**
   * Resolves live drag offset for a node, including inherited domain-frame drag offset
   * when an `erdDomain` container is being dragged with its member tables.
   */
  const resolveEffectiveDragOffset = (
    node: DiagramNodeEntry<ErdSceneNodeData>,
    dragOffsets: ReadonlyMap<string, Point2D>,
  ): Point2D => {
    const direct = dragOffsets.get(node.id);
    if (direct) return direct;
    if (dragOffsets.size === 0 || node.data.type !== "erdTable" || !node.data.domainId) {
      return ZERO_POINT;
    }
    const scene = getScene();
    for (const [dragId, offset] of dragOffsets) {
      const dragged = scene.nodeById.get(dragId);
      if (dragged?.data.type === "erdDomain" && dragged.data.domainId === node.data.domainId) {
        return offset;
      }
    }
    return ZERO_POINT;
  };

  const computeEdgeVisualFlags = (edge: DiagramEdgeEntry<ErdSceneEdgeData>, state: ErdCanvasStoreState) => {
    const isHovered = state.hoveredEdgeId === edge.id;
    const isSelected = state.selectedEdgeId === edge.id;
    const isSpotlighted = state.spotlight.isActive && state.spotlight.relationshipIds.has(edge.id);
    const isSpotlightDimmed = state.spotlight.isActive && !isSpotlighted;
    const isFocusDimmed =
      Boolean(state.focusNeighborhood) &&
      (!state.focusNeighborhood!.has(edge.sourceId) || !state.focusNeighborhood!.has(edge.targetId));
    const isFocused = isHovered || isSelected || isSpotlighted;
    const isDimmed = !isFocused && (isSpotlightDimmed || isFocusDimmed);
    return { isHovered, isSelected, isFocused, isDimmed };
  };

  const drawDomainFrame = (
    frame: DrawFrameContext,
    node: DiagramNodeEntry<ErdSceneNodeData>,
    data: ErdDomainSceneData,
  ) => {
    const { ctx, theme, dragOffsets } = frame;
    const offset = resolveEffectiveDragOffset(node, dragOffsets);
    const x = node.x + offset.x;
    const y = node.y + offset.y;
    const w = node.width;
    const h = node.height;
    const accent = resolveErdAccentColor(data.colorToken, theme);

    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, theme.radiusContainer);
    ctx.fillStyle = mixColors(accent, theme.backgroundSurface, theme.colorScheme === "dark" ? 0.1 : 0.07);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top-left domain label pill (drag handle visual)
    const pillX = x + 12;
    const pillY = y + 8;
    const pillFont = `600 12px ${theme.fontSans}`;
    ctx.font = pillFont;
    const maxLabelW = Math.max(48, w - 40);
    const displayLabel = truncateTextToWidth(ctx, data.label, maxLabelW, pillFont);
    const pillW = Math.ceil(ctx.measureText(displayLabel).width + 16);
    const pillH = 24;

    traceRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
    ctx.fillStyle = theme.backgroundCard;
    ctx.fill();
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(displayLabel, pillX + 8, pillY + pillH / 2 + 0.5);
    ctx.restore();
  };

  const drawTableCard = (
    frame: DrawFrameContext,
    node: DiagramNodeEntry<ErdSceneNodeData>,
    data: ErdTableSceneData,
  ) => {
    const { ctx, theme, dragOffsets, hoveredHandle, connectionPreview, isExport } = frame;
    const state = storeApi.getState();
    const offset = resolveEffectiveDragOffset(node, dragOffsets);
    const x = node.x + offset.x;
    const y = node.y + offset.y;
    const w = node.width;
    const h = node.height;
    const radius = theme.radiusContainer;

    const isSelected = !isExport && state.selectedTableId === node.id;
    const isHovered = !isExport && state.hoveredTableId === node.id;
    const isConnectTarget = !isExport && connectionPreview?.targetNodeId === node.id;
    const isFocusDimmed = !isExport && Boolean(state.focusNeighborhood && !state.focusNeighborhood.has(node.id));
    const isSpotlightDimmed = !isExport && state.spotlight.isActive && !state.spotlight.tableIds.has(node.id);
    const isSpotlightHighlighted =
      !isExport && state.spotlight.isActive && state.spotlight.isSingleEdge && state.spotlight.tableIds.has(node.id);
    const isDimmed = isFocusDimmed || isSpotlightDimmed;
    const isHighlighted = isSelected || isSpotlightHighlighted || isConnectTarget;
    const accent = resolveErdAccentColor(data.domainColorToken, theme);

    ctx.save();
    if (isDimmed) {
      ctx.globalAlpha = 0.28;
    }

    // 1. Card elevation shadow + base surface
    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.save();
    if (theme.colorScheme === "dark") {
      ctx.shadowColor = isHighlighted ? "rgba(0, 0, 0, 0.55)" : "rgba(0, 0, 0, 0.36)";
      ctx.shadowBlur = isHighlighted ? 14 : 8;
      ctx.shadowOffsetY = isHighlighted ? 4 : 2;
    } else {
      ctx.shadowColor = isHighlighted ? "rgba(0, 0, 0, 0.14)" : "rgba(0, 0, 0, 0.08)";
      ctx.shadowBlur = isHighlighted ? 12 : 6;
      ctx.shadowOffsetY = isHighlighted ? 3 : 2;
    }
    ctx.fillStyle = theme.backgroundCard;
    ctx.fill();
    ctx.restore();

    // 2. Clipped interior (top accent bar + muted header + column list)
    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();

    // Header surface
    traceTopRoundedRect(ctx, x, y, w, data.headerHeight, radius);
    ctx.fillStyle = theme.backgroundMuted;
    ctx.fill();

    // 3px top domain accent bar
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, w, 3);

    // Header bottom divider
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + data.headerHeight);
    ctx.lineTo(x + w, y + data.headerHeight);
    ctx.stroke();

    // Right-aligned header badges (error / warning / domain)
    const badgeFont = `500 10px ${theme.fontSans}`;
    ctx.font = badgeFont;
    let rightEdge = x + w - 10;
    const badgeH = 18;
    const badgeY = y + 3 + (data.headerHeight - 3 - badgeH) / 2;

    const drawRightBadge = (label: string, bg: string, color: string, border?: string) => {
      const paddingX = 6;
      const bw = Math.min(84, Math.ceil(ctx.measureText(label).width + paddingX * 2));
      const bx = rightEdge - bw;
      drawPillBadge(ctx, {
        x: bx,
        y: badgeY,
        label,
        bg,
        border,
        color,
        font: badgeFont,
        paddingX,
        height: badgeH,
        maxWidth: 84,
      });
      rightEdge = bx - 4;
    };

    if (data.warningCount > 0) {
      drawRightBadge(`W:${data.warningCount}`, theme.warning, theme.onWarning);
    }
    if (data.errorCount > 0) {
      drawRightBadge(`E:${data.errorCount}`, theme.danger, theme.onDanger);
    }
    if (data.domainName) {
      drawRightBadge(data.domainName, theme.backgroundSurface, theme.textSecondary, theme.border);
    }

    // Left-aligned table title
    const titleFont = `600 12px ${theme.fontSans}`;
    ctx.font = titleFont;
    const maxTitleW = Math.max(48, rightEdge - (x + 10) - 4);
    const titleText = truncateTextToWidth(ctx, data.table.name, maxTitleW, titleFont);
    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(titleText, x + 10, y + 3 + (data.headerHeight - 3) / 2 + 0.5);

    // Body content by density mode
    if (data.density === "header") {
      const sumY = y + data.headerHeight + 13;
      const sumFont = `400 10.5px ${theme.fontSans}`;
      ctx.font = sumFont;
      ctx.fillStyle = theme.textSecondary;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(`${data.totalColumnCount} cols`, x + 10, sumY);
      ctx.textAlign = "right";
      ctx.fillText(`${data.fkColumnCount} FKs`, x + w - 10, sumY);
    } else {
      const keyFont = `700 9.5px ${theme.fontSans}`;
      const colRegularFont = `400 10.5px ${theme.fontSans}`;
      const colPkFont = `600 10.5px ${theme.fontSans}`;
      const typeFont = `400 10px ${theme.fontSans}`;
      const nullFont = `500 8.5px ${theme.fontSans}`;

      for (let i = 0; i < data.visibleColumns.length; i++) {
        const col = data.visibleColumns[i]!;
        const rowTop = y + col.rowTopOffset;
        const rowMid = rowTop + col.rowHeight / 2;
        const isLast = i === data.visibleColumns.length - 1 && data.hiddenColumnCount === 0;

        if (!isLast) {
          ctx.strokeStyle = theme.border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, rowTop + col.rowHeight);
          ctx.lineTo(x + w, rowTop + col.rowHeight);
          ctx.stroke();
        }

        // Right cluster: NULL/NN + formatted type
        ctx.textBaseline = "middle";
        ctx.font = nullFont;
        const nullLabel = col.isNullable ? "NULL" : "NN";
        const nullW = Math.ceil(ctx.measureText(nullLabel).width);
        ctx.fillStyle = theme.textSecondary;
        ctx.textAlign = "right";
        ctx.fillText(nullLabel, x + w - 10, rowMid + 0.5);

        ctx.font = typeFont;
        const maxTypeW = 92;
        const typeText = truncateTextToWidth(ctx, col.typeText, maxTypeW, typeFont);
        const typeW = Math.ceil(ctx.measureText(typeText).width);
        const typeRightX = x + w - 10 - nullW - 5;
        ctx.fillStyle = theme.textSecondary;
        ctx.textAlign = "right";
        ctx.fillText(typeText, typeRightX, rowMid + 0.5);

        // Left cluster: PK / FK tags + column name
        let leftX = x + 10;
        ctx.textAlign = "left";
        if (col.isPrimaryKey) {
          ctx.font = keyFont;
          ctx.fillStyle = theme.accents.blue;
          ctx.fillText("PK", leftX, rowMid + 0.5);
          leftX += Math.ceil(ctx.measureText("PK").width) + 4;
        }
        if (col.isForeignKey) {
          ctx.font = keyFont;
          ctx.fillStyle = theme.textSecondary;
          ctx.fillText("FK", leftX, rowMid + 0.5);
          leftX += Math.ceil(ctx.measureText("FK").width) + 4;
        }

        const nameFont = col.isPrimaryKey ? colPkFont : colRegularFont;
        ctx.font = nameFont;
        const maxNameW = Math.max(32, typeRightX - typeW - 6 - leftX);
        const colName = truncateTextToWidth(ctx, col.name, maxNameW, nameFont);
        ctx.fillStyle = theme.textPrimary;
        ctx.fillText(colName, leftX, rowMid + 0.5);
      }

      if (data.hiddenColumnCount > 0) {
        const footerTop =
          y + data.headerHeight + ERD_TABLE_BODY_PAD_Y + data.visibleColumns.length * 24;
        ctx.font = `400 10px ${theme.fontSans}`;
        ctx.fillStyle = theme.textSecondary;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(`+${data.hiddenColumnCount} more columns`, x + 10, footerTop + 12);
      }
    }

    ctx.restore(); // end clip

    // 3. Outer border
    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = isHighlighted ? accent : isHovered ? theme.borderEmphasized : theme.border;
    ctx.lineWidth = isHighlighted ? 2 : 1;
    ctx.stroke();

    // 4. Four-side anchor handles when hovered, selected, or connecting
    const showHandles = !isExport && !data.isReadonly && (isSelected || isHovered || isConnectTarget);
    if (showHandles) {
      const shiftedBox = { x, y, width: w, height: h };
      for (const side of HANDLE_SIDES) {
        const hp = getNodeHandlePosition(shiftedBox, side);
        const isActiveHandle =
          (hoveredHandle?.nodeId === node.id && hoveredHandle.side === side) ||
          (isConnectTarget && connectionPreview?.targetSide === side);
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, isActiveHandle ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.strokeStyle = theme.backgroundCard;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  const drawNoteCard = (
    frame: DrawFrameContext,
    node: DiagramNodeEntry<ErdSceneNodeData>,
    data: ErdNoteSceneData,
  ) => {
    const { ctx, theme, dragOffsets, isExport } = frame;
    const state = storeApi.getState();
    const offset = resolveEffectiveDragOffset(node, dragOffsets);
    const x = node.x + offset.x;
    const y = node.y + offset.y;
    const w = node.width;
    const h = node.height;
    const radius = theme.radiusContainer;
    const isSelected = !isExport && state.selectedNoteId === node.id;
    const accent = resolveErdAccentColor(data.colorToken, theme);
    const noteBg = mixColors(theme.warning, theme.backgroundCard, theme.colorScheme === "dark" ? 0.14 : 0.16);
    const noteBorder = isSelected ? accent : mixColors(theme.warning, theme.border, 0.45);

    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.save();
    ctx.shadowColor = theme.colorScheme === "dark" ? "rgba(0, 0, 0, 0.35)" : "rgba(0, 0, 0, 0.08)";
    ctx.shadowBlur = isSelected ? 12 : 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = noteBg;
    ctx.fill();
    ctx.restore();

    ctx.save();
    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
    // 4px left accent stripe
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, 4, h);

    // Header "NOTE" + optional delete button
    ctx.font = `600 9px ${theme.fontSans}`;
    ctx.fillStyle = theme.textSecondary;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText("NOTE", x + 12, y + 14);

    if (!data.isReadonly && !isExport) {
      const bx = x + w - 22;
      const by = y + 8;
      drawVectorIcon(ctx, X, bx, by, 12, theme.textSecondary, 2);
    }

    // Wrapped note text
    const bodyFont = `400 11px ${theme.fontSans}`;
    ctx.font = bodyFont;
    ctx.fillStyle = data.text ? theme.textPrimary : theme.textSecondary;
    ctx.textBaseline = "top";
    const lines = wrapTextClamped(
      ctx,
      data.text || "Double-click to edit note",
      Math.max(60, w - 22),
      Math.max(2, Math.floor((h - 28) / 15)),
      bodyFont,
    );
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i]!, x + 12, y + 26 + i * 15);
    }
    ctx.restore();

    traceRoundedRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = noteBorder;
    ctx.lineWidth = isSelected ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();
  };

  const getDragEdgeOverride = (
    edge: DiagramEdgeEntry<ErdSceneEdgeData>,
    dragOffsets: ReadonlyMap<string, Point2D>,
  ): DragEdgeOverride | null => {
    if (dragOffsets.size === 0) return null;
    const scene = getScene();
    const srcNode = scene.nodeById.get(edge.sourceId);
    const tgtNode = scene.nodeById.get(edge.targetId);
    if (!srcNode || !tgtNode) return null;

    const srcOff = resolveEffectiveDragOffset(srcNode, dragOffsets);
    const tgtOff = resolveEffectiveDragOffset(tgtNode, dragOffsets);
    if (srcOff === ZERO_POINT && tgtOff === ZERO_POINT) return null;

    const sourceBox: NodeBox = {
      id: srcNode.id,
      x: srcNode.x + srcOff.x,
      y: srcNode.y + srcOff.y,
      width: srcNode.width,
      height: srcNode.height,
    };
    const targetBox: NodeBox = {
      id: tgtNode.id,
      x: tgtNode.x + tgtOff.x,
      y: tgtNode.y + tgtOff.y,
      width: tgtNode.width,
      height: tgtNode.height,
    };
    const fast = routeFastErdDragEdge({ sourceBox, targetBox });
    const routingStyle = storeApi.getState().routingStyle;
    const path =
      routingStyle === "bezier" ? buildObstacleSafeCurvedPath(fast.routed.points) : fast.routed.path;
    return {
      path,
      points: fast.routed.points,
      labelX: fast.routed.labelX,
      labelY: fast.routed.labelY,
    };
  };

  const drawEdge = (frame: DrawFrameContext, edge: DiagramEdgeEntry<ErdSceneEdgeData>) => {
    const { ctx, theme, dragOffsets, isExport } = frame;
    const state = storeApi.getState();
    const flags = isExport
      ? { isHovered: false, isSelected: false, isFocused: false, isDimmed: false }
      : computeEdgeVisualFlags(edge, state);

    const override = getDragEdgeOverride(edge, dragOffsets);
    const points = override ? override.points : edge.points;
    const routingStyle = state.routingStyle;
    const mainPathStr = override
      ? override.path
      : routingStyle === "bezier"
        ? edge.data.curvedPath
        : edge.data.stepPath;
    const bridgesPathStr = override || routingStyle === "bezier" ? undefined : edge.data.bridgesPath;

    const strokeColor = flags.isFocused ? theme.accents.blue : theme.textSecondary;
    const lineWidth = flags.isFocused ? 2.1 : 1.5;

    ctx.save();
    if (flags.isDimmed) {
      ctx.globalAlpha = 0.16;
    }

    // Subtle casing halo behind focused edges for clarity over crossings
    if (flags.isFocused) {
      ctx.strokeStyle = theme.backgroundBody;
      ctx.lineWidth = lineWidth + 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([]);
      strokeEdgePath(ctx, mainPathStr, points, bridgesPathStr, false);
    }

    // Primary connector wire
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(edge.data.isOptional ? [6, 4] : []);
    strokeEdgePath(ctx, mainPathStr, points, bridgesPathStr, false);

    // Solid semicircular bridge hops (step routing only)
    if (bridgesPathStr) {
      ctx.setLineDash([]);
      strokeEdgePath(ctx, mainPathStr, points, bridgesPathStr, true);
    }

    // Analytical Crow's Foot markers at source (Parent) and target (Child) ends
    const srcAngle = computeEndpointInwardAngle(points, true);
    if (srcAngle !== null && points.length >= 2) {
      drawCrowFootMarker(
        ctx,
        edge.data.sourceMarker,
        points[0]!,
        srcAngle,
        strokeColor,
        theme.backgroundBody,
        flags.isFocused ? 1.85 : 1.5,
      );
    }
    const tgtAngle = computeEndpointInwardAngle(points, false);
    if (tgtAngle !== null && points.length >= 2) {
      drawCrowFootMarker(
        ctx,
        edge.data.targetMarker,
        points[points.length - 1]!,
        tgtAngle,
        strokeColor,
        theme.backgroundBody,
        flags.isFocused ? 1.85 : 1.5,
      );
    }

    ctx.restore();
  };

  const drawEdgeLabel = (frame: DrawFrameContext, edge: DiagramEdgeEntry<ErdSceneEdgeData>) => {
    const { ctx, theme, dragOffsets, isExport } = frame;
    const state = storeApi.getState();
    const override = getDragEdgeOverride(edge, dragOffsets);
    const cx = override ? override.labelX : edge.data.labelAnchor.x;
    const cy = override ? override.labelY : edge.data.labelAnchor.y;
    const flags = isExport
      ? { isHovered: false, isSelected: false, isFocused: false, isDimmed: false }
      : computeEdgeVisualFlags(edge, state);

    const text = edge.data.badgeTarget
      ? `${edge.data.badgePrimary} → ${edge.data.badgeTarget}`
      : edge.data.badgePrimary;
    if (!text) return;

    const font = `500 10.5px ${theme.fontSans}`;
    ctx.save();
    ctx.font = font;
    const displayText = truncateTextToWidth(ctx, text, 236, font);
    const padX = 8;
    const pillH = 22;
    const pillW = Math.ceil(ctx.measureText(displayText).width + padX * 2);
    const px = cx - pillW / 2;
    const py = cy - pillH / 2;

    traceRoundedRect(ctx, px, py, pillW, pillH, pillH / 2);
    ctx.save();
    ctx.shadowColor = theme.colorScheme === "dark" ? "rgba(0, 0, 0, 0.45)" : "rgba(0, 0, 0, 0.1)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = flags.isFocused ? theme.accents.blue : theme.backgroundCard;
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = flags.isFocused ? theme.accents.blue : theme.borderEmphasized;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = flags.isFocused ? theme.onInfo : theme.textPrimary;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(displayText, cx, cy + 0.5);
    ctx.restore();
  };

  const drawConnectionPreview = (frame: DrawFrameContext, preview: ConnectionPreviewState) => {
    const { ctx, theme } = frame;
    ctx.save();
    ctx.strokeStyle = theme.accents.blue;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(preview.sourcePoint.x, preview.sourcePoint.y);
    ctx.lineTo(preview.pointerWorld.x, preview.pointerWorld.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = withAlpha(theme.accents.blue, 0.9);
    ctx.beginPath();
    ctx.arc(preview.pointerWorld.x, preview.pointerWorld.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawMinimapNode = (
    ctx: CanvasRenderingContext2D,
    node: DiagramNodeEntry<ErdSceneNodeData>,
    theme: DiagramThemeTokens,
  ) => {
    if (node.data.type === "erdDomain") {
      const accent = resolveErdAccentColor(node.data.colorToken, theme);
      ctx.fillStyle = withAlpha(accent, 0.12);
      ctx.strokeStyle = withAlpha(accent, 0.5);
      ctx.lineWidth = 2;
      ctx.fillRect(node.x, node.y, node.width, node.height);
      ctx.strokeRect(node.x, node.y, node.width, node.height);
      return;
    }
    if (node.data.type === "erdNote") {
      ctx.fillStyle = withAlpha(theme.warning, 0.55);
      ctx.fillRect(node.x, node.y, node.width, node.height);
      return;
    }
    const accent = resolveErdAccentColor(node.data.domainColorToken, theme);
    ctx.fillStyle = withAlpha(accent, 0.72);
    ctx.fillRect(node.x, node.y, node.width, node.height);
  };

  return {
    drawContainer(frame, node) {
      if (node.data.type === "erdDomain") {
        drawDomainFrame(frame, node, node.data);
      }
    },
    drawNode(frame, node) {
      if (node.data.type === "erdTable") {
        drawTableCard(frame, node, node.data);
      } else if (node.data.type === "erdNote") {
        drawNoteCard(frame, node, node.data);
      }
    },
    drawEdge,
    drawEdgeLabel,
    drawConnectionPreview,
    drawMinimapNode,
    isEdgeDimmed(edge) {
      return computeEdgeVisualFlags(edge, storeApi.getState()).isDimmed;
    },
    isEdgeFocused(edge) {
      return computeEdgeVisualFlags(edge, storeApi.getState()).isFocused;
    },
    isEdgeLabelVisible(edge) {
      const state = storeApi.getState();
      return computeEdgeVisualFlags(edge, state).isFocused;
    },
    getNodeActionRects(node): readonly NodeActionHitRect[] {
      if (node.data.type === "erdNote" && !node.data.isReadonly) {
        return [
          {
            actionId: "delete-note",
            rect: node.data.deleteButtonRect,
            cursor: "pointer",
          },
        ];
      }
      return [];
    },
    getDragEdgeOverride,
  };
}

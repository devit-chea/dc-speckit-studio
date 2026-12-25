import { Layers, ShieldAlert, StickyNote, ZoomIn } from "lucide-react";
import {
  drawArrowhead,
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
  type DiagramThemeTokens,
  type DragEdgeOverride,
  type DrawFrameContext,
  type NodeActionHitRect,
  type Point2D,
} from "@speckit-studio/canvas-graph";
import type { SdCanvasStoreState } from "./canvas-store/sd-canvas-store";
import { pickSdFacingHandles } from "./sd-canvas-state";
import type {
  SdBoundarySceneData,
  SdDeploymentSceneData,
  SdElementSceneData,
  SdNoteSceneData,
  SdSceneEdgeData,
  SdSceneNodeData,
} from "./sd-canvas-scene";
import { routeFastDragEdge, type NodeBox } from "./sd-edge-routing";
import { resolveSdIcon } from "./sd-icon-registry";
import { resolveEdgeScenarioRole, resolveElementScenarioRole } from "./sd-scenario-presentation";
import {
  SD_EDGE_DASH_ARRAYS,
  SD_EDGE_DASH_LOOP_PERIOD,
  shouldShowSdEdgeLabelPill,
  type SdAccentKey,
  type SdConnectorLabelMode,
} from "./sd-visual-tokens";

const HANDLE_SIDES: readonly AnchorSide[] = ["left", "right", "top", "bottom"];
const EMPTY_STEP_BADGES: readonly string[] = [];

export interface SdVisualEmphasisSnapshot {
  readonly selectedNodeIds: ReadonlySet<string>;
  readonly selectedEdgeId: string | null;
  readonly hoveredElementId: string | null;
  readonly hoveredEdgeId: string | null;
  readonly spotlight: SdCanvasStoreState["spotlight"];
  readonly scenarioHighlight: SdCanvasStoreState["scenarioHighlight"];
  readonly labelMode: SdConnectorLabelMode;
  readonly isFlowAnimated: boolean;
  readonly isReadonly: boolean;
  readonly isPanTool: boolean;
}

export interface CreateSdPainterOptions {
  readonly getEmphasis: () => SdVisualEmphasisSnapshot;
  readonly getNodeBoxById: () => ReadonlyMap<string, NodeBox>;
}

function handleIdToSide(handleId: string): AnchorSide {
  if (handleId.endsWith("left")) return "left";
  if (handleId.endsWith("right")) return "right";
  if (handleId.endsWith("top")) return "top";
  return "bottom";
}

function resolveRestingStroke(theme: DiagramThemeTokens): string {
  return mixColors(theme.textGray, theme.backgroundBody, 0.68);
}

function resolveEdgeEmphasis(edge: DiagramEdgeEntry<SdSceneEdgeData>, em: SdVisualEmphasisSnapshot) {
  const id = edge.id;
  const rel = edge.data.relationship;
  const scenarioRole = resolveEdgeScenarioRole(em.scenarioHighlight, id);
  const flowStepBadges = em.scenarioHighlight.stepBadgesByRelationshipId.get(id) ?? EMPTY_STEP_BADGES;

  const isScenarioPresenting = scenarioRole !== "none";
  const isActiveFlowStep = scenarioRole === "active";
  const isCompletedTrail = scenarioRole === "completed";
  const isScenarioOverview = scenarioRole === "overview";

  const isSelectedEdge = em.selectedEdgeId === id;
  const isFocusedEdgeFromStore = isSelectedEdge || (em.spotlight.isSingleEdge && em.spotlight.focusedEdgeId === id);
  const isHighlightedFromStore = em.spotlight.isActive && em.spotlight.relationshipIds.has(id);
  const isSpotlightDimmed = em.spotlight.isActive && !em.spotlight.relationshipIds.has(id);
  const useTargetAccent = Boolean(em.spotlight.anchorElementId && rel.sourceElementId === em.spotlight.anchorElementId);

  const isFocusedEdge = Boolean(isSelectedEdge || isActiveFlowStep || isFocusedEdgeFromStore);
  const isActive = Boolean(isFocusedEdge || isScenarioOverview || (!isScenarioPresenting && isHighlightedFromStore));
  const isDimmed = isScenarioPresenting
    ? scenarioRole === "dimmed" && !isFocusedEdge
    : Boolean(isSpotlightDimmed && !isActive);

  const accentKey: SdAccentKey = useTargetAccent ? edge.data.targetAccentKey : edge.data.sourceAccentKey;

  return {
    isFocusedEdge,
    isActive,
    isDimmed,
    isCompletedTrail,
    isActiveFlowStep,
    flowStepBadges,
    accentKey,
  };
}

function getElementDrillDownRect(node: DiagramNodeEntry<SdElementSceneData>): NodeActionHitRect | null {
  if (!node.data.hasChildren) return null;
  const btnSize = 20;
  return {
    actionId: "drill-down",
    rect: {
      x: node.x + node.width - btnSize - 8,
      y: node.y + 6,
      width: btnSize,
      height: btnSize,
    },
    cursor: "pointer",
  };
}

/**
 * System Design Canvas 2D renderer implementing the reusable `DiagramRendererDelegate` contract.
 * Reads visual emphasis imperatively on draw so hover/spotlight/animation trigger 0 React re-renders.
 */
export function createSdCanvasPainter(
  options: CreateSdPainterOptions,
): DiagramRendererDelegate<SdSceneNodeData, SdSceneEdgeData> {
  const { getEmphasis, getNodeBoxById } = options;

  const computeDragEdgeOverride = (
    edge: DiagramEdgeEntry<SdSceneEdgeData>,
    dragOffsets: ReadonlyMap<string, Point2D>,
  ): DragEdgeOverride | null => {
    const srcOff = dragOffsets.get(edge.sourceId);
    const tgtOff = dragOffsets.get(edge.targetId);
    if (!srcOff && !tgtOff) return null;
    const boxes = getNodeBoxById();
    const rawSrc = boxes.get(edge.sourceId);
    const rawTgt = boxes.get(edge.targetId);
    if (!rawSrc || !rawTgt) return null;
    const srcBox: NodeBox = srcOff ? { ...rawSrc, x: rawSrc.x + srcOff.x, y: rawSrc.y + srcOff.y } : rawSrc;
    const tgtBox: NodeBox = tgtOff ? { ...rawTgt, x: rawTgt.x + tgtOff.x, y: rawTgt.y + tgtOff.y } : rawTgt;
    const handles = pickSdFacingHandles(srcBox, tgtBox);
    const routed = routeFastDragEdge({
      sourceBox: srcBox,
      targetBox: tgtBox,
      sourceSide: handleIdToSide(handles.sourceHandle),
      targetSide: handleIdToSide(handles.targetHandle),
    });
    return {
      path: routed.path,
      points: routed.points,
      labelX: routed.labelX,
      labelY: routed.labelY,
    };
  };

  const drawHandles = (
    frame: DrawFrameContext,
    node: DiagramNodeEntry<SdSceneNodeData>,
    x: number,
    y: number,
    accent: string,
    isVisible: boolean,
  ) => {
    if (!isVisible || frame.isExport || !node.connectable) return;
    const { ctx, theme, hoveredHandle } = frame;
    for (const side of HANDLE_SIDES) {
      const pt = getNodeHandlePosition({ x, y, width: node.width, height: node.height }, side);
      const isHovered = hoveredHandle?.nodeId === node.id && hoveredHandle.side === side;
      const r = isHovered ? 5.2 : 3.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = theme.backgroundCard;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  };

  const drawBoundary = (frame: DrawFrameContext, node: DiagramNodeEntry<SdBoundarySceneData>) => {
    const { ctx, theme, dragOffsets } = frame;
    const em = getEmphasis();
    const off = dragOffsets.get(node.id);
    const x = node.x + (off?.x ?? 0);
    const y = node.y + (off?.y ?? 0);
    const { frame: f, isTrust } = node.data;
    const selected = em.selectedNodeIds.has(node.id);
    const frameAccent = isTrust ? theme.danger : theme.accents.blue;

    ctx.save();
    traceRoundedRect(ctx, x, y, node.width, node.height, theme.radiusContainer);
    ctx.fillStyle = withAlpha(isTrust ? theme.danger : theme.backgroundSurface, isTrust ? 0.04 : 0.48);
    ctx.fill();

    if (selected) {
      ctx.strokeStyle = withAlpha(frameAccent, 0.2);
      ctx.lineWidth = 6;
      ctx.stroke();
    }

    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = selected || isTrust ? frameAccent : theme.borderEmphasized;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);

    // Header row: icon + label + Trust Boundary/Domain pill
    const headerX = x + 12;
    const headerY = y + 12;
    drawVectorIcon(ctx, isTrust ? ShieldAlert : Layers, headerX, headerY, 14, isTrust ? theme.danger : theme.textSecondary, 2);

    const labelFont = `600 12px ${theme.fontSans}`;
    ctx.font = labelFont;
    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const maxLabelW = Math.max(40, node.width - 140);
    const labelText = truncateTextToWidth(ctx, f.label, maxLabelW, labelFont);
    ctx.fillText(labelText, headerX + 20, headerY + 7);
    const labelW = ctx.measureText(labelText).width;

    drawPillBadge(ctx, {
      x: headerX + 26 + labelW,
      y: headerY - 2,
      label: isTrust ? "Trust Boundary" : "Domain",
      bg: isTrust ? withAlpha(theme.danger, 0.14) : theme.backgroundMuted,
      color: isTrust ? theme.danger : theme.textSecondary,
      font: `500 10px ${theme.fontSans}`,
      height: 18,
    });
    ctx.restore();
  };

  const drawElementCard = (frame: DrawFrameContext, node: DiagramNodeEntry<SdElementSceneData>) => {
    const { ctx, theme, dragOffsets, connectionPreview } = frame;
    const em = getEmphasis();
    const off = dragOffsets.get(node.id);
    const x = node.x + (off?.x ?? 0);
    const y = node.y + (off?.y ?? 0);
    const { element, density, accentKey, iconKey, kindLabel, perspectiveBadge, diagnosticCount, hasChildren } = node.data;

    const selected = em.selectedNodeIds.has(node.id);
    const isHovered = em.hoveredElementId === node.id;
    const isConnectTarget = connectionPreview?.targetNodeId === node.id;
    const scenarioRole = resolveElementScenarioRole(em.scenarioHighlight, element.id);
    const isSpotlightDimmed = em.spotlight.isActive && !em.spotlight.elementIds.has(element.id);
    const isEdgeSpotlightHighlighted = Boolean(
      (em.hoveredEdgeId || em.selectedEdgeId) && em.spotlight.elementIds.has(element.id),
    );
    const isScenarioPresenting = scenarioRole !== "none";
    const isScenarioActive = scenarioRole === "active" || scenarioRole === "overview";
    const isScenarioCompleted = scenarioRole === "completed";
    const isDimmed = isScenarioPresenting
      ? scenarioRole === "dimmed" && !selected && !isEdgeSpotlightHighlighted
      : isSpotlightDimmed;
    const isHighlighted = Boolean(
      selected || isConnectTarget || isScenarioActive || (!isScenarioPresenting && isEdgeSpotlightHighlighted),
    );

    const accent = theme.accents[accentKey] ?? theme.accents.blue;
    const isExternal = element.kind === "external_system";
    const borderColor = isHighlighted
      ? accent
      : isScenarioCompleted
        ? mixColors(accent, theme.borderEmphasized, 0.58)
        : diagnosticCount > 0
          ? theme.danger
          : theme.borderEmphasized;

    const cardAlpha = isDimmed ? (isScenarioPresenting ? 0.26 : 0.34) : isScenarioCompleted ? 0.84 : 1;
    const r = theme.radiusContainer;

    ctx.save();
    ctx.globalAlpha = cardAlpha;

    // Selection / spotlight outer ring
    if (isHighlighted) {
      traceRoundedRect(ctx, x - 2, y - 2, node.width + 4, node.height + 4, r + 2);
      ctx.strokeStyle = withAlpha(accent, 0.26);
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (isScenarioCompleted) {
      traceRoundedRect(ctx, x - 1, y - 1, node.width + 2, node.height + 2, r + 1);
      ctx.strokeStyle = withAlpha(accent, 0.2);
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Card surface background with Astryx elevation="low" soft shadow (skipped when dimmed or ultra zoomed-out)
    ctx.save();
    if (!isDimmed && (frame.isExport || frame.camera.zoom >= 0.45)) {
      ctx.shadowColor = theme.colorScheme === "dark" ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.11)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
    }
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.fillStyle = theme.backgroundSurface;
    ctx.fill();
    ctx.restore();

    // Clipped header band + 3px colored top bar (follows rounded top corners cleanly)
    ctx.save();
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.clip();

    const headerH = 31;
    traceTopRoundedRect(ctx, x, y, node.width, headerH, r);
    ctx.fillStyle = isHighlighted
      ? mixColors(accent, theme.backgroundSurface, 0.1)
      : mixColors(theme.backgroundMuted, theme.backgroundSurface, 0.6);
    ctx.fill();

    // 3px top accent strip
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, node.width, 3);

    // Header divider line
    ctx.fillStyle = theme.border;
    ctx.fillRect(x, y + headerH, node.width, 1);
    ctx.restore();

    // Outer card border (dashed for external systems; subtle inner rim in dark mode)
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    if (isExternal) ctx.setLineDash([5, 3]);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = isHighlighted ? 1.4 : 1;
    ctx.stroke();
    if (isExternal) ctx.setLineDash([]);

    // Header content: Lucide vector icon + uppercase stereotype label + right-aligned solid Astryx badges/drill-down
    let rightReserved = 10;
    if (hasChildren) {
      const btnSize = 20;
      const bx = x + node.width - btnSize - 8;
      const by = y + 7;
      if (isHovered || selected) {
        traceRoundedRect(ctx, bx, by, btnSize, btnSize, 5);
        ctx.fillStyle = withAlpha(theme.textSecondary, 0.1);
        ctx.fill();
      }
      drawVectorIcon(ctx, ZoomIn, bx + 4, by + 4, 12, theme.textSecondary, 2);
      rightReserved += btnSize + 4;
    }
    if (diagnosticCount > 0) {
      const badgeFont = `500 11px ${theme.fontSans}`;
      ctx.font = badgeFont;
      const label = `${diagnosticCount}!`;
      const bw = Math.ceil(ctx.measureText(label).width + 14);
      drawPillBadge(ctx, {
        x: x + node.width - rightReserved - bw,
        y: y + 7,
        label,
        bg: theme.warning,
        color: theme.onWarning,
        font: badgeFont,
        paddingX: 7,
        height: 18,
      });
      rightReserved += bw + 4;
    }
    if (element.criticality === "critical") {
      const badgeFont = `500 11px ${theme.fontSans}`;
      ctx.font = badgeFont;
      const bw = Math.ceil(ctx.measureText("Critical").width + 14);
      drawPillBadge(ctx, {
        x: x + node.width - rightReserved - bw,
        y: y + 7,
        label: "Critical",
        bg: theme.danger,
        color: theme.onDanger,
        font: badgeFont,
        paddingX: 7,
        height: 18,
      });
      rightReserved += bw + 4;
    }

    const icon = resolveSdIcon(iconKey);
    drawVectorIcon(ctx, icon, x + 10, y + 10.5, 13, accent, 1.9);

    const kindFont = `600 9px ${theme.fontSans}`;
    ctx.save();
    ctx.font = kindFont;
    if ("letterSpacing" in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "0.04em";
    }
    ctx.fillStyle = theme.textGray;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const kindMaxW = Math.max(24, node.width - 30 - rightReserved);
    const upperKind = kindLabel.toUpperCase();
    ctx.fillText(truncateTextToWidth(ctx, upperKind, kindMaxW, kindFont), x + 29, y + 17.5);
    ctx.restore();

    // Body content — mirrors Astryx VStack gap={1.5} (6px) & padding 10px 12px (8px 10px minimal)
    const padX = density === "minimal" ? 10 : 12;
    const bodyMaxW = node.width - padX * 2;
    const bodyGap = 6;
    let cursorY = y + 32 + (density === "minimal" ? 8 : 10);

    const titleFont = `600 12.5px ${theme.fontSans}`;
    ctx.font = titleFont;
    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(truncateTextToWidth(ctx, element.name, bodyMaxW, titleFont), x + padX, cursorY);
    cursorY += 18;

    if (density !== "minimal" && element.technology?.trim()) {
      cursorY += bodyGap;
      const techFont = `500 10.5px ${theme.fontSans}`;
      ctx.font = techFont;
      ctx.fillStyle = mixColors(theme.textPrimary, theme.textSecondary, 0.9);
      ctx.fillText(truncateTextToWidth(ctx, element.technology.trim(), bodyMaxW, techFont), x + padX, cursorY);
      cursorY += 16;
    }

    if (density === "full" && element.responsibility?.trim()) {
      cursorY += bodyGap;
      const respFont = `400 10.5px ${theme.fontSans}`;
      ctx.font = respFont;
      ctx.fillStyle = theme.textGray;
      const lines = wrapTextClamped(ctx, element.responsibility.trim(), bodyMaxW, 2, respFont);
      for (const line of lines) {
        ctx.fillText(line, x + padX, cursorY);
        cursorY += 16.5;
      }
    }

    if (perspectiveBadge) {
      cursorY += bodyGap + 2;
      drawPillBadge(ctx, {
        x: x + padX,
        y: cursorY,
        label: perspectiveBadge,
        bg: theme.info,
        color: theme.onInfo,
        font: `500 12px ${theme.fontSans}`,
        paddingX: 9,
        height: 22,
        maxWidth: bodyMaxW,
      });
    }

    ctx.restore();

    // Draw 4-side connection handles above card borders when hovered or selected in editable mode
    const showHandles = !em.isReadonly && (selected || isHovered || Boolean(connectionPreview));
    drawHandles(frame, node, x, y, accent, showHandles);
  };

  const drawDeploymentCard = (frame: DrawFrameContext, node: DiagramNodeEntry<SdDeploymentSceneData>) => {
    const { ctx, theme, dragOffsets, connectionPreview } = frame;
    const em = getEmphasis();
    const off = dragOffsets.get(node.id);
    const x = node.x + (off?.x ?? 0);
    const y = node.y + (off?.y ?? 0);
    const { node: depNode, iconKey, kindLabel, hostedServices } = node.data;
    const selected = em.selectedNodeIds.has(node.id);
    const isHovered = em.hoveredElementId === node.id;
    const accent = theme.accents.blue;
    const r = theme.radiusContainer;

    ctx.save();
    if (selected) {
      traceRoundedRect(ctx, x - 2, y - 2, node.width + 4, node.height + 4, r + 2);
      ctx.strokeStyle = withAlpha(accent, 0.24);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.save();
    if (frame.isExport || frame.camera.zoom >= 0.45) {
      ctx.shadowColor = theme.colorScheme === "dark" ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.11)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
    }
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.fillStyle = theme.backgroundSurface;
    ctx.fill();
    ctx.restore();
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.strokeStyle = selected ? accent : theme.borderEmphasized;
    ctx.lineWidth = selected ? 1.4 : 1;
    ctx.stroke();

    const padX = 12;
    let cy = y + 12;
    drawVectorIcon(ctx, resolveSdIcon(iconKey), x + padX, cy + 2, 14, theme.textSecondary, 2);
    drawPillBadge(ctx, {
      x: x + padX + 20,
      y: cy,
      label: kindLabel,
      bg: theme.backgroundMuted,
      color: theme.textSecondary,
      font: `600 10px ${theme.fontSans}`,
      height: 18,
    });

    const envFont = `600 10px ${theme.fontSans}`;
    ctx.font = envFont;
    const envW = Math.ceil(ctx.measureText(depNode.environment).width + 12);
    drawPillBadge(ctx, {
      x: x + node.width - padX - envW,
      y: cy,
      label: depNode.environment,
      bg: withAlpha(theme.accents.blue, 0.14),
      color: theme.accents.blue,
      font: envFont,
      height: 18,
    });

    cy += 26;
    const nameFont = `600 13px ${theme.fontSans}`;
    ctx.font = nameFont;
    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(truncateTextToWidth(ctx, depNode.name, node.width - padX * 2, nameFont), x + padX, cy);
    cy += 20;

    if (depNode.technology?.trim()) {
      const techFont = `400 11.5px ${theme.fontSans}`;
      ctx.font = techFont;
      ctx.fillStyle = theme.textGray;
      ctx.fillText(truncateTextToWidth(ctx, depNode.technology.trim(), node.width - padX * 2, techFont), x + padX, cy);
      cy += 18;
    }

    if (hostedServices.length > 0) {
      cy += 6;
      const rowFont = `500 11px ${theme.fontSans}`;
      const badgeFont = `500 10px ${theme.fontSans}`;
      for (const svc of hostedServices) {
        const badgeText = `x${svc.replicas} · ${svc.scalingMode}`;
        ctx.font = badgeFont;
        const bw = Math.ceil(ctx.measureText(badgeText).width + 10);
        ctx.font = rowFont;
        ctx.fillStyle = theme.textPrimary;
        ctx.textBaseline = "middle";
        ctx.fillText(truncateTextToWidth(ctx, svc.name, node.width - padX * 2 - bw - 8, rowFont), x + padX, cy + 9);
        drawPillBadge(ctx, {
          x: x + node.width - padX - bw,
          y: cy,
          label: badgeText,
          bg: theme.backgroundMuted,
          color: theme.textSecondary,
          font: badgeFont,
          paddingX: 5,
          height: 18,
        });
        cy += 24;
      }
    }
    ctx.restore();

    const showHandles = !em.isReadonly && (selected || isHovered || Boolean(connectionPreview));
    drawHandles(frame, node, x, y, accent, showHandles);
  };

  const drawNoteCard = (frame: DrawFrameContext, node: DiagramNodeEntry<SdNoteSceneData>) => {
    const { ctx, theme, dragOffsets } = frame;
    const em = getEmphasis();
    const off = dragOffsets.get(node.id);
    const x = node.x + (off?.x ?? 0);
    const y = node.y + (off?.y ?? 0);
    const selected = em.selectedNodeIds.has(node.id);
    const accent = theme.accents.orange;
    const r = theme.radiusContainer;

    ctx.save();
    if (selected) {
      traceRoundedRect(ctx, x - 2, y - 2, node.width + 4, node.height + 4, r + 2);
      ctx.strokeStyle = withAlpha(accent, 0.24);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.save();
    if (frame.isExport || frame.camera.zoom >= 0.45) {
      ctx.shadowColor = theme.colorScheme === "dark" ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.11)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 3;
    }
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.fillStyle = theme.backgroundSurface;
    ctx.fill();
    ctx.restore();
    traceRoundedRect(ctx, x, y, node.width, node.height, r);
    ctx.strokeStyle = selected ? accent : theme.borderEmphasized;
    ctx.lineWidth = selected ? 1.4 : 1;
    ctx.stroke();

    drawVectorIcon(ctx, StickyNote, x + 12, y + 12, 14, accent, 2);

    const textFont = `400 12px ${theme.fontSans}`;
    ctx.font = textFont;
    ctx.fillStyle = theme.textPrimary;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const maxLines = Math.max(1, Math.floor((node.height - 38) / 16));
    const lines = wrapTextClamped(ctx, node.data.note.text || "Note", node.width - 24, maxLines, textFont);
    let cy = y + 32;
    for (const line of lines) {
      ctx.fillText(line, x + 12, cy);
      cy += 16;
    }
    ctx.restore();
  };

  const drawEdge = (frame: DrawFrameContext, edge: DiagramEdgeEntry<SdSceneEdgeData>) => {
    const { ctx, theme, animationClockMs, prefersReducedMotion, isExport, isViewportMoving, dragOffsets } = frame;
    const em = getEmphasis();
    const state = resolveEdgeEmphasis(edge, em);

    const override = dragOffsets.size > 0 ? computeDragEdgeOverride(edge, dragOffsets) : null;
    const pathStr = override?.path ?? edge.path;
    const points = override?.points ?? edge.points;
    const bridgesPath = override ? undefined : edge.bridgesPath;

    const rel = edge.data.relationship;
    const mode = rel.communicationMode ?? "sync";
    const dashPattern = mode === "sync" ? null : SD_EDGE_DASH_ARRAYS[mode];

    const activeColor = theme.accents[state.accentKey] ?? theme.accents.blue;
    const restingStroke = resolveRestingStroke(theme);
    const trailStroke = mixColors(activeColor, theme.textSecondary, 0.62);
    const baseStroke = state.isActive ? activeColor : state.isCompletedTrail ? trailStroke : restingStroke;
    const strokeOpacity = state.isDimmed ? 0.12 : state.isCompletedTrail ? 0.72 : 1;
    const primaryWidth = state.isFocusedEdge ? 2.75 : state.isActive ? 2.15 : state.isCompletedTrail ? 2.1 : 1.7;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 1. Background casing halo on focused edge
    if (!state.isDimmed && state.isFocusedEdge) {
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = theme.backgroundBody;
      ctx.lineWidth = 7.5;
      strokeEdgePath(ctx, pathStr, points);
    }

    // 2. Soft accent glow on active/focused edges
    if (state.isActive && !state.isDimmed) {
      ctx.globalAlpha = state.isFocusedEdge ? 0.2 : 0.12;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = state.isFocusedEdge ? 8 : 5.5;
      strokeEdgePath(ctx, pathStr, points);
    }

    // 3. Primary continuous or dashed connector wire
    ctx.globalAlpha = strokeOpacity;
    ctx.strokeStyle = baseStroke;
    ctx.lineWidth = primaryWidth;
    if (dashPattern) {
      ctx.setLineDash([...dashPattern]);
      if ((state.isActive || em.isFlowAnimated) && !state.isDimmed && !prefersReducedMotion && !isExport) {
        const speedPxPerMs = state.isFocusedEdge ? 16 / 650 : 16 / 1050;
        ctx.lineDashOffset = -((animationClockMs * speedPxPerMs) % SD_EDGE_DASH_LOOP_PERIOD);
      }
    }
    strokeEdgePath(ctx, pathStr, points);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;

    // 4. Keep semicircular crossing bridge hops solid on dashed edges
    if (dashPattern && bridgesPath) {
      ctx.globalAlpha = strokeOpacity;
      ctx.strokeStyle = baseStroke;
      ctx.lineWidth = primaryWidth;
      strokeEdgePath(ctx, pathStr, points, bridgesPath, true);
    }

    // 5. Directional flow pulse spark on active or opted-in animated edges
    if (!state.isDimmed && !prefersReducedMotion && !isExport && !isViewportMoving) {
      if (state.isActive) {
        ctx.globalAlpha = state.isFocusedEdge ? 0.88 : 0.78;
        ctx.strokeStyle = theme.backgroundCard;
        ctx.lineWidth = state.isFocusedEdge ? 1.5 : 1.35;
        ctx.setLineDash([10, 54]);
        ctx.lineDashOffset = -((animationClockMs * 0.055) % 64);
        strokeEdgePath(ctx, pathStr, points);
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      } else if (em.isFlowAnimated) {
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = activeColor;
        ctx.lineWidth = 1.75;
        ctx.setLineDash([8, 64]);
        ctx.lineDashOffset = -((animationClockMs * 0.04) % 72);
        strokeEdgePath(ctx, pathStr, points);
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
    }

    // 6. Source origin anchor dot
    if (!state.isDimmed && points.length >= 2) {
      const srcPt = points[0]!;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(srcPt.x, srcPt.y, state.isFocusedEdge ? 4 : state.isActive ? 3.2 : 2.4, 0, Math.PI * 2);
      ctx.fillStyle = state.isActive ? activeColor : theme.textSecondary;
      ctx.fill();
      ctx.strokeStyle = theme.backgroundBody;
      ctx.lineWidth = state.isActive ? 1.5 : 1;
      ctx.stroke();
    }

    // 7. Analytic arrowhead aligned to final segment tangent
    const arrowColor = state.isActive
      ? activeColor
      : state.isDimmed
        ? theme.borderEmphasized
        : restingStroke;
    const arrowAlpha = state.isDimmed ? 0.35 : strokeOpacity;
    const arrowSize = state.isActive ? 10.5 : state.isDimmed ? 8.5 : 9.5;
    drawArrowhead(ctx, points, arrowColor, arrowSize, arrowAlpha);

    ctx.restore();
  };

  const isEdgeLabelVisible = (edge: DiagramEdgeEntry<SdSceneEdgeData>): boolean => {
    const em = getEmphasis();
    const state = resolveEdgeEmphasis(edge, em);
    const rel = edge.data.relationship;
    const hasBadges = state.flowStepBadges.length > 0;
    const hasLabelContent = Boolean(rel.label || rel.protocol || hasBadges || edge.data.crossesTrustBoundary);
    return shouldShowSdEdgeLabelPill({
      labelMode: em.labelMode,
      hasLabelContent,
      isFocusedEdge: state.isFocusedEdge,
      isActive: state.isActive,
      isDimmed: state.isDimmed,
      hasBadges,
      crossesTrustBoundary: edge.data.crossesTrustBoundary,
    });
  };

  const drawEdgeLabel = (frame: DrawFrameContext, edge: DiagramEdgeEntry<SdSceneEdgeData>) => {
    const { ctx, theme, dragOffsets } = frame;
    const em = getEmphasis();
    const state = resolveEdgeEmphasis(edge, em);
    const rel = edge.data.relationship;
    const mode = rel.communicationMode ?? "sync";
    const activeColor = theme.accents[state.accentKey] ?? theme.accents.blue;

    const override = dragOffsets.size > 0 ? computeDragEdgeOverride(edge, dragOffsets) : null;
    const centerX = override?.labelX ?? edge.data.routedPath.labelX;
    const centerY = override?.labelY ?? edge.data.routedPath.labelY;

    const isProtocolOnly = em.labelMode === "protocol" && !state.isFocusedEdge;
    const primaryText = isProtocolOnly ? rel.protocol || rel.label || "" : rel.label || rel.protocol || "";
    const showProtocolSecondary = Boolean(
      rel.protocol && !isProtocolOnly && primaryText !== rel.protocol && (state.isFocusedEdge || em.labelMode === "full"),
    );
    const showModeBadge = mode !== "sync" && state.isFocusedEdge;
    const pillMaxWidth = state.isFocusedEdge ? 280 : isProtocolOnly ? 124 : em.labelMode === "full" ? 232 : 168;

    const padX = state.isFocusedEdge ? 10 : 7;
    const pillH = state.isFocusedEdge ? 24 : 20;
    const primaryFont = `${state.isFocusedEdge ? 600 : 500} 10.5px ${theme.fontSans}`;
    const secondaryFont = `400 10px ${theme.fontSans}`;
    const badgeFont = `600 9.5px ${theme.fontSans}`;

    // Measure pieces
    let fixedW = padX * 2;
    const stepBadgeWidths: number[] = [];
    ctx.font = badgeFont;
    for (const b of state.flowStepBadges) {
      const w = Math.ceil(ctx.measureText(`#${b}`).width + 10);
      stepBadgeWidths.push(w);
      fixedW += w + 4;
    }
    if (primaryText) fixedW += 10; // 6px dot + 4px gap
    let protoW = 0;
    if (showProtocolSecondary && rel.protocol) {
      ctx.font = secondaryFont;
      protoW = Math.ceil(ctx.measureText(rel.protocol).width);
      fixedW += protoW + 5;
    }
    let modeW = 0;
    if (showModeBadge) {
      ctx.font = badgeFont;
      modeW = Math.ceil(ctx.measureText(mode).width + 10);
      fixedW += modeW + 4;
    }
    if (edge.data.crossesTrustBoundary) {
      fixedW += 15;
    }

    ctx.font = primaryFont;
    const availPrimaryW = Math.max(24, pillMaxWidth - fixedW);
    const truncatedPrimary = primaryText ? truncateTextToWidth(ctx, primaryText, availPrimaryW, primaryFont) : "";
    const primaryW = truncatedPrimary ? Math.ceil(ctx.measureText(truncatedPrimary).width) : 0;
    const totalW = Math.min(pillMaxWidth, Math.max(36, fixedW + primaryW));

    const left = centerX - totalW / 2;
    const top = centerY - pillH / 2;

    ctx.save();
    ctx.globalAlpha = state.isDimmed ? 0.1 : 0.96;

    traceRoundedRect(ctx, left, top, totalW, pillH, pillH / 2);
    ctx.fillStyle = state.isFocusedEdge
      ? mixColors(activeColor, theme.backgroundSurface, 0.16)
      : state.isActive
        ? mixColors(activeColor, theme.backgroundSurface, 0.08)
        : theme.backgroundSurface;
    ctx.fill();

    ctx.strokeStyle = state.isFocusedEdge
      ? activeColor
      : state.isActive
        ? mixColors(activeColor, theme.borderEmphasized, 0.58)
        : theme.borderEmphasized;
    ctx.lineWidth = state.isFocusedEdge ? 1.5 : 1;
    ctx.stroke();

    let cx = left + padX;
    for (let i = 0; i < state.flowStepBadges.length; i++) {
      const b = state.flowStepBadges[i]!;
      const bw = stepBadgeWidths[i]!;
      drawPillBadge(ctx, {
        x: cx,
        y: centerY - 7.5,
        label: `#${b}`,
        bg: state.isActiveFlowStep ? withAlpha(theme.accents.blue, 0.18) : theme.backgroundMuted,
        color: state.isActiveFlowStep ? theme.accents.blue : theme.textSecondary,
        font: badgeFont,
        paddingX: 5,
        height: 15,
      });
      cx += bw + 4;
    }

    if (truncatedPrimary) {
      ctx.beginPath();
      ctx.arc(cx + 3, centerY, 3, 0, Math.PI * 2);
      ctx.fillStyle = activeColor;
      ctx.fill();
      cx += 10;

      ctx.font = primaryFont;
      ctx.fillStyle = theme.textPrimary;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(truncatedPrimary, cx, centerY + 0.5);
      cx += primaryW + 5;
    }

    if (showProtocolSecondary && rel.protocol) {
      ctx.font = secondaryFont;
      ctx.fillStyle = theme.textGray;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(rel.protocol, cx, centerY + 0.5);
      cx += protoW + 4;
    }

    if (showModeBadge) {
      drawPillBadge(ctx, {
        x: cx,
        y: centerY - 7.5,
        label: mode,
        bg: theme.backgroundMuted,
        color: theme.textSecondary,
        font: badgeFont,
        paddingX: 5,
        height: 15,
      });
      cx += modeW + 4;
    }

    if (edge.data.crossesTrustBoundary) {
      drawVectorIcon(ctx, ShieldAlert, cx, centerY - 6, 12, theme.danger, 2);
    }

    ctx.restore();
  };

  const drawConnectionPreview = (frame: DrawFrameContext, preview: ConnectionPreviewState) => {
    const { ctx, theme } = frame;
    const { sourcePoint, pointerWorld, targetNodeId } = preview;
    const accent = targetNodeId ? theme.accents.green : theme.accents.blue;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(sourcePoint.x, sourcePoint.y);
    ctx.lineTo(pointerWorld.x, pointerWorld.y);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowhead(ctx, [sourcePoint, pointerWorld], accent, 9, 1);
    ctx.restore();
  };

  const drawMinimapNode = (
    ctx: CanvasRenderingContext2D,
    node: DiagramNodeEntry<SdSceneNodeData>,
    theme: DiagramThemeTokens,
  ) => {
    if (node.data.type === "sdBoundary") {
      ctx.strokeStyle = node.data.isTrust ? theme.danger : theme.borderEmphasized;
      ctx.lineWidth = 6;
      ctx.strokeRect(node.x, node.y, node.width, node.height);
      return;
    }
    if (node.data.type === "sdElement") {
      ctx.fillStyle = withAlpha(theme.accents[node.data.accentKey] ?? theme.borderEmphasized, 0.72);
    } else if (node.data.type === "sdNote") {
      ctx.fillStyle = withAlpha(theme.accents.orange, 0.7);
    } else {
      ctx.fillStyle = theme.borderEmphasized;
    }
    ctx.fillRect(node.x, node.y, node.width, node.height);
  };

  return {
    drawContainer(frame, node) {
      if (node.data.type === "sdBoundary") {
        drawBoundary(frame, node as DiagramNodeEntry<SdBoundarySceneData>);
      }
    },
    drawNode(frame, node) {
      if (node.data.type === "sdElement") {
        drawElementCard(frame, node as DiagramNodeEntry<SdElementSceneData>);
      } else if (node.data.type === "sdDeployment") {
        drawDeploymentCard(frame, node as DiagramNodeEntry<SdDeploymentSceneData>);
      } else if (node.data.type === "sdNote") {
        drawNoteCard(frame, node as DiagramNodeEntry<SdNoteSceneData>);
      }
    },
    drawEdge,
    drawEdgeLabel,
    drawConnectionPreview,
    drawMinimapNode,
    isEdgeDimmed(edge) {
      return resolveEdgeEmphasis(edge, getEmphasis()).isDimmed;
    },
    isEdgeFocused(edge) {
      return resolveEdgeEmphasis(edge, getEmphasis()).isFocusedEdge;
    },
    isEdgeLabelVisible,
    getNodeActionRects(node) {
      if (node.data.type !== "sdElement") return [];
      const rect = getElementDrillDownRect(node as DiagramNodeEntry<SdElementSceneData>);
      return rect ? [rect] : [];
    },
    getDragEdgeOverride: computeDragEdgeOverride,
  };
}

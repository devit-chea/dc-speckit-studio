import { ContextMenu } from "@astryxdesign/core/ContextMenu";
import {
  resolveThemeTokens,
  screenToWorld,
  worldRectToScreenRect,
  type AnchorSide,
  type CameraTransform,
  type DiagramCanvasHostHandle,
  type DiagramInteractionCallbacks,
  type Point2D,
  type Rect,
  type ViewportSize,
} from "@speckit-studio/canvas-graph";
import { DiagramCanvasHost, DiagramMinimap, type DiagramMinimapHandle } from "@speckit-studio/canvas-graph/react";
import type {
  CanonicalSchemaDocument,
  ErdDiagnostic,
  ErdRelationship,
  ReferentialAction,
  RelationshipCardinality,
  SchemaMutationOp,
  SubDiagramDocument,
} from "@speckit-studio/client/browser";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from "react";
import { formatError } from "../../api";
import {
  useErdCanvasActions,
  useErdCanvasStore,
  useErdCanvasStoreApi,
} from "./canvas-store/erd-canvas-provider";
import type { ErdCanvasRenderer, ErdFocusModeHops } from "./canvas-store/erd-canvas-store";
import { ErdCanvasControls } from "./erd-canvas-controls";
import { createErdCanvasPainter } from "./erd-canvas-painter";
import {
  buildErdDiagramScene,
  computeErdTableCardSize,
  ERD_DEFAULT_NOTE_HEIGHT,
  ERD_DEFAULT_NOTE_WIDTH,
} from "./erd-canvas-scene";
import {
  applyErdNodePositionsToLayout,
  type ErdCanvasLayoutState,
} from "./erd-canvas-state";
import {
  buildErdNodeGeometrySnapshot,
  routeAllErdEdges,
  type ErdGeometryNodeInput,
  type ErdNodeGeometrySnapshot,
  type ErdRoutedEdgeEntry,
} from "./erd-edge-routing";
import { buildErdEdgeContextMenuItems, formatErdRelationshipMenuTitle } from "./erd-edge-context-menu";
import { computeAutoLayoutAsync, type ErdLayoutMode } from "./erd-layout";
import { exportErdSceneToPng } from "./erd-png-export";
import { resolveEffectiveErdDensity } from "./erd-visual-tokens";

export const ERD_FIT_VIEW_OPTIONS = { padding: 0.1, maxZoom: 1 } as const;
const ERD_SNAP_GRID = 16;

export function shouldAutoFitErdCanvas(params: {
  renderer: ErdCanvasRenderer;
  diagramKey: string;
  syncedDiagramKey: string;
  lastFittedDiagramKey: string | null;
  nodeCount: number;
  hasViewportSize: boolean;
}): boolean {
  if (params.renderer !== "interactive") return false;
  if (params.nodeCount === 0) return false;
  if (params.syncedDiagramKey !== params.diagramKey) return false;
  if (params.lastFittedDiagramKey === params.diagramKey) return false;
  if (!params.hasViewportSize) return false;
  return true;
}

export interface ErdCanvasViewportHandle {
  fitView: () => void;
  runAutoLayout: (mode?: ErdLayoutMode) => void;
  addNote: () => void;
  exportPng: (filename: string) => Promise<Blob | null>;
}

export interface ErdCanvasViewportProps {
  schema: CanonicalSchemaDocument;
  diagram: SubDiagramDocument;
  effectiveLayout: ErdCanvasLayoutState;
  diagramKey: string;
  isLiveDomainPreview: boolean;
  diagnostics: ErdDiagnostic[];
  selectedTableId: string | null;
  focusHops: ErdFocusModeHops;
  isReadonly: boolean;
  colorMode?: "light" | "dark";
  viewportHandleRef: MutableRefObject<ErdCanvasViewportHandle | null>;
  onSelectTable: (tableId: string | null) => void;
  onSaveDiagram: (updated: SubDiagramDocument) => Promise<void>;
  onApplySchemaOps: (ops: SchemaMutationOp[], label: string) => Promise<boolean>;
}

interface InlineColumnEditState {
  tableId: string;
  columnId: string;
  originalName: string;
  draft: string;
  worldRect: Rect;
}

interface InlineNoteEditState {
  noteId: string;
  originalText: string;
  draft: string;
  worldRect: Rect;
}

/**
 * Memoized interactive ERD Canvas 2D viewport powered by `@speckit-studio/canvas-graph`.
 * Zero legacy DOM/SVG node wrappers, 0 React re-renders during hover/pan/zoom/drag,
 * deterministic table sizing across density bands, analytical Crow's Foot markers,
 * domain group dragging, inline column rename, inline note edit/delete, and 3× PNG export.
 */
export const ErdCanvasViewport = memo(function ErdCanvasViewport(props: ErdCanvasViewportProps) {
  const {
    schema,
    diagram,
    effectiveLayout,
    diagramKey,
    isLiveDomainPreview,
    diagnostics,
    selectedTableId,
    focusHops,
    isReadonly,
    colorMode,
    viewportHandleRef,
    onSelectTable,
    onSaveDiagram,
    onApplySchemaOps,
  } = props;

  const storeApi = useErdCanvasStoreApi();
  const actions = useErdCanvasActions();
  const zoomBand = useErdCanvasStore((s) => s.zoomBand);
  const selectedNoteId = useErdCanvasStore((s) => s.selectedNoteId);
  const showMinimap = useErdCanvasStore((s) => s.showMinimap);
  const isPanTool = useErdCanvasStore((s) => s.toolMode === "pan" || s.isSpacePanning);

  const [localLayout, setLocalLayout] = useState<ErdCanvasLayoutState>(effectiveLayout);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() =>
    selectedTableId ? new Set([selectedTableId]) : new Set(),
  );
  const [inlineColEdit, setInlineColEdit] = useState<InlineColumnEditState | null>(null);
  const [inlineNoteEdit, setInlineNoteEdit] = useState<InlineNoteEditState | null>(null);
  const [contextMenuEdgeId, setContextMenuEdgeId] = useState<string | null>(null);
  const [syncedDiagramKey, setSyncedDiagramKey] = useState(diagramKey);
  const [hasViewportSize, setHasViewportSize] = useState(false);

  const layoutRef = useRef<ErdCanvasLayoutState>(localLayout);
  layoutRef.current = localLayout;
  const lastSyncedDiagramKeyRef = useRef(diagramKey);
  const arrangeSeqRef = useRef(0);
  const lastNodeGeomRef = useRef<ErdNodeGeometrySnapshot | null>(null);
  const cachedFullRoutesRef = useRef<Map<string, ErdRoutedEdgeEntry>>(new Map());
  const hostRef = useRef<DiagramCanvasHostHandle | null>(null);
  const minimapRef = useRef<DiagramMinimapHandle | null>(null);
  const zoomLabelRef = useRef<HTMLSpanElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const lastPointerDownScreenRef = useRef<Point2D | null>(null);

  const shouldFocusSelectedTable = Boolean(selectedTableId && focusHops > 0);
  const tableById = useMemo(() => new Map(schema.tables.map((t) => [t.id, t])), [schema.tables]);
  const relationshipById = useMemo(
    () => new Map(schema.relationships.map((r) => [r.id, r])),
    [schema.relationships],
  );
  const tableDomainById = useMemo(() => new Map(schema.tables.map((t) => [t.id, t.domainId])), [schema.tables]);

  const fkColsByTable = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const r of schema.relationships) {
      const list = map.get(r.sourceTableId) ?? [];
      for (const cid of r.sourceColumnIds) {
        if (!list.includes(cid)) list.push(cid);
      }
      map.set(r.sourceTableId, list);
    }
    return map;
  }, [schema.relationships]);

  const diagCounts = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number }>();
    for (const d of diagnostics) {
      if (!d.tableId) continue;
      const cur = map.get(d.tableId) ?? { errors: 0, warnings: 0 };
      if (d.severity === "error") cur.errors += 1;
      else cur.warnings += 1;
      map.set(d.tableId, cur);
    }
    return map;
  }, [diagnostics]);

  const persistDiagramLayout = useCallback(
    async (updated: SubDiagramDocument) => {
      const seq = actions.beginLayoutSave();
      try {
        await onSaveDiagram(updated);
        actions.completeLayoutSave(seq);
      } catch (err) {
        actions.failLayoutSave(seq, formatError(err));
      }
    },
    [actions, onSaveDiagram],
  );

  // Sync external table/note selection props into selectedIds set
  useEffect(() => {
    setSelectedIds((prev) => {
      const targetId = selectedTableId ?? selectedNoteId;
      if (!targetId) return prev.size === 0 ? prev : new Set();
      if (prev.size === 1 && prev.has(targetId)) return prev;
      return new Set([targetId]);
    });
  }, [selectedTableId, selectedNoteId]);

  // Sync incoming diagram/layout updates while protecting active drags & in-flight saves (latest-wins)
  useEffect(() => {
    const isDiagramSwitch = lastSyncedDiagramKeyRef.current !== diagramKey;
    if (isDiagramSwitch) {
      lastSyncedDiagramKeyRef.current = diagramKey;
      actions.cancelDrag();
      setInlineColEdit(null);
      setInlineNoteEdit(null);
      setContextMenuEdgeId(null);
      layoutRef.current = effectiveLayout;
      setLocalLayout(effectiveLayout);
      setSyncedDiagramKey(diagramKey);
      return;
    }

    setSyncedDiagramKey(diagramKey);
    const { isDragging: activeDrag, inFlightSaveCount } = storeApi.getState();
    if (activeDrag || inFlightSaveCount > 0) {
      return;
    }
    layoutRef.current = effectiveLayout;
    setLocalLayout(effectiveLayout);
  }, [diagramKey, diagram.updatedAt, effectiveLayout, actions, storeApi]);

  const placedTableIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const n of localLayout.nodes) ids.add(n.tableId);
    return ids;
  }, [localLayout.nodes]);

  const visibleRelationships = useMemo(
    () =>
      schema.relationships.filter(
        (r) => placedTableIdSet.has(r.sourceTableId) && placedTableIdSet.has(r.targetTableId),
      ),
    [schema.relationships, placedTableIdSet],
  );

  const effectiveDensity = resolveEffectiveErdDensity(diagram.density, zoomBand);

  // Stable deterministic obstacle geometry snapshot (0 DOM ResizeObserver deadlocks)
  const stableNodeGeometry = useMemo<ErdNodeGeometrySnapshot>(() => {
    const inputs: ErdGeometryNodeInput[] = [];
    for (const n of localLayout.nodes) {
      const table = tableById.get(n.tableId);
      if (!table) continue;
      const sized = computeErdTableCardSize(table, effectiveDensity, fkColsByTable.get(table.id) ?? []);
      inputs.push({
        id: table.id,
        type: "erdTable",
        x: n.x,
        y: n.y,
        width: sized.width,
        height: sized.height,
        table,
        densityMode: effectiveDensity,
      });
    }
    for (const note of localLayout.notes) {
      inputs.push({
        id: note.id,
        type: "erdNote",
        x: note.x,
        y: note.y,
        width: Math.max(160, note.width || ERD_DEFAULT_NOTE_WIDTH),
        height: Math.max(76, note.height || ERD_DEFAULT_NOTE_HEIGHT),
      });
    }
    const next = buildErdNodeGeometrySnapshot(inputs);
    if (lastNodeGeomRef.current && lastNodeGeomRef.current.key === next.key) {
      return lastNodeGeomRef.current;
    }
    lastNodeGeomRef.current = next;
    return next;
  }, [localLayout.nodes, localLayout.notes, tableById, effectiveDensity, fkColsByTable]);

  useEffect(() => {
    actions.commitGeometrySnapshot(
      stableNodeGeometry.key,
      stableNodeGeometry.boxById,
      stableNodeGeometry.obstacles,
    );
  }, [stableNodeGeometry, actions]);

  // Global obstacle-aware orthogonal router
  const fullRoutedLayout = useMemo<Map<string, ErdRoutedEdgeEntry>>(() => {
    const routeSpecs = visibleRelationships.map((r) => ({
      id: r.id,
      parentId: r.targetTableId,
      childId: r.sourceTableId,
    }));
    const nextRoutes = routeAllErdEdges(routeSpecs, stableNodeGeometry.boxById, stableNodeGeometry.obstacles);
    cachedFullRoutesRef.current = nextRoutes;
    return nextRoutes;
  }, [stableNodeGeometry, visibleRelationships]);

  useEffect(() => {
    actions.commitFullRoutes(fullRoutedLayout);
  }, [fullRoutedLayout, actions]);

  const scene = useMemo(
    () =>
      buildErdDiagramScene({
        layout: localLayout,
        schema,
        density: diagram.density,
        zoomBand,
        diagCounts,
        fkColsByTable,
        routedById: fullRoutedLayout,
        visibleRelationships,
        isReadonly,
        showGrid: diagram.isGridVisible,
        gridSize: ERD_SNAP_GRID,
      }),
    [
      localLayout,
      schema,
      diagram.density,
      diagram.isGridVisible,
      zoomBand,
      diagCounts,
      fkColsByTable,
      fullRoutedLayout,
      visibleRelationships,
      isReadonly,
    ],
  );

  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  const delegate = useMemo(
    () =>
      createErdCanvasPainter({
        storeApi,
        getScene: () => sceneRef.current,
      }),
    [storeApi],
  );

  // Imperative store -> canvas repaint bridge (0 React re-renders on hover/selection/spotlight/routingStyle)
  useEffect(() => {
    return storeApi.subscribe((state, prev) => {
      if (
        state.hoveredTableId !== prev.hoveredTableId ||
        state.hoveredEdgeId !== prev.hoveredEdgeId ||
        state.selectedTableId !== prev.selectedTableId ||
        state.selectedNoteId !== prev.selectedNoteId ||
        state.selectedEdgeId !== prev.selectedEdgeId ||
        state.focusNeighborhood !== prev.focusNeighborhood ||
        state.spotlight !== prev.spotlight ||
        state.routingStyle !== prev.routingStyle
      ) {
        hostRef.current?.markDirty();
      }
    });
  }, [storeApi]);

  const handleUpdateNoteText = useCallback(
    (noteId: string, text: string) => {
      if (isReadonly) return;
      const trimmed = text.trim() || "Design annotation";
      const nextNotes = layoutRef.current.notes.map((n) => (n.id === noteId ? { ...n, text: trimmed } : n));
      const nextLayout = { ...layoutRef.current, notes: nextNotes };
      layoutRef.current = nextLayout;
      setLocalLayout(nextLayout);
      if (!isLiveDomainPreview) {
        void persistDiagramLayout({
          ...diagram,
          nodes: nextLayout.nodes,
          domainFrames: nextLayout.domainFrames,
          notes: nextNotes,
        });
      }
    },
    [isReadonly, isLiveDomainPreview, diagram, persistDiagramLayout],
  );

  const handleDeleteNote = useCallback(
    (noteId: string) => {
      if (isReadonly) return;
      const nextNotes = layoutRef.current.notes.filter((n) => n.id !== noteId);
      const nextLayout = { ...layoutRef.current, notes: nextNotes };
      layoutRef.current = nextLayout;
      setLocalLayout(nextLayout);
      if (storeApi.getState().selectedNoteId === noteId) {
        actions.selectNote(null);
      }
      setInlineNoteEdit((prev) => (prev?.noteId === noteId ? null : prev));
      if (!isLiveDomainPreview) {
        void persistDiagramLayout({
          ...diagram,
          nodes: nextLayout.nodes,
          domainFrames: nextLayout.domainFrames,
          notes: nextNotes,
        });
      }
    },
    [isReadonly, isLiveDomainPreview, diagram, storeApi, actions, persistDiagramLayout],
  );

  const handleInlineRenameColumn = useCallback(
    (tableId: string, columnId: string, newName: string) => {
      if (isReadonly) return;
      void onApplySchemaOps(
        [{ op: "update_column", tableId, columnId, patch: { name: newName } }],
        `Rename column to ${newName}`,
      );
    },
    [isReadonly, onApplySchemaOps],
  );

  const handleInspectRelationshipTable = useCallback(
    (tableId: string) => {
      setContextMenuEdgeId(null);
      actions.selectEdge(null);
      actions.selectNote(null);
      setSelectedIds(new Set([tableId]));
      onSelectTable(tableId);
    },
    [actions, onSelectTable],
  );

  const handleChangeRelationshipCardinality = useCallback(
    (rel: ErdRelationship, cardinality: RelationshipCardinality) => {
      if (isReadonly || rel.cardinality === cardinality) return;
      const title = formatErdRelationshipMenuTitle(
        rel,
        tableById.get(rel.sourceTableId),
        tableById.get(rel.targetTableId),
      );
      setContextMenuEdgeId(null);
      void onApplySchemaOps(
        [{ op: "update_relationship", id: rel.id, cardinality }],
        `Set ${title} cardinality to ${cardinality}`,
      );
    },
    [isReadonly, tableById, onApplySchemaOps],
  );

  const handleChangeRelationshipOnDelete = useCallback(
    (rel: ErdRelationship, onDelete: ReferentialAction) => {
      if (isReadonly || rel.onDelete === onDelete) return;
      const title = formatErdRelationshipMenuTitle(
        rel,
        tableById.get(rel.sourceTableId),
        tableById.get(rel.targetTableId),
      );
      setContextMenuEdgeId(null);
      void onApplySchemaOps(
        [{ op: "update_relationship", id: rel.id, onDelete }],
        `Set ${title} ON DELETE ${onDelete}`,
      );
    },
    [isReadonly, tableById, onApplySchemaOps],
  );

  const handleRemoveRelationship = useCallback(
    (rel: ErdRelationship) => {
      if (isReadonly) return;
      const title = formatErdRelationshipMenuTitle(
        rel,
        tableById.get(rel.sourceTableId),
        tableById.get(rel.targetTableId),
      );
      setContextMenuEdgeId(null);
      if (storeApi.getState().selectedEdgeId === rel.id) {
        actions.selectEdge(null);
      }
      void onApplySchemaOps(
        [{ op: "delete_relationship", id: rel.id }],
        `Remove relationship ${title}`,
      );
    },
    [isReadonly, tableById, storeApi, actions, onApplySchemaOps],
  );

  const handleConnect = useCallback(
    (sourceNodeId: string, targetNodeId: string, _sourceSide: AnchorSide, _targetSide: AnchorSide) => {
      if (isReadonly || !sourceNodeId || !targetNodeId) return;
      const srcTable = tableById.get(sourceNodeId);
      const tgtTable = tableById.get(targetNodeId);
      if (!srcTable || !tgtTable) return;
      const tgtPk = tgtTable.columns.find((c) => c.isPrimaryKey) ?? tgtTable.columns[0];
      if (!tgtPk) return;

      const fkName = `${tgtTable.name}_id`;
      const existingFkCol = srcTable.columns.find((c) => c.name.toLowerCase() === fkName.toLowerCase());
      if (existingFkCol) {
        void onApplySchemaOps(
          [
            {
              op: "create_relationship",
              sourceTableId: srcTable.id,
              sourceColumnIds: [existingFkCol.id],
              targetTableId: tgtTable.id,
              targetColumnIds: [tgtPk.id],
              cardinality: "1:N",
              onDelete: "RESTRICT",
            },
          ],
          `Link ${srcTable.name} -> ${tgtTable.name}`,
        );
      } else {
        const newColId = `col_${Date.now().toString(36)}`;
        void onApplySchemaOps(
          [
            {
              op: "add_column",
              tableId: srcTable.id,
              column: { id: newColId, name: fkName, dataType: tgtPk.dataType, isNullable: false },
            },
            {
              op: "create_relationship",
              sourceTableId: srcTable.id,
              sourceColumnIds: [newColId],
              targetTableId: tgtTable.id,
              targetColumnIds: [tgtPk.id],
              cardinality: "1:N",
              onDelete: "RESTRICT",
            },
          ],
          `Add FK ${srcTable.name}.${fkName} -> ${tgtTable.name}`,
        );
      }
    },
    [isReadonly, tableById, onApplySchemaOps],
  );

  const runAutoLayout = useCallback(
    (requestedMode?: ErdLayoutMode) => {
      const mode: ErdLayoutMode = requestedMode ?? (schema.domains.length > 0 ? "domain_lr" : "LR");
      const placedTables = layoutRef.current.nodes
        .map((n) => tableById.get(n.tableId))
        .filter((t): t is NonNullable<typeof t> => Boolean(t));
      if (placedTables.length === 0) return;

      const nodeSizes = new Map<string, { width: number; height: number }>();
      for (const node of sceneRef.current.nodes) {
        if (node.kind === "erdTable") {
          nodeSizes.set(node.id, { width: node.width, height: node.height });
        }
      }

      const seq = ++arrangeSeqRef.current;
      actions.setLayoutMode(mode);
      actions.setArranging(true);
      void computeAutoLayoutAsync({
        tables: placedTables,
        relationships: schema.relationships,
        domains: schema.domains,
        density: diagram.density,
        mode,
        nodeSizes,
      })
        .then((laidOut) => {
          if (arrangeSeqRef.current !== seq) return;
          const nextLayout: ErdCanvasLayoutState = {
            ...layoutRef.current,
            nodes: laidOut.nodes,
            domainFrames: laidOut.domainFrames,
          };
          layoutRef.current = nextLayout;
          setLocalLayout(nextLayout);
          if (!isReadonly && !isLiveDomainPreview) {
            void persistDiagramLayout({
              ...diagram,
              nodes: laidOut.nodes,
              domainFrames: laidOut.domainFrames,
              notes: layoutRef.current.notes,
            });
          }
          setTimeout(() => {
            hostRef.current?.fitView({ ...ERD_FIT_VIEW_OPTIONS, durationMs: 250 });
          }, 30);
        })
        .finally(() => {
          if (arrangeSeqRef.current === seq) {
            actions.setArranging(false);
          }
        });
    },
    [tableById, schema.relationships, schema.domains, diagram, isReadonly, isLiveDomainPreview, actions, persistDiagramLayout],
  );

  const addNote = useCallback(() => {
    if (isReadonly) return;
    const note = {
      id: `note_${Date.now().toString(36)}`,
      text: "Design annotation",
      colorToken: "amber" as const,
      x: 120 + layoutRef.current.notes.length * 30,
      y: 80 + layoutRef.current.notes.length * 30,
      width: ERD_DEFAULT_NOTE_WIDTH,
      height: ERD_DEFAULT_NOTE_HEIGHT,
    };
    const nextNotes = [...layoutRef.current.notes, note];
    const nextLayout: ErdCanvasLayoutState = { ...layoutRef.current, notes: nextNotes };
    layoutRef.current = nextLayout;
    setLocalLayout(nextLayout);
    actions.selectNote(note.id);
    if (!isLiveDomainPreview) {
      void persistDiagramLayout({
        ...diagram,
        nodes: nextLayout.nodes,
        domainFrames: nextLayout.domainFrames,
        notes: nextNotes,
      });
    }
  }, [isReadonly, isLiveDomainPreview, diagram, actions, persistDiagramLayout]);

  const handleCameraChange = useCallback(
    (camera: CameraTransform, viewport: ViewportSize) => {
      if (viewport.width > 0 && viewport.height > 0) {
        setHasViewportSize((prev) => (prev ? prev : true));
      }
      if (zoomLabelRef.current) {
        zoomLabelRef.current.textContent = `${Math.round(camera.zoom * 100)}%`;
      }
      actions.commitZoom(camera.zoom);
      const theme = hostRef.current?.getThemeTokens() ?? resolveThemeTokens(wrapperRef.current);
      minimapRef.current?.syncCamera(camera, viewport, theme);
    },
    [actions],
  );

  // Fit diagram to viewport at most once per diagram load
  useEffect(() => {
    if (
      !shouldAutoFitErdCanvas({
        renderer: "interactive",
        diagramKey,
        syncedDiagramKey,
        lastFittedDiagramKey: storeApi.getState().lastFittedDiagramKey,
        nodeCount: scene.nodes.length,
        hasViewportSize,
      })
    ) {
      return;
    }
    actions.markDiagramFitted(diagramKey);
    if (shouldFocusSelectedTable) return;
    hostRef.current?.fitView({ ...ERD_FIT_VIEW_OPTIONS, durationMs: 0 });
  }, [
    diagramKey,
    syncedDiagramKey,
    scene.nodes.length,
    hasViewportSize,
    shouldFocusSelectedTable,
    storeApi,
    actions,
  ]);

  // Frame newly selected table when Focus Mode is active (never during drag)
  useEffect(() => {
    if (!selectedTableId || focusHops === 0 || storeApi.getState().isDragging) return;
    const node = sceneRef.current.nodeById.get(selectedTableId);
    if (!node) return;
    hostRef.current?.focusBounds(
      { x: node.x, y: node.y, width: node.width, height: node.height },
      { maxZoom: 0.95, bottomReservePx: 64 },
    );
  }, [selectedTableId, focusHops, storeApi]);

  // Publish imperative viewport handle for toolbar actions & native high-DPI PNG exporter
  useEffect(() => {
    viewportHandleRef.current = {
      fitView: () => {
        hostRef.current?.fitView({ ...ERD_FIT_VIEW_OPTIONS, durationMs: 200 });
      },
      runAutoLayout,
      addNote,
      exportPng: async (filename: string) => {
        const theme = hostRef.current?.getThemeTokens() ?? resolveThemeTokens(wrapperRef.current);
        return exportErdSceneToPng({
          scene: sceneRef.current,
          delegate,
          theme,
          filename,
        });
      },
    };
    return () => {
      viewportHandleRef.current = null;
    };
  }, [viewportHandleRef, runAutoLayout, addNote, delegate]);

  const callbacks = useMemo<DiagramInteractionCallbacks>(
    () => ({
      onHoverNode: (nodeId) => {
        if (!nodeId) {
          actions.setHoveredTableId(null);
          return;
        }
        const entry = sceneRef.current.nodeById.get(nodeId);
        actions.setHoveredTableId(entry?.kind === "erdTable" ? nodeId : null);
      },
      onHoverEdge: (edgeId) => {
        actions.setHoveredEdgeId(edgeId);
      },
      onSelectNodes: (nodeIds, { additive }) => {
        setInlineColEdit(null);
        setInlineNoteEdit(null);
        actions.selectEdge(null);

        if (nodeIds.length === 0) {
          setSelectedIds(new Set());
          actions.selectNote(null);
          onSelectTable(null);
          return;
        }

        const primaryId = nodeIds[0]!;
        const entry = sceneRef.current.nodeById.get(primaryId);
        setSelectedIds((prev) => {
          if (!additive) return new Set(nodeIds);
          const next = new Set(prev);
          for (const id of nodeIds) next.add(id);
          return next;
        });

        if (entry?.kind === "erdTable") {
          actions.selectNote(null);
          onSelectTable(primaryId);
        } else if (entry?.kind === "erdNote") {
          actions.selectNote(primaryId);
          onSelectTable(null);
        }
      },
      onSelectEdge: (edgeId) => {
        setInlineColEdit(null);
        setInlineNoteEdit(null);
        setSelectedIds(new Set());
        actions.toggleSelectedEdge(edgeId);
        actions.selectNote(null);
        onSelectTable(null);
      },
      onEdgeContextMenu: (edgeId) => {
        setInlineColEdit(null);
        setInlineNoteEdit(null);
        setSelectedIds(new Set());
        actions.selectNote(null);
        onSelectTable(null);
        actions.selectEdge(edgeId);
        setContextMenuEdgeId(edgeId);
      },
      onClearSelection: () => {
        setInlineColEdit(null);
        setInlineNoteEdit(null);
        setSelectedIds(new Set());
        actions.selectEdge(null);
        actions.selectNote(null);
        onSelectTable(null);
      },
      onNodeAction: (nodeId, actionId) => {
        if (actionId === "delete-note") {
          handleDeleteNote(nodeId);
        }
      },
      onNodeDoubleClick: (nodeId) => {
        if (isReadonly) return;
        const entry = sceneRef.current.nodeById.get(nodeId);
        if (!entry) return;

        if (entry.data.type === "erdNote") {
          setInlineColEdit(null);
          setInlineNoteEdit({
            noteId: entry.id,
            originalText: entry.data.text,
            draft: entry.data.text,
            worldRect: {
              x: entry.x + 8,
              y: entry.y + 24,
              width: Math.max(120, entry.width - 16),
              height: Math.max(48, entry.height - 32),
            },
          });
          return;
        }

        if (entry.data.type === "erdTable" && entry.data.visibleColumns.length > 0) {
          const downScreen = lastPointerDownScreenRef.current;
          const camera = hostRef.current?.getCamera() ?? { x: 0, y: 0, zoom: 1 };
          const worldPt = downScreen ? screenToWorld(downScreen, camera) : null;
          if (!worldPt) return;

          const localY = worldPt.y - entry.y;
          const hitCol = entry.data.visibleColumns.find(
            (c) => localY >= c.rowTopOffset && localY <= c.rowTopOffset + c.rowHeight,
          );
          if (!hitCol) return;

          setInlineNoteEdit(null);
          setInlineColEdit({
            tableId: entry.id,
            columnId: hitCol.columnId,
            originalName: hitCol.name,
            draft: hitCol.name,
            worldRect: {
              x: entry.x + 10,
              y: entry.y + hitCol.rowTopOffset + 1,
              width: Math.max(110, entry.width - 20),
              height: Math.max(20, hitCol.rowHeight - 2),
            },
          });
        }
      },
      onDragStart: (nodeIds) => {
        setInlineColEdit(null);
        setInlineNoteEdit(null);
        setContextMenuEdgeId(null);
        actions.startDrag(nodeIds);
      },
      onDragMove: (nodeIds) => {
        actions.recordDraggedNodes(nodeIds);
      },
      onDragEnd: (finalPositions, movedIds) => {
        if (isReadonly || movedIds.size === 0) {
          actions.finishDrag();
          return;
        }
        const nextLayout = applyErdNodePositionsToLayout(layoutRef.current, finalPositions, {
          tableDomainById,
          snapGrid: diagram.isSnapToGrid ? ERD_SNAP_GRID : undefined,
        });
        layoutRef.current = nextLayout;
        setLocalLayout(nextLayout);
        actions.finishDrag();
        if (!isLiveDomainPreview) {
          void persistDiagramLayout({
            ...diagram,
            nodes: nextLayout.nodes,
            domainFrames: nextLayout.domainFrames,
            notes: nextLayout.notes,
          });
        }
      },
      onDragCancel: () => {
        actions.cancelDrag();
      },
      onConnect: handleConnect,
      onMoveStart: () => {
        setContextMenuEdgeId(null);
        actions.setViewportMoving(true);
      },
      onMoveEnd: (camera) => {
        actions.setViewportMoving(false);
        actions.commitZoom(camera.zoom);
      },
    }),
    [
      actions,
      onSelectTable,
      handleDeleteNote,
      handleConnect,
      isReadonly,
      isLiveDomainPreview,
      tableDomainById,
      diagram,
      persistDiagramLayout,
    ],
  );

  const handleCanvasKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (isReadonly) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const selNote = storeApi.getState().selectedNoteId;
      if (selNote) {
        event.preventDefault();
        handleDeleteNote(selNote);
        return;
      }
      const selEdge = storeApi.getState().selectedEdgeId;
      if (selEdge) {
        const rel = relationshipById.get(selEdge);
        if (rel) {
          event.preventDefault();
          handleRemoveRelationship(rel);
          return;
        }
      }
      if (selectedIds.size > 0 && !isLiveDomainPreview) {
        const removableTables = new Set<string>();
        for (const id of selectedIds) {
          const entry = sceneRef.current.nodeById.get(id);
          if (entry?.kind === "erdTable") removableTables.add(id);
        }
        if (removableTables.size > 0) {
          event.preventDefault();
          const nextLayout = applyErdNodePositionsToLayout(layoutRef.current, new Map(), {
            tableDomainById,
            removedIds: removableTables,
          });
          layoutRef.current = nextLayout;
          setLocalLayout(nextLayout);
          setSelectedIds(new Set());
          onSelectTable(null);
          actions.setNotice(`Removed from "${diagram.name}". Canonical table definitions remain in the project catalog.`);
          void persistDiagramLayout({
            ...diagram,
            nodes: nextLayout.nodes,
            domainFrames: nextLayout.domainFrames,
            notes: nextLayout.notes,
          });
        }
      }
    },
    [
      isReadonly,
      isLiveDomainPreview,
      storeApi,
      selectedIds,
      handleDeleteNote,
      relationshipById,
      handleRemoveRelationship,
      tableDomainById,
      onSelectTable,
      actions,
      diagram,
      persistDiagramLayout,
    ],
  );

  const cameraNow = hostRef.current?.getCamera() ?? { x: 0, y: 0, zoom: 0.9 };
  const inlineColScreenRect = inlineColEdit ? worldRectToScreenRect(inlineColEdit.worldRect, cameraNow) : null;
  const inlineNoteScreenRect = inlineNoteEdit ? worldRectToScreenRect(inlineNoteEdit.worldRect, cameraNow) : null;

  const commitInlineCol = () => {
    if (!inlineColEdit) return;
    const trimmed = inlineColEdit.draft.trim();
    const { tableId, columnId, originalName } = inlineColEdit;
    setInlineColEdit(null);
    if (trimmed && trimmed !== originalName) {
      handleInlineRenameColumn(tableId, columnId, trimmed);
    }
  };

  const commitInlineNote = () => {
    if (!inlineNoteEdit) return;
    const { noteId, originalText, draft } = inlineNoteEdit;
    setInlineNoteEdit(null);
    if (draft.trim() !== originalText) {
      handleUpdateNoteText(noteId, draft);
    }
  };

  const inlineEditor =
    inlineColEdit && inlineColScreenRect ? (
      <input
        aria-label={`Rename column ${inlineColEdit.originalName}`}
        value={inlineColEdit.draft}
        autoFocus
        onChange={(e) => setInlineColEdit((prev) => (prev ? { ...prev, draft: e.target.value } : null))}
        onBlur={commitInlineCol}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commitInlineCol();
          if (e.key === "Escape") setInlineColEdit(null);
        }}
        style={{
          position: "absolute",
          left: inlineColScreenRect.x,
          top: inlineColScreenRect.y,
          width: Math.max(120, inlineColScreenRect.width),
          height: Math.max(22, inlineColScreenRect.height),
          zIndex: 60,
          fontSize: 12,
          fontFamily: "var(--font-family-body)",
          background: "var(--color-background-surface)",
          color: "var(--color-text-primary)",
          border: "1.5px solid var(--color-data-categorical-blue)",
          borderRadius: "var(--radius-inner, 4px)",
          padding: "1px 6px",
          outline: "none",
          boxShadow: "var(--shadow-low)",
        }}
      />
    ) : inlineNoteEdit && inlineNoteScreenRect ? (
      <textarea
        aria-label="Edit annotation note"
        value={inlineNoteEdit.draft}
        autoFocus
        rows={3}
        onChange={(e) => setInlineNoteEdit((prev) => (prev ? { ...prev, draft: e.target.value } : null))}
        onBlur={commitInlineNote}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") setInlineNoteEdit(null);
        }}
        style={{
          position: "absolute",
          left: inlineNoteScreenRect.x,
          top: inlineNoteScreenRect.y,
          width: Math.max(140, inlineNoteScreenRect.width),
          height: Math.max(56, inlineNoteScreenRect.height),
          zIndex: 60,
          resize: "vertical",
          fontSize: 12,
          fontFamily: "var(--font-family-body)",
          background: "var(--color-background-surface)",
          color: "var(--color-text-primary)",
          border: "1.5px solid var(--color-data-categorical-blue)",
          borderRadius: "var(--radius-inner, 4px)",
          padding: 4,
          outline: "none",
          boxShadow: "var(--shadow-low)",
        }}
      />
    ) : null;

  const handleEdgeContextMenuOpenChange = useCallback((isOpen: boolean) => {
    if (!isOpen) setContextMenuEdgeId(null);
  }, []);

  const contextMenuRelationship = contextMenuEdgeId ? (relationshipById.get(contextMenuEdgeId) ?? null) : null;
  const edgeContextMenuItems = useMemo(() => {
    if (!contextMenuRelationship) return [];
    return buildErdEdgeContextMenuItems({
      relationship: contextMenuRelationship,
      sourceTable: tableById.get(contextMenuRelationship.sourceTableId),
      targetTable: tableById.get(contextMenuRelationship.targetTableId),
      isReadonly,
      onInspectTable: handleInspectRelationshipTable,
      onChangeCardinality: handleChangeRelationshipCardinality,
      onChangeOnDelete: handleChangeRelationshipOnDelete,
      onRemove: handleRemoveRelationship,
    });
  }, [
    contextMenuRelationship,
    tableById,
    isReadonly,
    handleInspectRelationshipTable,
    handleChangeRelationshipCardinality,
    handleChangeRelationshipOnDelete,
    handleRemoveRelationship,
  ]);

  const liveAnnouncement = `${localLayout.nodes.length} tables, ${visibleRelationships.length} relationships`;

  return (
    <div
      ref={wrapperRef}
      data-erd-viewport="true"
      className={colorMode ? `sk-diagram-context-menu-host ${colorMode}` : "sk-diagram-context-menu-host"}
      onPointerDownCapture={(e) => {
        const rect = wrapperRef.current?.getBoundingClientRect();
        if (rect) {
          lastPointerDownScreenRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        }
      }}
      style={{ position: "relative", width: "100%", height: "100%", display: "flex", flex: 1, minHeight: 0 }}
    >
      <ContextMenu
        label="Relationship actions"
        menuWidth={224}
        items={edgeContextMenuItems}
        onOpenChange={handleEdgeContextMenuOpenChange}
      >
        <DiagramCanvasHost
          scene={scene}
          delegate={delegate}
          hostRef={hostRef}
          ariaLabel={`Entity relationship diagram ${diagram.name}`}
          liveAnnouncement={liveAnnouncement}
          minZoom={0.1}
          maxZoom={4}
          isPanTool={isPanTool}
          isReadonly={isReadonly}
          isSnapToGrid={diagram.isSnapToGrid}
          selectedNodeIds={selectedIds}
          selectedEdgeId={null}
          getSelectedEdgeId={() => storeApi.getState().selectedEdgeId}
          hoveredNodeId={null}
          hoveredEdgeId={null}
          hasActiveAnimation={() => false}
          themeOptions={colorMode ? { colorScheme: colorMode } : undefined}
          onCameraChange={handleCameraChange}
          onKeyDown={handleCanvasKeyDown}
          callbacks={callbacks}
          inlineEditor={inlineEditor}
        >
          <ErdCanvasControls
            zoomLabelRef={zoomLabelRef}
            onZoomIn={() => hostRef.current?.zoomBy(1.2, { durationMs: 120 })}
            onZoomOut={() => hostRef.current?.zoomBy(1 / 1.2, { durationMs: 120 })}
            onFitView={() => hostRef.current?.fitView({ ...ERD_FIT_VIEW_OPTIONS, durationMs: 200 })}
          />
          {showMinimap && (
            <DiagramMinimap
              scene={scene}
              delegate={delegate}
              minimapRef={minimapRef}
              initialCamera={hostRef.current?.getCamera() ?? { x: 0, y: 0, zoom: 0.9 }}
              initialViewport={hostRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 }}
              initialTheme={hostRef.current?.getThemeTokens() ?? resolveThemeTokens(wrapperRef.current)}
              onNavigateCamera={(cam) => hostRef.current?.setCamera(cam, { notifyMove: true })}
            />
          )}
        </DiagramCanvasHost>
      </ContextMenu>
    </div>
  );
});

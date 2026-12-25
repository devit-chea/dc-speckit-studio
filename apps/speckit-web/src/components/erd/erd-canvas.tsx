import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import type {
  CanonicalSchemaDocument,
  DiagramDensityMode,
  ErdDiagnostic,
  SchemaMutationOp,
  SubDiagramDocument,
  SubDiagramFrame,
  SubDiagramMode,
  SubDiagramNode,
  SubDiagramNote,
} from "@speckit-studio/client/browser";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ErdCanvasStoreProvider,
  useErdCanvasActions,
  useErdCanvasStore,
  useErdCanvasStoreApi,
} from "./canvas-store/erd-canvas-provider";
import type { ErdCanvasRenderer, ErdFocusModeHops } from "./canvas-store/erd-canvas-store";
import { useErdCanvasShortcuts } from "./canvas-store/use-erd-canvas-shortcuts";
import type { ErdCanvasLayoutState } from "./erd-canvas-state";
import { ErdCanvasToolbar, type ErdCanvasToolbarProps } from "./erd-canvas-toolbar";
import {
  ERD_FIT_VIEW_OPTIONS,
  ErdCanvasViewport,
  shouldAutoFitErdCanvas,
  type ErdCanvasViewportHandle,
} from "./erd-canvas-viewport";
import {
  buildCombinedDomainLayout,
  type CanvasDomainSelection,
  UNASSIGNED_DOMAIN_KEY,
} from "./erd-diagram-utils";
import type { ErdLayoutMode } from "./erd-layout";
import { buildErdMermaid } from "./erd-mermaid";
import { ErdMermaidCanvas } from "./erd-mermaid-canvas";
import { exportErdMermaidSvgToPng } from "./erd-png-export";
import { downloadSvgFile } from "./erd-svg-export";

export { ERD_FIT_VIEW_OPTIONS, ErdCanvasToolbar, shouldAutoFitErdCanvas };
export type { ErdCanvasRenderer, ErdCanvasToolbarProps };
export type FocusModeHops = ErdFocusModeHops;

const COPIED_RESET_MS = 1500;

/**
 * Picks the shortest facing sides between Parent (source) and Child (target) tables
 * so connectors never wrap backwards around table cards.
 */
export function pickFacingHandles(
  parentPos: { x: number; y: number },
  childPos: { x: number; y: number },
): { sourceHandle: string; targetHandle: string } {
  const dx = childPos.x - parentPos.x;
  const dy = childPos.y - parentPos.y;

  if (Math.abs(dy) > Math.abs(dx) * 1.45) {
    return dy >= 0
      ? { sourceHandle: "out-bottom", targetHandle: "in-top" }
      : { sourceHandle: "out-top", targetHandle: "in-bottom" };
  }
  return dx >= 0
    ? { sourceHandle: "out-right", targetHandle: "in-left" }
    : { sourceHandle: "out-left", targetHandle: "in-right" };
}

export function applyErdCanvasPositionChanges(
  state: {
    nodes: SubDiagramNode[];
    domainFrames: SubDiagramFrame[];
    notes: SubDiagramNote[];
  },
  moved: ReadonlyMap<string, { x: number; y: number }>,
  tableDomainById: ReadonlyMap<string, string | null>,
): {
  nodes: SubDiagramNode[];
  domainFrames: SubDiagramFrame[];
  notes: SubDiagramNote[];
} {
  const domainDeltas = new Map<string, { dx: number; dy: number }>();

  const nextFrames = state.domainFrames.map((f) => {
    const pos = moved.get(f.id);
    if (!pos) return f;
    const nextX = Math.round(pos.x);
    const nextY = Math.round(pos.y);
    if (f.domainId && (nextX !== f.x || nextY !== f.y)) {
      domainDeltas.set(f.domainId, { dx: nextX - f.x, dy: nextY - f.y });
    }
    return { ...f, x: nextX, y: nextY };
  });

  const nextNodes = state.nodes.map((n) => {
    const direct = moved.get(n.tableId);
    if (direct) {
      return { ...n, x: Math.round(direct.x), y: Math.round(direct.y) };
    }
    const domId = tableDomainById.get(n.tableId);
    const delta = domId ? domainDeltas.get(domId) : undefined;
    if (delta) {
      return { ...n, x: n.x + delta.dx, y: n.y + delta.dy };
    }
    return n;
  });

  const nextNotes = state.notes.map((note) => {
    const pos = moved.get(note.id);
    return pos ? { ...note, x: Math.round(pos.x), y: Math.round(pos.y) } : note;
  });

  return { nodes: nextNodes, domainFrames: nextFrames, notes: nextNotes };
}

export function computeFocusNeighborhood(
  schema: CanonicalSchemaDocument,
  rootTableId: string | null,
  hops: FocusModeHops,
): Set<string> | null {
  if (!rootTableId || hops === 0) return null;
  const visited = new Set<string>([rootTableId]);
  let frontier = new Set<string>([rootTableId]);
  for (let step = 0; step < hops; step++) {
    const next = new Set<string>();
    for (const rel of schema.relationships) {
      if (frontier.has(rel.sourceTableId) || frontier.has(rel.targetTableId)) {
        if (!visited.has(rel.sourceTableId)) {
          visited.add(rel.sourceTableId);
          next.add(rel.sourceTableId);
        }
        if (!visited.has(rel.targetTableId)) {
          visited.add(rel.targetTableId);
          next.add(rel.targetTableId);
        }
      }
    }
    frontier = next;
  }
  return visited;
}

export interface ErdCanvasProps {
  schema: CanonicalSchemaDocument;
  diagram: SubDiagramDocument;
  diagnostics: ErdDiagnostic[];
  selectedTableId: string | null;
  focusHops: FocusModeHops;
  isReadonly: boolean;
  colorMode?: "light" | "dark";
  onSelectTable: (tableId: string | null) => void;
  onChangeFocusHops: (hops: FocusModeHops) => void;
  onSaveDiagram: (updated: SubDiagramDocument) => Promise<void>;
  onApplySchemaOps: (ops: SchemaMutationOp[], label: string) => Promise<boolean>;
  onCombineAllDomains?: () => void;
  onSaveCombinedDomainsAsDiagram?: (payload: {
    mode: SubDiagramMode;
    domainIds: string[];
  }) => void;
  onRegisterPngExporter?: (exporter: (() => Promise<boolean>) | null) => void;
}

const ErdCanvasSaveErrorBanner = memo(function ErdCanvasSaveErrorBanner() {
  const lastSaveError = useErdCanvasStore((s) => s.lastSaveError);
  const actions = useErdCanvasActions();
  if (!lastSaveError) return null;
  return (
    <div style={{ padding: "6px 12px" }}>
      <Banner
        status="error"
        title="Layout save failed"
        description={lastSaveError}
        onDismiss={actions.dismissSaveError}
      />
    </div>
  );
});

const ErdCanvasExportErrorBanner = memo(function ErdCanvasExportErrorBanner() {
  const exportError = useErdCanvasStore((s) => s.exportError);
  const actions = useErdCanvasActions();
  if (!exportError) return null;
  return (
    <div style={{ padding: "6px 12px" }}>
      <Banner
        status="error"
        title="Export failed"
        description={exportError}
        onDismiss={() => actions.setExportError(null)}
      />
    </div>
  );
});

const ErdCanvasNoticeBanner = memo(function ErdCanvasNoticeBanner() {
  const notice = useErdCanvasStore((s) => s.notice);
  const actions = useErdCanvasActions();
  if (!notice) return null;
  return (
    <div style={{ padding: "6px 12px" }}>
      <Banner status="info" title={notice} onDismiss={() => actions.setNotice(null)} />
    </div>
  );
});

function buildLivePreviewTitle(
  selection: CanvasDomainSelection,
  tableCount: number,
): string | null {
  if (selection === null) return null;
  if (selection === "__all__") {
    return `All domains combined (${tableCount} tables)`;
  }
  const namedCount = selection.filter((id) => id !== UNASSIGNED_DOMAIN_KEY).length;
  const includesUnassigned = selection.includes(UNASSIGNED_DOMAIN_KEY);
  const domainPart =
    namedCount > 0 && includesUnassigned
      ? `${namedCount} domain${namedCount === 1 ? "" : "s"} + Unassigned`
      : includesUnassigned
        ? "Unassigned tables"
        : `${namedCount} combined domain${namedCount === 1 ? "" : "s"}`;
  return `Previewing ${domainPart} (${tableCount} tables)`;
}

function ErdCanvasShell(props: ErdCanvasProps) {
  const {
    schema,
    diagram,
    diagnostics,
    selectedTableId,
    focusHops,
    isReadonly,
    colorMode,
    onSelectTable,
    onChangeFocusHops,
    onSaveDiagram,
    onApplySchemaOps,
    onCombineAllDomains,
    onSaveCombinedDomainsAsDiagram,
    onRegisterPngExporter,
  } = props;

  useErdCanvasShortcuts();

  const storeApi = useErdCanvasStoreApi();
  const actions = useErdCanvasActions();
  const renderer = useErdCanvasStore((s) => s.renderer);
  const isFullscreen = useErdCanvasStore((s) => s.isFullscreen);
  const liveDomainSelection = useErdCanvasStore((s) => s.liveDomainSelection);
  const mermaidDirection = useErdCanvasStore((s) => s.mermaidDirection);
  const isMermaidSourceVisible = useErdCanvasStore((s) => s.isMermaidSourceVisible);
  const mermaidFitVersion = useErdCanvasStore((s) => s.mermaidFitVersion);

  const [readonlyMermaidDensity, setReadonlyMermaidDensity] = useState<DiagramDensityMode | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const viewportHandleRef = useRef<ErdCanvasViewportHandle | null>(null);
  const isExportingPngRef = useRef(false);

  const isLiveDomainPreview = liveDomainSelection !== null;
  const baseDiagramKey = `${schema.projectId}:${diagram.id}`;
  const diagramKey =
    liveDomainSelection === null
      ? baseDiagramKey
      : liveDomainSelection === "__all__"
        ? `${baseDiagramKey}:domains:__all__`
        : `${baseDiagramKey}:domains:${[...liveDomainSelection].sort().join(",")}`;

  const effectiveLayout = useMemo<ErdCanvasLayoutState>(() => {
    if (liveDomainSelection === null) {
      return {
        nodes: diagram.nodes,
        domainFrames: diagram.domainFrames,
        notes: diagram.notes,
      };
    }
    return buildCombinedDomainLayout({
      schema,
      density: diagram.density,
      selection: liveDomainSelection,
    });
  }, [liveDomainSelection, diagram.nodes, diagram.domainFrames, diagram.notes, diagram.density, schema]);

  const tableById = useMemo(() => new Map(schema.tables.map((t) => [t.id, t])), [schema.tables]);
  const domainById = useMemo(() => new Map(schema.domains.map((d) => [d.id, d])), [schema.domains]);

  const placedTableIds = useMemo(
    () => effectiveLayout.nodes.map((n) => n.tableId).filter((id) => tableById.has(id)),
    [effectiveLayout.nodes, tableById],
  );
  const visibleTableIdSet = useMemo(() => new Set(placedTableIds), [placedTableIds]);
  const visibleNoteIdSet = useMemo(() => new Set(effectiveLayout.notes.map((n) => n.id)), [effectiveLayout.notes]);
  const visibleRelationships = useMemo(
    () =>
      schema.relationships.filter(
        (r) => visibleTableIdSet.has(r.sourceTableId) && visibleTableIdSet.has(r.targetTableId),
      ),
    [schema.relationships, visibleTableIdSet],
  );

  // Sync canonical workspace context into the 6-domain canvas store (handles project/diagram resets & pruning)
  useEffect(() => {
    actions.syncWorkspaceContext({
      projectId: schema.projectId,
      diagramId: diagram.id,
      diagramZoom: diagram.viewport.zoom,
      isReadonly,
      selectedTableId,
      focusHops,
      visibleTableIds: visibleTableIdSet,
      visibleNoteIds: visibleNoteIdSet,
      visibleRelationships,
    });
  }, [
    actions,
    schema.projectId,
    diagram.id,
    diagram.viewport.zoom,
    isReadonly,
    selectedTableId,
    focusHops,
    visibleTableIdSet,
    visibleNoteIdSet,
    visibleRelationships,
  ]);

  const { tableCountByDomain, unassignedTableCount } = useMemo(() => {
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const table of schema.tables) {
      if (table.domainId === null) {
        unassigned += 1;
      } else {
        counts.set(table.domainId, (counts.get(table.domainId) ?? 0) + 1);
      }
    }
    return { tableCountByDomain: counts, unassignedTableCount: unassigned };
  }, [schema.tables]);

  const placedDomainKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const node of diagram.nodes) {
      const table = tableById.get(node.tableId);
      if (!table) continue;
      if (table.domainId && domainById.has(table.domainId)) {
        keys.add(table.domainId);
      } else if (table.domainId === null) {
        keys.add(UNASSIGNED_DOMAIN_KEY);
      }
    }
    return [...keys];
  }, [diagram.nodes, tableById, domainById]);

  const focusedSet = useMemo(
    () => computeFocusNeighborhood(schema, selectedTableId, focusHops),
    [schema, selectedTableId, focusHops],
  );

  const effectiveDensity =
    isReadonly && renderer === "mermaid" && readonlyMermaidDensity
      ? readonlyMermaidDensity
      : diagram.density;

  const mermaidResult = useMemo(() => {
    if (renderer !== "mermaid") return null;
    return buildErdMermaid(schema, {
      tableIds: placedTableIds,
      focusedTableIds: focusedSet,
      density: effectiveDensity,
      direction: mermaidDirection,
      selectedTableId,
    });
  }, [renderer, schema, placedTableIds, focusedSet, effectiveDensity, mermaidDirection, selectedTableId]);

  const mermaidStructureKey = `${diagram.id}:${schema.revision}:${effectiveDensity}:${mermaidDirection}:${focusHops}:${focusHops > 0 ? (selectedTableId ?? "") : ""}:${placedTableIds.length}`;

  const handleAddQuickTable = useCallback(() => {
    if (isReadonly) return;
    const name = `entity_${schema.tables.length + 1}`;
    void onApplySchemaOps(
      [
        {
          op: "create_table",
          name,
          columns: [{ name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false }],
        },
      ],
      `Create table ${name}`,
    );
  }, [isReadonly, schema.tables.length, onApplySchemaOps]);

  const handleAddNote = useCallback(() => {
    viewportHandleRef.current?.addNote();
  }, []);

  const handleAutoLayout = useCallback((mode?: ErdLayoutMode) => {
    viewportHandleRef.current?.runAutoLayout(mode);
  }, []);

  const handleFitView = useCallback(() => {
    if (storeApi.getState().renderer === "mermaid") {
      actions.requestMermaidFit();
    } else {
      viewportHandleRef.current?.fitView();
    }
  }, [storeApi, actions]);

  const handleCopyMermaidSource = useCallback(() => {
    const code = mermaidResult?.code.trim();
    if (!code) return;
    void navigator.clipboard?.writeText(code).then(() => {
      actions.setMermaidCopied(true);
      window.setTimeout(() => actions.setMermaidCopied(false), COPIED_RESET_MS);
    });
  }, [mermaidResult, actions]);

  const handleDownloadMermaidSvg = useCallback(() => {
    const svg = storeApi.getState().mermaidSvg;
    if (!svg) return;
    downloadSvgFile(svg, `${schema.projectId}-${diagram.id}-mermaid.svg`);
  }, [storeApi, schema.projectId, diagram.id]);

  const handleExportPng = useCallback(async (): Promise<boolean> => {
    if (isExportingPngRef.current) return false;
    const state = storeApi.getState();
    actions.setExportError(null);
    const filename =
      state.renderer === "mermaid"
        ? `${schema.projectId}-${diagram.id}-mermaid.png`
        : `${schema.projectId}-${diagram.id}.png`;

    if (state.renderer === "mermaid") {
      if (!state.mermaidSvg) return false;
      isExportingPngRef.current = true;
      actions.setExportingPng(true);
      try {
        return await exportErdMermaidSvgToPng(state.mermaidSvg, canvasContainerRef.current, filename);
      } finally {
        isExportingPngRef.current = false;
        actions.setExportingPng(false);
      }
    }

    const handle = viewportHandleRef.current;
    if (!handle) return false;

    isExportingPngRef.current = true;
    actions.setExportingPng(true);
    try {
      const blob = await handle.exportPng(filename);
      return Boolean(blob);
    } finally {
      isExportingPngRef.current = false;
      actions.setExportingPng(false);
    }
  }, [storeApi, actions, schema.projectId, diagram.id]);

  const handleExportPngClick = useCallback(() => {
    void handleExportPng().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      actions.setExportError(msg || "Unable to export diagram image.");
    });
  }, [handleExportPng, actions]);

  useEffect(() => {
    onRegisterPngExporter?.(handleExportPng);
    return () => {
      onRegisterPngExporter?.(null);
    };
  }, [onRegisterPngExporter, handleExportPng]);

  const handleToggleSnapToGrid = useCallback(() => {
    void onSaveDiagram({
      ...diagram,
      isSnapToGrid: !diagram.isSnapToGrid,
      isGridVisible: !diagram.isSnapToGrid ? true : diagram.isGridVisible,
    });
  }, [diagram, onSaveDiagram]);

  const handleChangeDensity = useCallback(
    (density: DiagramDensityMode) => {
      if (!isReadonly) {
        void onSaveDiagram({ ...diagram, density });
      } else if (storeApi.getState().renderer === "mermaid") {
        setReadonlyMermaidDensity(density);
      }
    },
    [isReadonly, diagram, onSaveDiagram, storeApi],
  );

  const handleSaveCurrentPreview = useCallback(() => {
    const selection = storeApi.getState().liveDomainSelection;
    if (!onSaveCombinedDomainsAsDiagram || selection === null) return;
    if (selection === "__all__") {
      onSaveCombinedDomainsAsDiagram({ mode: "all", domainIds: [] });
      return;
    }
    const domainIds = selection.filter((id) => id !== UNASSIGNED_DOMAIN_KEY);
    onSaveCombinedDomainsAsDiagram({
      mode: domainIds.length > 0 ? "domain" : "custom",
      domainIds,
    });
  }, [storeApi, onSaveCombinedDomainsAsDiagram]);

  const livePreviewTitle = buildLivePreviewTitle(liveDomainSelection, placedTableIds.length);
  const hasExportableCanvasItems =
    effectiveLayout.nodes.length > 0 ||
    effectiveLayout.domainFrames.length > 0 ||
    effectiveLayout.notes.length > 0;

  return (
    <div
      role={isFullscreen ? "dialog" : undefined}
      aria-modal={isFullscreen ? "true" : undefined}
      aria-label={isFullscreen ? "ERD diagram fullscreen" : undefined}
      style={
        isFullscreen
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 1200,
              width: "100vw",
              height: "100vh",
              display: "flex",
              flexDirection: "column",
              background: "var(--color-background-body)",
            }
          : {
              position: "relative",
              width: "100%",
              height: "100%",
              display: "flex",
              flexDirection: "column",
            }
      }
    >
      <ErdCanvasToolbar
        canExportPng={hasExportableCanvasItems}
        isReadonly={isReadonly}
        isSnapToGrid={diagram.isSnapToGrid}
        density={effectiveDensity}
        focusHops={focusHops}
        hasSelectedTable={Boolean(selectedTableId)}
        canvasTableCount={
          renderer === "mermaid" && mermaidResult
            ? mermaidResult.tableCount
            : placedTableIds.length
        }
        totalTableCount={schema.tables.length}
        domains={schema.domains}
        tableCountByDomain={tableCountByDomain}
        unassignedTableCount={unassignedTableCount}
        placedDomainKeys={placedDomainKeys}
        diagramMode={diagram.mode}
        onCombineAllDomains={onCombineAllDomains}
        onSaveCombinedDomainsAsDiagram={onSaveCombinedDomainsAsDiagram}
        onCopyMermaidSource={handleCopyMermaidSource}
        onDownloadMermaidSvg={handleDownloadMermaidSvg}
        onExportPng={handleExportPngClick}
        onAddTable={handleAddQuickTable}
        onAddNote={handleAddNote}
        onAutoLayout={handleAutoLayout}
        onToggleSnapToGrid={handleToggleSnapToGrid}
        onChangeDensity={handleChangeDensity}
        onChangeFocusHops={onChangeFocusHops}
        onFitView={handleFitView}
      />

      {livePreviewTitle && (
        <Banner
          status="info"
          container="section"
          title={livePreviewTitle}
          endContent={
            <HStack gap={1.5} align="center">
              {!isReadonly && onSaveCombinedDomainsAsDiagram && (
                <Button
                  label="Save as View…"
                  size="sm"
                  variant="primary"
                  onClick={handleSaveCurrentPreview}
                />
              )}
              <Button
                label="Reset"
                size="sm"
                variant="ghost"
                onClick={() => actions.setLiveDomainSelection(null)}
              />
            </HStack>
          }
        />
      )}

      <ErdCanvasSaveErrorBanner />
      <ErdCanvasExportErrorBanner />
      <ErdCanvasNoticeBanner />

      <div
        ref={canvasContainerRef}
        style={{
          flex: 1,
          minHeight: 0,
          position: "relative",
          background: "var(--color-background-body)",
          overflow: "hidden",
          isolation: "isolate",
        }}
      >
        {renderer === "mermaid" && mermaidResult ? (
          <ErdMermaidCanvas
            code={mermaidResult.code}
            structureKey={mermaidStructureKey}
            entityIdToTableId={mermaidResult.entityIdToTableId}
            tableCount={mermaidResult.tableCount}
            isSourceVisible={isMermaidSourceVisible}
            isReadonly={isReadonly}
            colorMode={colorMode}
            fitRequestVersion={mermaidFitVersion}
            onSelectTable={onSelectTable}
            onAddTable={handleAddQuickTable}
            onSvgRendered={actions.setMermaidSvg}
          />
        ) : (
          <ErdCanvasViewport
            schema={schema}
            diagram={diagram}
            effectiveLayout={effectiveLayout}
            diagramKey={diagramKey}
            isLiveDomainPreview={isLiveDomainPreview}
            diagnostics={diagnostics}
            selectedTableId={selectedTableId}
            focusHops={focusHops}
            isReadonly={isReadonly}
            colorMode={colorMode}
            viewportHandleRef={viewportHandleRef}
            onSelectTable={onSelectTable}
            onSaveDiagram={onSaveDiagram}
            onApplySchemaOps={onApplySchemaOps}
          />
        )}
      </div>
    </div>
  );
}

export function ErdCanvas(props: ErdCanvasProps) {
  return (
    <ErdCanvasStoreProvider initialZoom={props.diagram.viewport.zoom}>
      <ErdCanvasShell {...props} />
    </ErdCanvasStoreProvider>
  );
}

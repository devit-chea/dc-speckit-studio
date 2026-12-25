import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  SdDiagnostic,
  SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  SdCanvasStoreProvider,
  useSdCanvasActions,
  useSdCanvasStore,
  useSdCanvasStoreApi,
} from "./canvas-store/sd-canvas-provider";
import type { SdCanvasRenderer, SdCanvasToolMode } from "./canvas-store/sd-canvas-store";
import { useSdCanvasShortcuts } from "./canvas-store/use-sd-canvas-shortcuts";
import { computeFocusNeighborhood, resolveViewElementIds } from "./sd-canvas-state";
import { SdCanvasToolbar } from "./sd-canvas-toolbar";
import {
  SdCanvasViewport,
  type SdCanvasViewportHandle,
  type SdViewLayoutSavePayload,
} from "./sd-canvas-viewport";
import { SdConnectorHud } from "./sd-connector-hud";
import type { SdLayoutMode } from "./sd-layout";
import { buildSdMermaid, type SdMermaidGroupBy, type SdMermaidSyntax } from "./sd-mermaid";
import { SdMermaidCanvas } from "./sd-mermaid-canvas";
import { exportMermaidSvgToPng } from "./sd-png-export";
import { triggerTextDownload } from "./sd-svg-export";
import { useSdScenarioPlayer } from "./use-sd-scenario-player";

export type { SdCanvasRenderer, SdCanvasToolMode };

export interface SdPendingScenarioLaunch {
  flowId: string;
  autoPlay?: boolean;
  startAtBeat?: number | null;
  nonce: number;
}

const COPIED_RESET_MS = 1500;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface SdCanvasProps {
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  diagnostics: readonly SdDiagnostic[];
  selectedElementId: string | null;
  isReadonly: boolean;
  /** Allows local ephemeral Arrange / Display exploration when `isReadonly` is true (zero server writes). */
  allowLocalExploration?: boolean;
  initialRenderer?: SdCanvasRenderer;
  pendingPresentFlow?: SdPendingScenarioLaunch | null;
  onConsumePendingPresentFlow?: () => void;
  onOpenFlowsStudio?: () => void;
  onShowFullScenario?: (flowId: string, beatIndex: number | null) => void;
  onSelectElement: (elementId: string | null) => void;
  onSelectView?: (viewId: string) => void;
  onDrillDown: (elementId: string) => void;
  onRegisterPngExporter?: (exporter: (() => Promise<boolean>) | null) => void;
  onSaveViewLayout: (viewId: string, payload: SdViewLayoutSavePayload) => Promise<unknown>;
  onApplyOperations: (ops: SystemDesignMutationOp[], opts?: { label?: string; confirmDestructive?: boolean }) => Promise<unknown>;
}

/**
 * Dismissible non-blocking banner shown when a layout save fails.
 * Isolated component so save-error transitions never re-render the viewport or toolbar.
 */
const SdCanvasSaveErrorBanner = memo(function SdCanvasSaveErrorBanner() {
  const lastSaveError = useSdCanvasStore((s) => s.lastSaveError);
  const actions = useSdCanvasActions();
  if (!lastSaveError) return null;
  return (
    <Banner
      status="error"
      title="Failed to save canvas layout"
      description={lastSaveError}
      endContent={<Button label="Dismiss" size="sm" variant="ghost" onClick={() => actions.dismissSaveError()} />}
    />
  );
});

export function SdCanvas(props: SdCanvasProps) {
  return (
    <SdCanvasStoreProvider
      initialRenderer={props.initialRenderer}
      initialZoom={props.activeView?.viewport.zoom}
    >
      <SdCanvasShell {...props} />
    </SdCanvasStoreProvider>
  );
}

function SdCanvasShell(props: SdCanvasProps) {
  const {
    model,
    activeView,
    diagnostics,
    selectedElementId,
    isReadonly,
    allowLocalExploration = false,
    pendingPresentFlow,
    onConsumePendingPresentFlow,
    onOpenFlowsStudio,
    onShowFullScenario,
    onSelectElement,
    onSelectView,
    onDrillDown,
    onRegisterPngExporter,
    onSaveViewLayout,
    onApplyOperations,
  } = props;

  useSdCanvasShortcuts();

  const storeApi = useSdCanvasStoreApi();
  const actions = useSdCanvasActions();
  const canvasContainerRef = useRef<HTMLElement | null>(null);
  const viewportHandleRef = useRef<SdCanvasViewportHandle | null>(null);
  useSdScenarioPlayer(viewportHandleRef);

  // Shell subscribes ONLY to coarse structural switches (NEVER hover, spotlight, drag, or animation).
  const isFullscreen = useSdCanvasStore((s) => s.isFullscreen);
  const renderer = useSdCanvasStore((s) => s.renderer);
  const isIsolated = useSdCanvasStore((s) => s.isIsolated);
  const focusHops = useSdCanvasStore((s) => s.focusHops);
  const directionFilter = useSdCanvasStore((s) => s.directionFilter);

  // Mermaid-only subscriptions (values change only when user interacts with Mermaid controls)
  const mermaidSyntaxOverride = useSdCanvasStore((s) => s.mermaidSyntaxOverride);
  const mermaidDirection = useSdCanvasStore((s) => s.mermaidDirection);
  const mermaidGroupByOverride = useSdCanvasStore((s) => s.mermaidGroupByOverride);
  const mermaidLabelMode = useSdCanvasStore((s) => s.mermaidLabelMode);
  const isMermaidSourceVisible = useSdCanvasStore((s) => s.isMermaidSourceVisible);
  const mermaidFitVersion = useSdCanvasStore((s) => s.mermaidFitVersion);
  const mermaidFlowStepIndex = useSdCanvasStore((s) => (s.renderer === "mermaid" ? s.activeFlowStepIndex : null));
  const mermaidPresentedFlowId = useSdCanvasStore((s) => (s.renderer === "mermaid" ? s.presentedFlowId : null));

  const visibleIds = useMemo(() => resolveViewElementIds(model, activeView), [model, activeView]);
  const baseVisibleElements = useMemo(
    () => model.elements.filter((e) => visibleIds.has(e.id)),
    [model.elements, visibleIds],
  );
  const baseVisibleRelationships = useMemo(
    () => model.relationships.filter((r) => visibleIds.has(r.sourceElementId) && visibleIds.has(r.targetElementId)),
    [model.relationships, visibleIds],
  );
  const elMap = useMemo(() => new Map(model.elements.map((e) => [e.id, e])), [model.elements]);
  const activeFlow = useMemo(
    () => (activeView?.flowId ? (model.runtimeFlows.find((f) => f.id === activeView.flowId) ?? null) : null),
    [model.runtimeFlows, activeView],
  );

  // Synchronize external workspace props into the scoped canvas store atomically
  useIsomorphicLayoutEffect(() => {
    actions.syncWorkspaceContext({
      projectId: model.projectId,
      viewId: activeView?.id ?? null,
      viewZoom: activeView?.viewport.zoom ?? 0.9,
      isReadonly,
      selectedElementId,
      visibleElementIds: visibleIds,
      visibleRelationships: baseVisibleRelationships,
      activeFlow,
      runtimeFlows: model.runtimeFlows,
    });
  }, [
    actions,
    model.projectId,
    model.runtimeFlows,
    activeView?.id,
    activeView?.viewport.zoom,
    isReadonly,
    selectedElementId,
    visibleIds,
    baseVisibleRelationships,
    activeFlow,
  ]);

  // Consume transient scenario presentation launch handoff from Flows studio or full-scenario view switch
  useEffect(() => {
    if (!pendingPresentFlow) return;
    actions.presentScenario(pendingPresentFlow.flowId, {
      autoPlay: pendingPresentFlow.autoPlay,
      startAtBeat: pendingPresentFlow.startAtBeat,
    });
    onConsumePendingPresentFlow?.();
  }, [pendingPresentFlow, actions, onConsumePendingPresentFlow]);

  const isolatedSet = useMemo(() => {
    if (!isIsolated || !selectedElementId) return null;
    const hops: 1 | 2 = focusHops === 2 ? 2 : 1;
    return computeFocusNeighborhood(selectedElementId, baseVisibleRelationships, hops, directionFilter);
  }, [isIsolated, selectedElementId, baseVisibleRelationships, focusHops, directionFilter]);

  const visibleElements = useMemo(
    () => (isolatedSet ? baseVisibleElements.filter((e) => isolatedSet.elementIds.has(e.id)) : baseVisibleElements),
    [baseVisibleElements, isolatedSet],
  );
  const visibleRelationships = useMemo(
    () =>
      isolatedSet
        ? baseVisibleRelationships.filter((r) => isolatedSet.relationshipIds.has(r.id))
        : baseVisibleRelationships,
    [baseVisibleRelationships, isolatedSet],
  );
  const focusSet = useMemo(() => {
    if (!focusHops || !selectedElementId) return null;
    return computeFocusNeighborhood(selectedElementId, visibleRelationships, focusHops, directionFilter);
  }, [focusHops, selectedElementId, visibleRelationships, directionFilter]);

  const isMermaid = renderer === "mermaid";
  const perspective = activeView?.activePerspective ?? "none";
  const mermaidFlow = useMemo(
    () =>
      mermaidPresentedFlowId
        ? (model.runtimeFlows.find((f) => f.id === mermaidPresentedFlowId) ?? activeFlow)
        : activeFlow,
    [model.runtimeFlows, mermaidPresentedFlowId, activeFlow],
  );
  const hasActiveFlowSteps = Boolean(mermaidFlow && mermaidFlow.steps.length > 0);
  const effectiveMermaidSyntax: SdMermaidSyntax =
    mermaidSyntaxOverride && (mermaidSyntaxOverride !== "sequence" || hasActiveFlowSteps)
      ? mermaidSyntaxOverride
      : hasActiveFlowSteps
        ? "sequence"
        : "flowchart";

  const hasTrustBoundaries = model.trustBoundaries.length > 0;
  const hasBoundedContexts = model.boundedContexts.length > 0;
  const hasDeployments = model.deploymentNodes.length > 0 && model.deploymentPlacements.length > 0;

  const mermaidGroupOptions = useMemo(() => {
    const opts: Array<{ value: SdMermaidGroupBy; label: string }> = [{ value: "none", label: "Group: None" }];
    if (hasTrustBoundaries) opts.push({ value: "trust_boundary", label: "Group: Trust Zones" });
    if (hasBoundedContexts) opts.push({ value: "bounded_context", label: "Group: Contexts" });
    if (hasDeployments) opts.push({ value: "deployment", label: "Group: Deployment" });
    return opts;
  }, [hasTrustBoundaries, hasBoundedContexts, hasDeployments]);

  const effectiveMermaidGroupBy: SdMermaidGroupBy = useMemo(() => {
    if (mermaidGroupByOverride && mermaidGroupOptions.some((o) => o.value === mermaidGroupByOverride)) {
      return mermaidGroupByOverride;
    }
    if (activeView?.viewType === "deployment" && hasDeployments) return "deployment";
    if (perspective === "security" && hasTrustBoundaries) return "trust_boundary";
    return "none";
  }, [mermaidGroupByOverride, mermaidGroupOptions, activeView?.viewType, hasDeployments, perspective, hasTrustBoundaries]);

  const mermaidSyntaxOptions = useMemo(() => {
    const opts: Array<{ value: SdMermaidSyntax; label: string }> = [
      { value: "flowchart", label: "Style: Flowchart" },
      { value: "c4", label: "Style: C4" },
    ];
    if (hasActiveFlowSteps) {
      opts.push({ value: "sequence", label: "Style: Sequence" });
    }
    return opts;
  }, [hasActiveFlowSteps]);

  const mermaidResult = useMemo(() => {
    if (!isMermaid) return null;
    return buildSdMermaid(model, {
      elements: visibleElements,
      relationships: visibleRelationships,
      activeView,
      activeFlow: mermaidFlow,
      activeFlowStepIndex: mermaidFlowStepIndex,
      focusedElementIds: focusSet?.elementIds ?? null,
      syntax: effectiveMermaidSyntax,
      direction: mermaidDirection,
      groupBy: effectiveMermaidGroupBy,
      density: activeView?.density ?? "auto",
      labelMode: mermaidLabelMode,
      perspective,
      selectedElementId,
    });
  }, [
    isMermaid,
    model,
    visibleElements,
    visibleRelationships,
    activeView,
    mermaidFlow,
    mermaidFlowStepIndex,
    focusSet,
    effectiveMermaidSyntax,
    mermaidDirection,
    effectiveMermaidGroupBy,
    mermaidLabelMode,
    perspective,
    selectedElementId,
  ]);

  const mermaidStructureKey = `${activeView?.id ?? "all"}:${model.revision}:${effectiveMermaidSyntax}:${mermaidDirection}:${effectiveMermaidGroupBy}:${activeView?.density ?? "auto"}:${mermaidLabelMode}:${focusHops}:${focusHops > 0 ? (selectedElementId ?? "") : ""}:${isIsolated ? "iso" : "all"}:${directionFilter}:${visibleElements.length}:${mermaidFlow?.id ?? "none"}:${mermaidFlowStepIndex ?? "all"}`;

  // Stable toolbar imperative callbacks
  const handleRunAutoLayout = useCallback((mode: SdLayoutMode) => {
    void viewportHandleRef.current?.runAutoLayout(mode);
  }, []);
  const handleFitView = useCallback(() => {
    viewportHandleRef.current?.fitView();
  }, []);
  const handleAddNote = useCallback(() => {
    void viewportHandleRef.current?.addNote();
  }, []);
  const handleRemoveSelectedFromView = useCallback(() => {
    void viewportHandleRef.current?.removeSelectedFromView();
  }, []);

  const handleCopyMermaidSource = useCallback(() => {
    const code = mermaidResult?.code.trim();
    if (!code || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(code).then(() => {
      actions.setMermaidCopied(true);
      window.setTimeout(() => actions.setMermaidCopied(false), COPIED_RESET_MS);
    });
  }, [mermaidResult, actions]);

  const handleDownloadMermaidSvg = useCallback(() => {
    const svg = storeApi.getState().mermaidSvg;
    if (!svg) return;
    const viewSlug = activeView?.key || activeView?.id || "architecture";
    triggerTextDownload(svg, `${model.projectId}-${viewSlug}-mermaid.svg`, "image/svg+xml;charset=utf-8");
  }, [storeApi, model.projectId, activeView]);

  const handleExportPng = useCallback(async (): Promise<boolean> => {
    const state = storeApi.getState();
    if (state.isExportingPng) return false;
    const viewSlug = activeView?.key || activeView?.id || "architecture";
    const filename =
      state.renderer === "mermaid"
        ? `${model.projectId}-${viewSlug}-mermaid.png`
        : `${model.projectId}-${viewSlug}.png`;

    if (state.renderer === "mermaid") {
      if (!state.mermaidSvg) return false;
      actions.setExportingPng(true);
      try {
        return await exportMermaidSvgToPng(state.mermaidSvg, canvasContainerRef.current, filename);
      } finally {
        actions.setExportingPng(false);
      }
    }

    if (!viewportHandleRef.current) return false;

    actions.setExportingPng(true);
    try {
      return await viewportHandleRef.current.exportPng(filename);
    } finally {
      actions.setExportingPng(false);
    }
  }, [storeApi, actions, model.projectId, activeView]);

  const handleExportPngClick = useCallback(() => {
    void handleExportPng();
  }, [handleExportPng]);

  useEffect(() => {
    onRegisterPngExporter?.(handleExportPng);
    return () => {
      onRegisterPngExporter?.(null);
    };
  }, [onRegisterPngExporter, handleExportPng]);

  const hasInteractiveNodes =
    visibleElements.length > 0 ||
    (activeView?.notes.length ?? 0) > 0 ||
    (activeView?.frames.length ?? 0) > 0 ||
    (activeView?.viewType === "deployment" && model.deploymentNodes.length > 0);

  const canvasContent = (
    <VStack width="100%" height="100%" gap={0}>
        <SdCanvasToolbar
          model={model}
          activeView={activeView}
          activeFlow={activeFlow}
          selectedElementId={selectedElementId}
          isReadonly={isReadonly}
          allowLocalExploration={allowLocalExploration}
          hasInteractiveNodes={hasInteractiveNodes}
          mermaidElementCount={mermaidResult?.elementCount ?? 0}
          effectiveMermaidSyntax={effectiveMermaidSyntax}
          effectiveMermaidGroupBy={effectiveMermaidGroupBy}
          mermaidSyntaxOptions={mermaidSyntaxOptions}
          mermaidGroupOptions={mermaidGroupOptions}
          onSelectView={onSelectView}
          onSaveViewLayout={onSaveViewLayout}
          onRunAutoLayout={handleRunAutoLayout}
          onFitView={handleFitView}
          onExportPng={handleExportPngClick}
          onAddNote={handleAddNote}
          onRemoveSelectedFromView={handleRemoveSelectedFromView}
          onCopyMermaidSource={handleCopyMermaidSource}
          onDownloadMermaidSvg={handleDownloadMermaidSvg}
        />

        <SdCanvasSaveErrorBanner />

        <section
          ref={canvasContainerRef}
          aria-label="System Design diagram viewport"
          style={{
            width: "100%",
            height: "100%",
            minHeight: 420,
            flex: 1,
            position: "relative",
            display: "flex",
            flexDirection: "column",
            background: "var(--color-background-body)",
            overflow: "hidden",
            contain: "layout style paint",
            isolation: "isolate",
          }}
        >
          {isMermaid && mermaidResult ? (
            <SdMermaidCanvas
              code={mermaidResult.code}
              structureKey={mermaidStructureKey}
              nodeIdToElementId={mermaidResult.nodeIdToElementId}
              elementCount={mermaidResult.elementCount}
              isSourceVisible={isMermaidSourceVisible}
              fitRequestVersion={mermaidFitVersion}
              onSelectElement={onSelectElement}
              onSvgRendered={actions.setMermaidSvg}
            />
          ) : (
            <>
              <SdCanvasViewport
                model={model}
                activeView={activeView}
                diagnostics={diagnostics}
                selectedElementId={selectedElementId}
                isReadonly={isReadonly}
                allowLocalExploration={allowLocalExploration}
                baseVisibleElements={baseVisibleElements}
                baseVisibleRelationships={baseVisibleRelationships}
                visibleElements={visibleElements}
                visibleRelationships={visibleRelationships}
                elMap={elMap}
                viewportHandleRef={viewportHandleRef}
                onSelectElement={onSelectElement}
                onDrillDown={onDrillDown}
                onSaveViewLayout={onSaveViewLayout}
                onApplyOperations={onApplyOperations}
              />
              <SdConnectorHud
                visibleRelationships={visibleRelationships}
                elMap={elMap}
                runtimeFlows={model.runtimeFlows}
                isReadonly={isReadonly}
                onOpenFlowsStudio={onOpenFlowsStudio}
                onShowFullScenario={onShowFullScenario}
              />
            </>
          )}
        </section>
      </VStack>
  );

  if (isFullscreen && typeof document !== "undefined") {
    return createPortal(
      <VStack
        width="100%"
        height="100%"
        gap={0}
        role="dialog"
        aria-modal="true"
        aria-label={`${activeView?.name ?? model.name} fullscreen canvas`}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 100,
          width: "100vw",
          height: "100vh",
          background: "var(--color-background-body)",
        }}
      >
        {canvasContent}
      </VStack>,
      document.body,
    );
  }

  return canvasContent;
}

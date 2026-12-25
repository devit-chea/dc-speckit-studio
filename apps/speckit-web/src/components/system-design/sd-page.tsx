import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader, LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserSystemDesignClient,
  SdBlastRadius,
  SdProjectSummary,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { formatError, type ChatWidth } from "../../api";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import { buildSystemDesignHash, navigateHash, type SdInspectorTab, type SdViewMode } from "../../routes";
import { SdAgentPanel } from "./sd-agent-panel";
import { ImportProjectArchiveDialog } from "./sd-archive-import-dialog";
import { SdCanvas, type SdPendingScenarioLaunch } from "./sd-canvas";
import { SdCatalogRail } from "./sd-catalog-rail";
import { SdCatalogTable } from "./sd-catalog-table";
import { SdCodeView } from "./sd-code-view";
import { SdDiagnosticsPanel } from "./sd-diagnostics-panel";
import { ManageDeploymentDialog } from "./sd-deployment-dialog";
import {
  CreateElementDialog,
  CreateSdProjectDialog,
  DeleteSdProjectDialog,
  ImportExportDialogs,
} from "./sd-dialogs";
import { SdElementInspector } from "./sd-element-inspector";
import { SdFlowsPanel } from "./sd-flows-panel";
import { SdGovernancePanel } from "./sd-governance-panel";
import { ProjectSettingsDialog } from "./sd-project-settings-dialog";
import { SdProjectsLanding } from "./sd-projects-landing";
import { SdShareDialog } from "./sd-share-dialog";
import { SdSnapshotsPanel } from "./sd-snapshots-panel";
import { triggerTextDownload } from "./sd-svg-export";
import { SdTopBar } from "./sd-top-bar";
import { SdViewSettingsDialog } from "./sd-view-settings-dialog";
import { useSdWorkspace } from "./use-sd-workspace";

export interface SdPageProps {
  client: BrowserSystemDesignClient;
  gateway: AcpGatewayClient | null;
  projects: readonly SdProjectSummary[];
  projectId: string | null;
  viewMode?: SdViewMode;
  diagramId?: string;
  elementId?: string;
  inspectorTab?: SdInspectorTab;
  sessionId?: string;
  chatWidth?: ChatWidth;
  isReadonly: boolean;
  isAutoTitleEnabled?: boolean;
  onProjectsChanged: (selectId?: string | null) => void;
  onConversationsChanged?: () => void;
}

export function SdPage(props: SdPageProps) {
  const { client, gateway, projects, projectId, isReadonly } = props;
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isImportProjectOpen, setIsImportProjectOpen] = useState(false);
  const [editingLandingProject, setEditingLandingProject] = useState<SdProjectSummary | null>(null);
  const [deletingProject, setDeletingProject] = useState<SdProjectSummary | null>(null);
  const [duplicatingProjectId, setDuplicatingProjectId] = useState<string | null>(null);
  const [exportingProjectId, setExportingProjectId] = useState<string | null>(null);
  const [landingActionError, setLandingActionError] = useState<string | null>(null);
  const [isCreateElementOpen, setIsCreateElementOpen] = useState(false);
  const [viewDialogMode, setViewDialogMode] = useState<"create" | "edit" | null>(null);
  const [deploymentDialogElId, setDeploymentDialogElId] = useState<string | null | undefined>(undefined);
  const [isProjectSettingsOpen, setIsProjectSettingsOpen] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [ioDialogMode, setIoDialogMode] = useState<"import" | "export" | null>(null);
  const [pendingDeleteElement, setPendingDeleteElement] = useState<{ id: string; name: string; blast: SdBlastRadius | null } | null>(null);
  const [pendingPresentFlow, setPendingPresentFlow] = useState<SdPendingScenarioLaunch | null>(null);
  const consumePendingPresentFlow = useCallback(() => setPendingPresentFlow(null), []);
  const livePngExporterRef = useRef<(() => Promise<boolean>) | null>(null);
  const handleRegisterPngExporter = useCallback((exporter: (() => Promise<boolean>) | null) => {
    livePngExporterRef.current = exporter;
  }, []);

  const viewMode: SdViewMode = props.viewMode ?? "canvas";
  const inspectorTab: SdInspectorTab = props.inspectorTab ?? "detail";
  const effectiveInspectorTab: SdInspectorTab =
    viewMode === "agent" && inspectorTab === "agent" ? "detail" : inspectorTab;

  const ws = useSdWorkspace(client, projectId);
  const model = ws.model;

  const leftPanel = useStudioPanel({
    slot: "left-sub-panel",
    label: "Architecture Catalog",
    storageKey: "sd-catalog",
    defaultOpen: true,
    isEnabled: Boolean(projectId && model),
  });
  const rightPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "Inspector & AI Agent",
    storageKey: "sd-inspector",
    defaultOpen: true,
    isEnabled: Boolean(projectId && model),
  });

  const leftResize = useResizable({
    defaultSize: 272,
    minSize: 210,
    maxSize: 400,
    collapsible: true,
    isCollapsed: !leftPanel.isOpen,
    onCollapseChange: (isCollapsed) => leftPanel.setOpen(!isCollapsed),
    autoSaveId: "sd-left-rail",
  });
  const rightResize = useResizable({
    defaultSize: 420,
    minSize: 320,
    maxSize: 680,
    collapsible: true,
    isCollapsed: !rightPanel.isOpen,
    onCollapseChange: (isCollapsed) => rightPanel.setOpen(!isCollapsed),
    autoSaveId: "sd-right-inspector",
  });

  const activeView =
    model && props.diagramId
      ? (model.views.find((v) => v.id === props.diagramId || v.key === props.diagramId) ?? model.views[0] ?? null)
      : (model?.views[0] ?? null);

  const updateRoute = useCallback(
    (patch: {
      view?: SdViewMode;
      diagramId?: string;
      elementId?: string;
      inspector?: SdInspectorTab;
      sessionId?: string;
    }) => {
      if (!projectId) return;
      navigateHash(
        buildSystemDesignHash(projectId, {
          view: patch.view ?? viewMode,
          diagramId: patch.diagramId ?? activeView?.id,
          elementId: patch.elementId !== undefined ? patch.elementId : props.elementId,
          inspector: patch.inspector ?? inspectorTab,
          sessionId: patch.sessionId !== undefined ? patch.sessionId : props.sessionId,
        }),
      );
    },
    [projectId, viewMode, activeView?.id, props.elementId, inspectorTab, props.sessionId],
  );

  // Clear pending element deletion dialog when switching projects
  useEffect(() => {
    setPendingDeleteElement(null);
  }, [projectId]);

  const handleDrillDown = useCallback(
    async (elementId: string) => {
      if (!model || !projectId) return;
      const el = model.elements.find((e) => e.id === elementId);
      if (!el) return;
      const existing = model.views.find((v) => v.scopeElementId === elementId);
      if (existing) {
        updateRoute({ view: "canvas", diagramId: existing.id });
        return;
      }
      if (isReadonly) return;
      const childType = el.kind === "system" ? "container" : "component";
      const children = model.elements.filter((c) => c.parentElementId === elementId).map((c) => c.id);
      const created = await client.createSystemDesignView(projectId, {
        name: `${el.name} (${childType})`,
        viewType: childType,
        scopeElementId: elementId,
        includeElementIds: children,
      });
      await ws.refresh();
      updateRoute({ view: "canvas", diagramId: created.view.id });
    },
    [model, projectId, isReadonly, client, ws, updateRoute],
  );

  const handlePresentFlowOnCanvas = useCallback(
    (flowId: string, opts?: { autoPlay?: boolean; startAtBeat?: number | null }) => {
      if (!model) return;
      const flow = model.runtimeFlows.find((f) => f.id === flowId);
      if (!flow) return;
      setPendingPresentFlow({
        flowId,
        autoPlay: opts?.autoPlay ?? flow.steps.length > 0,
        startAtBeat: opts?.startAtBeat,
        nonce: Date.now(),
      });
      updateRoute({ view: "canvas" });
    },
    [model, updateRoute],
  );

  const handleShowFullScenario = useCallback(
    async (flowId: string, beatIndex: number | null) => {
      if (!model || !projectId) return;
      const flow = model.runtimeFlows.find((f) => f.id === flowId);
      if (!flow) return;
      const neededIds = [...new Set(flow.steps.flatMap((s) => [s.sourceElementId, s.targetElementId]))];

      // 1. Prefer an existing view that already contains all participating elements (works in read-only mode)
      const matchingExisting =
        model.views.find((v) => v.flowId === flowId) ??
        model.views.find((v) => {
          if (v.viewType === "deployment") return false;
          if (v.nodes.length === 0 && !v.scopeElementId && !v.boundedContextId) return true;
          const nodeIds = new Set(v.nodes.map((n) => n.elementId).filter(Boolean));
          return neededIds.every((id) => nodeIds.has(id));
        });

      if (matchingExisting) {
        setPendingPresentFlow({ flowId, autoPlay: false, startAtBeat: beatIndex, nonce: Date.now() });
        updateRoute({ view: "canvas", diagramId: matchingExisting.id });
        return;
      }

      // 2. When editable and no existing view covers all participants, create a dedicated flow view
      if (isReadonly) return;
      const created = await client.createSystemDesignView(projectId, {
        name: `Flow: ${flow.name}`,
        viewType: "flow",
        flowId,
        includeElementIds: neededIds,
      });
      await ws.refresh();
      setPendingPresentFlow({ flowId, autoPlay: false, startAtBeat: beatIndex, nonce: Date.now() });
      updateRoute({ view: "canvas", diagramId: created.view.id });
    },
    [model, projectId, isReadonly, client, ws, updateRoute],
  );

  const handleRequestDeleteElement = useCallback(
    async (elementId: string) => {
      if (!model || !projectId) return;
      const el = model.elements.find((e) => e.id === elementId);
      if (!el) return;
      try {
        const impact = await client.previewSystemDesignImpact(projectId, [{ op: "delete_element", keyOrId: el.id }]);
        setPendingDeleteElement({ id: el.id, name: el.name, blast: impact.blastRadius });
      } catch {
        setPendingDeleteElement({ id: el.id, name: el.name, blast: null });
      }
    },
    [model, projectId, client],
  );

  const handleDuplicateLandingProject = useCallback(
    async (project: SdProjectSummary) => {
      if (isReadonly || duplicatingProjectId) return;
      setDuplicatingProjectId(project.id);
      setLandingActionError(null);
      try {
        const dup = await client.duplicateSystemDesignProject(project.id, {
          name: `${project.name} (Copy)`,
        });
        props.onProjectsChanged(dup.project.id);
      } catch (err) {
        setLandingActionError(formatError(err));
      } finally {
        setDuplicatingProjectId(null);
      }
    },
    [client, duplicatingProjectId, isReadonly, props.onProjectsChanged],
  );

  const handleExportLandingProject = useCallback(
    async (project: SdProjectSummary) => {
      if (exportingProjectId) return;
      setExportingProjectId(project.id);
      setLandingActionError(null);
      try {
        const res = await client.exportSystemDesignArchive(project.id);
        triggerTextDownload(
          JSON.stringify(res.archive, null, 2),
          res.filename,
          "application/json;charset=utf-8",
        );
      } catch (err) {
        setLandingActionError(formatError(err));
      } finally {
        setExportingProjectId(null);
      }
    },
    [client, exportingProjectId],
  );

  // Project Landing / Overview Page when no projectId selected
  if (!projectId) {
    return (
      <>
        <SdProjectsLanding
          projects={projects}
          isReadonly={isReadonly}
          duplicatingProjectId={duplicatingProjectId}
          exportingProjectId={exportingProjectId}
          actionError={landingActionError}
          onDismissError={() => setLandingActionError(null)}
          onOpenProject={(id, view) => navigateHash(buildSystemDesignHash(id, view ? { view } : {}))}
          onCreateProject={() => setIsCreateProjectOpen(true)}
          onImportProject={() => setIsImportProjectOpen(true)}
          onExportProject={(project) => void handleExportLandingProject(project)}
          onEditProjectSettings={(project) => setEditingLandingProject(project)}
          onDuplicateProject={(project) => void handleDuplicateLandingProject(project)}
          onDeleteProject={(project) => setDeletingProject(project)}
        />

        <CreateSdProjectDialog
          isOpen={isCreateProjectOpen}
          client={client}
          onOpenChange={setIsCreateProjectOpen}
          onCreated={(id) => {
            props.onProjectsChanged(id);
            navigateHash(buildSystemDesignHash(id));
          }}
        />
        <ImportProjectArchiveDialog
          isOpen={isImportProjectOpen}
          client={client}
          onOpenChange={setIsImportProjectOpen}
          onImported={(id) => {
            props.onProjectsChanged(id);
            navigateHash(buildSystemDesignHash(id));
          }}
        />
        <ProjectSettingsDialog
          isOpen={editingLandingProject !== null}
          client={client}
          model={
            editingLandingProject
              ? {
                  projectId: editingLandingProject.id,
                  name: editingLandingProject.name,
                  description: editingLandingProject.description,
                  profiles: editingLandingProject.profiles,
                }
              : null
          }
          onOpenChange={(open) => {
            if (!open) setEditingLandingProject(null);
          }}
          onSaved={() => {
            props.onProjectsChanged(null);
          }}
        />
        <DeleteSdProjectDialog
          project={deletingProject}
          client={client}
          onClose={() => setDeletingProject(null)}
          onDeleted={() => props.onProjectsChanged(null)}
        />
      </>
    );
  }

  if (ws.isLoading && !model) {
    return (
      <Center width="100%" height="100%" padding={6}>
        <Spinner size="lg" label="Loading System Design project…" />
      </Center>
    );
  }

  if (ws.error || !model) {
    return (
      <VStack gap={3} padding={6}>
        <Banner
          status="error"
          title="Unable to load System Design project"
          description={ws.error ?? "System Design service is unavailable."}
          endContent={<Button label="Retry" size="sm" variant="secondary" onClick={() => void ws.refresh()} />}
        />
      </VStack>
    );
  }

  const pendingProposalCount = ws.proposals.filter((p) => p.status === "pending").length;

  return (
    <>
      <Layout
        height="fill"
        header={
          <LayoutHeader padding={0} hasDivider label="System Design workspace header">
            <SdTopBar
              model={model}
              activeView={activeView}
              viewMode={viewMode}
              diagnosticsSummary={ws.diagnosticsSummary}
              pendingProposalCount={pendingProposalCount}
              canUndo={ws.canUndo}
              canRedo={ws.canRedo}
              isReadonly={isReadonly}
              isCatalogVisible={leftPanel.isOpen}
              onToggleCatalog={leftPanel.toggle}
              isInspectorVisible={rightPanel.isOpen}
              onToggleInspector={rightPanel.toggle}
              onSelectView={(vid) => updateRoute({ diagramId: vid })}
              onSelectViewMode={(mode) => updateRoute({ view: mode })}
              onUndo={() => void ws.undo()}
              onRedo={() => void ws.redo()}
              onOpenNewElement={() => setIsCreateElementOpen(true)}
              onOpenNewView={() => setViewDialogMode("create")}
              onOpenEditView={() => setViewDialogMode("edit")}
              onOpenManageDeployment={() => setDeploymentDialogElId(props.elementId ?? null)}
              onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
              onOpenImport={() => setIoDialogMode("import")}
              onOpenExport={() => setIoDialogMode("export")}
              onOpenShare={() => setIsShareDialogOpen(true)}
              onSelectElement={(id) => {
                updateRoute({ elementId: id, inspector: "detail" });
                if (!rightPanel.isOpen) rightPanel.setOpen(true);
              }}
              onResetDrilldown={() => updateRoute({ view: "canvas", diagramId: model.views[0]?.id })}
            />
          </LayoutHeader>
        }
        start={
          <>
            <LayoutPanel label="System Design Catalog" padding={0} resizable={leftResize}>
              <SdCatalogRail
                model={model}
                activeViewId={activeView?.id ?? null}
                selectedElementId={props.elementId ?? null}
                diagnostics={ws.diagnostics}
                isReadonly={isReadonly}
                onSelectView={(vid) => updateRoute({ diagramId: vid })}
                onOpenNewView={() => setViewDialogMode("create")}
                onOpenNewElement={() => setIsCreateElementOpen(true)}
                onSelectElement={(id) => {
                  updateRoute({ elementId: id, inspector: "detail" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
              />
            </LayoutPanel>
            <ResizeHandle
              direction="horizontal"
              hasDivider
              isAlwaysVisible={false}
              resizable={leftResize.props}
              label="Resize System Design catalog panel"
            />
          </>
        }
        content={
          <LayoutContent
            padding={0}
            isScrollable={viewMode !== "canvas" && viewMode !== "agent" && viewMode !== "flows" && viewMode !== "code"}
            role={viewMode === "agent" ? "main" : undefined}
            label={viewMode === "agent" ? "System Design AI Conversation" : undefined}
          >
            {viewMode === "canvas" && (
              <SdCanvas
                model={model}
                activeView={activeView}
                diagnostics={ws.diagnostics}
                selectedElementId={props.elementId ?? null}
                isReadonly={isReadonly}
                pendingPresentFlow={pendingPresentFlow}
                onConsumePendingPresentFlow={consumePendingPresentFlow}
                onOpenFlowsStudio={() => updateRoute({ view: "flows" })}
                onShowFullScenario={(flowId, beatIndex) => void handleShowFullScenario(flowId, beatIndex)}
                onSelectElement={(id) => updateRoute({ elementId: id ?? "" })}
                onSelectView={(vid) => updateRoute({ diagramId: vid })}
                onDrillDown={(id) => void handleDrillDown(id)}
                onRegisterPngExporter={handleRegisterPngExporter}
                onSaveViewLayout={ws.saveViewLayout}
                onApplyOperations={ws.applyOperations}
              />
            )}
            {viewMode === "catalog" && (
              <SdCatalogTable
                model={model}
                searchQuery=""
                selectedElementId={props.elementId ?? null}
                onSelectElement={(id) => {
                  updateRoute({ elementId: id, inspector: "detail" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
              />
            )}
            {viewMode === "flows" && (
              <SdFlowsPanel
                model={model}
                isReadonly={isReadonly}
                onApplyOperations={ws.applyOperations}
                onOpenFlowOnCanvas={(flowId, opts) => handlePresentFlowOnCanvas(flowId, opts)}
              />
            )}
            {viewMode === "governance" && (
              <SdGovernancePanel
                model={model}
                isReadonly={isReadonly}
                onApplyOperations={ws.applyOperations}
                onSelectElement={(id) => {
                  updateRoute({ view: "canvas", elementId: id, inspector: "detail" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
              />
            )}
            {viewMode === "code" && (
              <SdCodeView
                client={client}
                projectId={projectId}
                model={model}
                activeView={activeView}
                isReadonly={isReadonly}
                diagnostics={ws.diagnostics}
                selectedElementId={props.elementId ?? null}
                onSelectElement={(id) => {
                  updateRoute({ elementId: id, inspector: "detail" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onOpenDiagnostics={() => {
                  updateRoute({ inspector: "diagnostics" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onModelUpdated={ws.refresh}
              />
            )}
            {viewMode === "agent" && (
              <SdAgentPanel
                client={client}
                gateway={gateway}
                projectId={projectId}
                projectName={model.name}
                model={model}
                activeView={activeView}
                selectedElementId={props.elementId ?? null}
                proposals={ws.proposals}
                requestedConversationId={props.sessionId}
                layout="center"
                chatWidth={props.chatWidth}
                isReadonly={isReadonly}
                isAutoTitleEnabled={props.isAutoTitleEnabled}
                onToggleLayout={() => {
                  updateRoute({ view: "canvas", inspector: "agent" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onProposalsChanged={ws.refreshProposals}
                onConversationsChanged={props.onConversationsChanged}
                onSelectConversationRoute={(cid) => updateRoute({ sessionId: cid })}
                onApplyProposal={ws.applyProposal}
                onRejectProposal={ws.rejectProposal}
                onJumpToElement={(keyOrId) => {
                  const match = model.elements.find((e) => e.id === keyOrId || e.key === keyOrId);
                  if (match) {
                    updateRoute({ view: "canvas", elementId: match.id, inspector: "detail" });
                    if (!rightPanel.isOpen) rightPanel.setOpen(true);
                  }
                }}
                onJumpToFlow={(flowKeyOrId) => {
                  const match = model.runtimeFlows.find((f) => f.id === flowKeyOrId || f.key === flowKeyOrId);
                  if (match) handlePresentFlowOnCanvas(match.id, { autoPlay: true });
                }}
                onJumpToAdr={() => updateRoute({ view: "governance" })}
              />
            )}
          </LayoutContent>
        }
        end={
          <>
            <ResizeHandle
              direction="horizontal"
              hasDivider
              isReversed
              isAlwaysVisible={false}
              resizable={rightResize.props}
              label="Resize System Design inspector panel"
            />
            <LayoutPanel
              label="System Design Inspector & AI Agent"
              padding={0}
              isScrollable={false}
              resizable={rightResize}
            >
              <VStack gap={0} style={{ height: "100%" }}>
                <Section variant="transparent" paddingInline={4} paddingBlockStart={1} paddingBlockEnd={0}>
                  <TabList
                    value={effectiveInspectorTab}
                    onChange={(v) => updateRoute({ inspector: v as SdInspectorTab })}
                    size="sm"
                    layout="fill"
                    hasDivider
                    isFullBleed
                  >
                    <Tab value="detail" label="Detail" />
                    {viewMode !== "agent" && (
                      <Tab
                        value="agent"
                        label="AI Agent"
                        endContent={
                          pendingProposalCount > 0 ? (
                            <Badge label={String(pendingProposalCount)} variant="info" />
                          ) : undefined
                        }
                      />
                    )}
                    <Tab value="diagnostics" label={`Checks (${ws.diagnostics.length})`} />
                    <Tab value="snapshots" label="History" />
                  </TabList>
                </Section>

                <VStack
                  gap={0}
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: effectiveInspectorTab === "agent" ? "hidden" : "auto",
                  }}
                >
                  {effectiveInspectorTab === "detail" && (
                    <SdElementInspector
                      model={model}
                      selectedElementId={props.elementId ?? null}
                      diagnostics={ws.diagnostics}
                      isReadonly={isReadonly}
                      onSelectElement={(id) => updateRoute({ elementId: id })}
                      onApplyOperations={ws.applyOperations}
                      onRequestDeleteElement={(id) => void handleRequestDeleteElement(id)}
                      onOpenManageDeployments={(id) => setDeploymentDialogElId(id)}
                    />
                  )}
                  {effectiveInspectorTab === "agent" && viewMode !== "agent" && (
                    <SdAgentPanel
                      client={client}
                      gateway={gateway}
                      projectId={projectId}
                      projectName={model.name}
                      model={model}
                      activeView={activeView}
                      selectedElementId={props.elementId ?? null}
                      proposals={ws.proposals}
                      requestedConversationId={props.sessionId}
                      layout="sidebar"
                      chatWidth={props.chatWidth}
                      isReadonly={isReadonly}
                      isAutoTitleEnabled={props.isAutoTitleEnabled}
                      onToggleLayout={() => updateRoute({ view: "agent" })}
                      onProposalsChanged={ws.refreshProposals}
                      onConversationsChanged={props.onConversationsChanged}
                      onSelectConversationRoute={(cid) => updateRoute({ sessionId: cid })}
                      onApplyProposal={ws.applyProposal}
                      onRejectProposal={ws.rejectProposal}
                      onJumpToElement={(keyOrId) => {
                        const match = model.elements.find((e) => e.id === keyOrId || e.key === keyOrId);
                        if (match) updateRoute({ elementId: match.id, inspector: "detail" });
                      }}
                      onJumpToFlow={(flowKeyOrId) => {
                        const match = model.runtimeFlows.find((f) => f.id === flowKeyOrId || f.key === flowKeyOrId);
                        if (match) handlePresentFlowOnCanvas(match.id, { autoPlay: true });
                      }}
                      onJumpToAdr={() => updateRoute({ view: "governance" })}
                    />
                  )}
                  {effectiveInspectorTab === "diagnostics" && (
                    <SdDiagnosticsPanel
                      diagnostics={ws.diagnostics}
                      waivedDiagnostics={ws.waivedDiagnostics}
                      adrs={model.adrs}
                      summary={ws.diagnosticsSummary}
                      isReadonly={isReadonly}
                      onJumpToElement={(id) => updateRoute({ view: "canvas", elementId: id, inspector: "detail" })}
                      onApplyOperations={ws.applyOperations}
                    />
                  )}
                  {effectiveInspectorTab === "snapshots" && (
                    <SdSnapshotsPanel
                      client={client}
                      projectId={projectId}
                      snapshots={ws.snapshots}
                      isReadonly={isReadonly}
                      onChanged={ws.refresh}
                    />
                  )}
                </VStack>
              </VStack>
            </LayoutPanel>
          </>
        }
      />

      <CreateElementDialog
        isOpen={isCreateElementOpen}
        model={model}
        onOpenChange={setIsCreateElementOpen}
        onCreate={(ops) => ws.applyOperations(ops, { label: "Add architecture element" })}
      />
      <SdViewSettingsDialog
        isOpen={viewDialogMode !== null}
        mode={viewDialogMode ?? "create"}
        client={client}
        model={model}
        activeView={activeView}
        onOpenChange={(open) => !open && setViewDialogMode(null)}
        onSaved={async (selectViewId) => {
          await ws.refresh();
          if (selectViewId) updateRoute({ view: "canvas", diagramId: selectViewId });
        }}
      />
      <ManageDeploymentDialog
        isOpen={deploymentDialogElId !== undefined}
        model={model}
        initialElementId={deploymentDialogElId ?? null}
        onOpenChange={(open) => !open && setDeploymentDialogElId(undefined)}
        onApplyOperations={ws.applyOperations}
      />
      <ProjectSettingsDialog
        isOpen={isProjectSettingsOpen}
        client={client}
        model={model}
        onOpenChange={setIsProjectSettingsOpen}
        onSaved={async () => {
          await ws.refresh();
          props.onProjectsChanged(projectId);
        }}
      />
      <SdShareDialog
        isOpen={isShareDialogOpen}
        onOpenChange={setIsShareDialogOpen}
        client={client}
        projectId={projectId}
        projectName={model.name}
        defaultViewId={activeView?.id ?? null}
        defaultViewName={activeView?.name ?? null}
        isReadonly={isReadonly}
      />
      <ImportExportDialogs
        mode={ioDialogMode}
        client={client}
        projectId={projectId}
        model={model}
        activeView={activeView}
        onExportLivePng={() => (livePngExporterRef.current ? livePngExporterRef.current() : Promise.resolve(false))}
        onClose={() => setIoDialogMode(null)}
        onImported={async () => {
          await ws.refresh();
          props.onProjectsChanged(projectId);
        }}
      />

      {pendingDeleteElement && (
        <Dialog isOpen onOpenChange={(o) => !o && setPendingDeleteElement(null)} width={500} padding={5}>
          <Layout
            defaultHasDividers
            header={
              <DialogHeader
                title={`Delete "${pendingDeleteElement.name}" from project?`}
                onOpenChange={() => setPendingDeleteElement(null)}
              />
            }
            content={
              <LayoutContent>
                <VStack gap={3}>
                  <Banner
                    status="warning"
                    title="Canonical element deletion"
                    description={
                      pendingDeleteElement.blast?.summary ??
                      "This permanently deletes the element and cascades to connected relationships, views, flows, and links."
                    }
                  />
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter>
                <HStack justify="end" gap={2}>
                  <Button label="Cancel" variant="ghost" onClick={() => setPendingDeleteElement(null)} />
                  <Button
                    label="Confirm Permanent Delete"
                    variant="destructive"
                    onClick={async () => {
                      const id = pendingDeleteElement.id;
                      setPendingDeleteElement(null);
                      await ws.applyOperations([{ op: "delete_element", keyOrId: id }], {
                        label: `Delete ${pendingDeleteElement.name}`,
                        confirmDestructive: true,
                      });
                      updateRoute({ elementId: "" });
                    }}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Dialog>
      )}
    </>
  );
}

import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import {
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  LayoutPanel,
} from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserErdClient,
  ErdProjectSummary,
  SubDiagramMode,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { type ChatWidth, formatError } from "../../api";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import type { ErdInspectorTab, ErdViewMode } from "../../routes";
import { ErdAgentPanel } from "./erd-agent-panel";
import { ErdImportProjectArchiveDialog } from "./erd-archive-import-dialog";
import { ErdCanvas, type FocusModeHops } from "./erd-canvas";
import { ErdCatalogRail } from "./erd-catalog-rail";
import { ErdCatalogTable } from "./erd-catalog-table";
import { ErdCodeView } from "./erd-code-view";
import { ErdDiagnosticsPanel } from "./erd-diagnostics-panel";
import {
  ErdDiagramDialog,
  type ErdDiagramDialogPayload,
} from "./erd-diagram-dialog";
import {
  BlastRadiusConfirmDialog,
  CreateErdProjectDialog,
  DeleteErdProjectDialog,
  ErdExportDialog,
  ErdImportDialog,
  RenameErdProjectDialog,
} from "./erd-dialogs";
import { computeAutoLayout } from "./erd-layout";
import { ErdProjectsLanding } from "./erd-projects-landing";
import { ErdSnapshotsPanel } from "./erd-snapshots-panel";
import {
  downloadPngFromSvg,
  downloadSvgFile,
  renderDiagramToSvg,
} from "./erd-svg-export";
import { ErdTableInspector } from "./erd-table-inspector";
import { ErdTopBar } from "./erd-top-bar";
import { useErdWorkspace } from "./use-erd-workspace";

export interface ErdPageProps {
  client: BrowserErdClient;
  gateway: AcpGatewayClient | null;
  erdProjects: ErdProjectSummary[];
  selectedProjectId: string | null;
  initialView?: ErdViewMode;
  initialDiagramId?: string;
  initialTableId?: string;
  initialInspector?: ErdInspectorTab;
  initialSessionId?: string;
  chatWidth?: ChatWidth;
  isReadonly: boolean;
  isAutoTitleEnabled?: boolean;
  colorMode?: "light" | "dark";
  onSelectProject: (
    projectId: string | null,
    opts?: {
      view?: ErdViewMode;
      diagramId?: string;
      tableId?: string;
      inspector?: ErdInspectorTab;
      sessionId?: string;
    },
  ) => void;
  onProjectsChanged: (selectId?: string | null) => void;
  onConversationsChanged?: () => void;
}

export async function executeErdDialogPngExport(params: {
  liveExporter: (() => Promise<boolean>) | null;
  fallbackExport: () => Promise<void>;
}): Promise<"live" | "fallback"> {
  if (params.liveExporter) {
    const exported = await params.liveExporter();
    if (exported) return "live";
  }
  await params.fallbackExport();
  return "fallback";
}

export function resolveErdViewRouteOpts(
  current: {
    diagramId?: string;
    tableId?: string;
    inspector?: ErdInspectorTab;
    sessionId?: string;
  },
  nextView: ErdViewMode,
  overrides?: { inspector?: ErdInspectorTab; tableId?: string },
): {
  view: ErdViewMode;
  diagramId?: string;
  tableId?: string;
  inspector?: ErdInspectorTab;
  sessionId?: string;
} {
  const inspector =
    overrides?.inspector ??
    (nextView === "agent" && current.inspector === "agent"
      ? undefined
      : current.inspector);
  const sessionId =
    nextView !== "agent" && current.sessionId === "new"
      ? undefined
      : current.sessionId;
  return {
    view: nextView,
    diagramId: current.diagramId,
    tableId: overrides?.tableId ?? current.tableId,
    inspector,
    sessionId,
  };
}

export function resolveErdInspectorRouteOpts(
  current: {
    view?: ErdViewMode;
    diagramId?: string;
    tableId?: string;
    sessionId?: string;
  },
  nextInspector: ErdInspectorTab,
): {
  view?: ErdViewMode;
  diagramId?: string;
  tableId?: string;
  inspector: ErdInspectorTab;
  sessionId?: string;
} {
  return {
    view: current.view,
    diagramId: current.diagramId,
    tableId: current.tableId,
    inspector: nextInspector,
    sessionId: current.sessionId,
  };
}

export function shouldConfirmDiagramSwitch(params: {
  viewMode: ErdViewMode;
  isCodeDirty: boolean;
  currentDiagramId: string | null;
  nextDiagramId: string;
}): boolean {
  return (
    params.viewMode === "code" &&
    params.isCodeDirty &&
    params.nextDiagramId !== params.currentDiagramId
  );
}

function ErdProjectWorkspace(props: {
  client: BrowserErdClient;
  gateway: AcpGatewayClient | null;
  project: ErdProjectSummary;
  initialView?: ErdViewMode;
  initialDiagramId?: string;
  initialTableId?: string;
  initialInspector?: ErdInspectorTab;
  initialSessionId?: string;
  chatWidth?: ChatWidth;
  isReadonly: boolean;
  isAutoTitleEnabled?: boolean;
  colorMode?: "light" | "dark";
  onBackToAll: () => void;
  onChangeViewRoute: (
    nextView: ErdViewMode,
    opts?: { inspector?: ErdInspectorTab; tableId?: string },
  ) => void;
  onChangeInspectorRoute: (nextInspector: ErdInspectorTab) => void;
  onSelectConversationRoute: (
    conversationId: string | undefined,
    opts?: { view?: ErdViewMode; inspector?: ErdInspectorTab },
  ) => void;
  onProjectsChanged: () => void;
  onConversationsChanged?: () => void;
}) {
  const ws = useErdWorkspace(
    props.client,
    props.project.id,
    props.initialDiagramId,
  );
  const [viewMode, setViewMode] = useState<ErdViewMode>(
    props.initialView ?? "canvas",
  );
  const [inspectorTab, setInspectorTab] = useState<ErdInspectorTab>(
    props.initialInspector ?? "detail",
  );
  useEffect(() => {
    setViewMode(props.initialView ?? "canvas");
  }, [props.initialView, props.initialSessionId]);
  useEffect(() => {
    setInspectorTab(props.initialInspector ?? "detail");
  }, [props.initialInspector, props.initialSessionId]);
  useEffect(() => {
    if (viewMode === "agent" && inspectorTab === "agent") {
      setInspectorTab("detail");
    }
  }, [viewMode, inspectorTab]);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(
    props.initialTableId ?? null,
  );
  const [focusHops, setFocusHops] = useState<FocusModeHops>(0);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const livePngExporterRef = useRef<(() => Promise<boolean>) | null>(null);
  const handleRegisterPngExporter = useCallback((exporter: (() => Promise<boolean>) | null) => {
    livePngExporterRef.current = exporter;
  }, []);
  const [isCodeDirty, setIsCodeDirty] = useState(false);
  const [pendingDiagramSwitchId, setPendingDiagramSwitchId] = useState<string | null>(null);
  useEffect(() => {
    if (viewMode !== "code") {
      setIsCodeDirty(false);
      setPendingDiagramSwitchId(null);
    }
  }, [viewMode]);
  const [diagramDialog, setDiagramDialog] = useState<{
    isOpen: boolean;
    editingDiagram: SubDiagramSummary | null;
    initialMode?: SubDiagramMode;
    initialDomainIds?: string[];
  }>({ isOpen: false, editingDiagram: null });
  const leftPanel = useStudioPanel({
    slot: "left-sub-panel",
    label: "Schema Catalog",
    storageKey: "erd-catalog",
    defaultOpen: true,
    isEnabled: Boolean(!ws.isLoading && ws.schema),
  });
  const rightPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "Inspector & AI Agent",
    storageKey: "erd-inspector",
    defaultOpen: true,
    isEnabled: Boolean(!ws.isLoading && ws.schema),
  });
  const leftResize = useResizable({
    defaultSize: 272,
    minSize: 210,
    maxSize: 400,
    collapsible: true,
    isCollapsed: !leftPanel.isOpen,
    onCollapseChange: (isCollapsed) => leftPanel.setOpen(!isCollapsed),
    autoSaveId: "erd-left-rail",
  });
  const rightResize = useResizable({
    defaultSize: 380,
    minSize: 300,
    maxSize: 560,
    collapsible: true,
    isCollapsed: !rightPanel.isOpen,
    onCollapseChange: (isCollapsed) => rightPanel.setOpen(!isCollapsed),
    autoSaveId: "erd-right-inspector",
  });

  // Global ERD keyboard shortcuts (Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z redo, F focus cycle, Esc exit focus)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !isInput) {
        e.preventDefault();
        if (e.shiftKey) void ws.redo();
        else void ws.undo();
        return;
      }
      if (isInput) return;
      if (e.key === "Escape" && focusHops > 0) {
        setFocusHops(0);
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        e.key.toLowerCase() === "f" &&
        selectedTableId
      ) {
        e.preventDefault();
        setFocusHops((prev) => ((prev + 1) % 3) as FocusModeHops);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ws.undo, ws.redo, focusHops, selectedTableId]);

  if (ws.isLoading || !ws.schema) {
    return (
      <Center height="100%" padding={6}>
        <VStack gap={3} align="center">
          <Spinner size="md" label={`Loading ${props.project.name}…`} />
          <Text size="sm" color="secondary">
            Loading isolated Schema Project "{props.project.name}"...
          </Text>
        </VStack>
      </Center>
    );
  }

  const schema = ws.schema;
  const selectedTable =
    schema.tables.find((t) => t.id === selectedTableId) ?? null;
  const pendingProposalCount = ws.proposals.filter(
    (p) => p.status === "pending",
  ).length;

  const handleChangeView = (
    nextView: ErdViewMode,
    opts?: { inspector?: ErdInspectorTab; tableId?: string },
  ) => {
    setViewMode(nextView);
    if (opts?.inspector) {
      setInspectorTab(opts.inspector);
    }
    props.onChangeViewRoute(nextView, opts);
  };

  const handleRequestSelectDiagram = (diagramId: string) => {
    if (
      shouldConfirmDiagramSwitch({
        viewMode,
        isCodeDirty,
        currentDiagramId: ws.activeDiagram?.id ?? null,
        nextDiagramId: diagramId,
      })
    ) {
      setPendingDiagramSwitchId(diagramId);
      return;
    }
    void ws.loadDiagram(diagramId);
  };

  const handleChangeInspector = (nextInspector: ErdInspectorTab) => {
    setInspectorTab(nextInspector);
    props.onChangeInspectorRoute(nextInspector);
  };

  const handleJumpToTable = (tableId: string) => {
    setSelectedTableId(tableId);
    if (inspectorTab !== "detail") {
      handleChangeInspector("detail");
    }
    if (!rightPanel.isOpen) rightPanel.setOpen(true);
  };

  const handleAddTableToActiveDiagram = async (tableId: string) => {
    if (!ws.activeDiagram || props.isReadonly) return;
    if (ws.activeDiagram.nodes.some((n) => n.tableId === tableId)) {
      setSelectedTableId(tableId);
      return;
    }
    const idx = ws.activeDiagram.nodes.length;
    await ws.saveActiveDiagram({
      ...ws.activeDiagram,
      nodes: [
        ...ws.activeDiagram.nodes,
        { tableId, x: (idx % 4) * 320 + 40, y: Math.floor(idx / 4) * 260 + 40 },
      ],
    });
    setSelectedTableId(tableId);
  };

  const handleCreateDiagram = async (
    name: string,
    domainId?: string | null,
  ) => {
    if (props.isReadonly) return;
    await handleSubmitDiagramDialog({
      name,
      mode: domainId ? "domain" : "custom",
      domainIds: domainId ? [domainId] : [],
      autoLayout: Boolean(domainId),
    });
  };

  const handleSubmitDiagramDialog = async (payload: ErdDiagramDialogPayload) => {
    if (props.isReadonly) return;
    try {
      const editing = diagramDialog.editingDiagram;
      const targetTables =
        payload.mode === "all"
          ? schema.tables
          : payload.mode === "domain"
            ? schema.tables.filter(
                (t) => t.domainId !== null && payload.domainIds.includes(t.domainId),
              )
            : [];

      if (editing) {
        const target =
          ws.activeDiagram?.id === editing.id
            ? ws.activeDiagram
            : (await props.client.getErdDiagram(props.project.id, editing.id))
                .diagram;

        let nextNodes = target.nodes;
        let nextFrames = target.domainFrames;

        if (payload.mode !== "custom") {
          if (payload.autoLayout) {
            const laidOut = computeAutoLayout({
              tables: targetTables,
              relationships: schema.relationships,
              domains: schema.domains,
              density: target.density,
              groupByDomain: true,
            });
            nextNodes = laidOut.nodes;
            nextFrames = laidOut.domainFrames;
          } else {
            const existingByTable = new Map(target.nodes.map((n) => [n.tableId, n]));
            nextNodes = targetTables.map((t, idx) => {
              const existing = existingByTable.get(t.id);
              return (
                existing ?? {
                  tableId: t.id,
                  x: (idx % 4) * 320 + 60,
                  y: Math.floor(idx / 4) * 260 + 60,
                }
              );
            });
          }
        }

        await props.client.saveErdDiagram(props.project.id, editing.id, {
          name: payload.name,
          description: target.description,
          mode: payload.mode,
          domainIds: payload.mode === "domain" ? payload.domainIds : [],
          density: target.density,
          isGridVisible: target.isGridVisible,
          isSnapToGrid: target.isSnapToGrid,
          nodes: nextNodes,
          domainFrames: nextFrames,
          notes: target.notes,
          edgeWaypoints: target.edgeWaypoints,
          viewport: target.viewport,
        });
        await ws.reloadAll(editing.id);
        props.onProjectsChanged();
        return;
      }

      const res = await props.client.createErdDiagram(props.project.id, {
        name: payload.name,
        mode: payload.mode,
        ...(payload.mode === "domain" ? { domainIds: payload.domainIds } : {}),
      });
      if (payload.autoLayout && payload.mode !== "custom" && targetTables.length > 0) {
        const laidOut = computeAutoLayout({
          tables: targetTables,
          relationships: schema.relationships,
          domains: schema.domains,
          density: res.diagram.density,
          groupByDomain: true,
        });
        await props.client.saveErdDiagram(props.project.id, res.diagram.id, {
          name: res.diagram.name,
          description: res.diagram.description,
          mode: res.diagram.mode,
          domainIds: res.diagram.domainIds,
          density: res.diagram.density,
          isGridVisible: res.diagram.isGridVisible,
          isSnapToGrid: res.diagram.isSnapToGrid,
          nodes: laidOut.nodes,
          domainFrames: laidOut.domainFrames,
          notes: res.diagram.notes,
          edgeWaypoints: res.diagram.edgeWaypoints,
          viewport: res.diagram.viewport,
        });
      }
      await ws.reloadAll(res.diagram.id);
      props.onProjectsChanged();
    } catch (e) {
      ws.setError(formatError(e));
    }
  };

  const handleDuplicateDiagram = async (diagramId: string) => {
    if (props.isReadonly) return;
    const src = ws.diagrams.find((d) => d.id === diagramId);
    if (!src) return;
    try {
      const res = await props.client.duplicateErdDiagram(
        props.project.id,
        diagramId,
        `${src.name} Copy`,
      );
      await ws.reloadAll(res.diagram.id);
      props.onProjectsChanged();
    } catch (e) {
      ws.setError(formatError(e));
    }
  };

  const handleCombineAllDomains = async () => {
    try {
      if (viewMode !== "canvas") {
        handleChangeView("canvas");
      }
      const existingAll = ws.diagrams.find((d) => d.mode === "all");
      if (existingAll) {
        const doc =
          ws.activeDiagram?.id === existingAll.id
            ? ws.activeDiagram
            : (await props.client.getErdDiagram(props.project.id, existingAll.id))
                .diagram;
        const placedIds = new Set(doc.nodes.map((n) => n.tableId));
        const isMissingTables = schema.tables.some((t) => !placedIds.has(t.id));
        const isMissingFrames =
          schema.domains.length > 0 && doc.domainFrames.length === 0;
        if (!props.isReadonly && (isMissingTables || isMissingFrames)) {
          const laidOut = computeAutoLayout({
            tables: schema.tables,
            relationships: schema.relationships,
            domains: schema.domains,
            density: doc.density,
            groupByDomain: true,
          });
          await props.client.saveErdDiagram(props.project.id, doc.id, {
            name: doc.name,
            description: doc.description,
            mode: "all",
            domainIds: [],
            density: doc.density,
            isGridVisible: doc.isGridVisible,
            isSnapToGrid: doc.isSnapToGrid,
            nodes: laidOut.nodes,
            domainFrames: laidOut.domainFrames,
            notes: doc.notes,
            edgeWaypoints: doc.edgeWaypoints,
            viewport: doc.viewport,
          });
          await ws.reloadAll(doc.id);
          return;
        }
        await ws.loadDiagram(doc.id);
        return;
      }

      if (props.isReadonly) return;
      await handleSubmitDiagramDialog({
        name: "Overview",
        mode: "all",
        domainIds: [],
        autoLayout: true,
      });
    } catch (e) {
      ws.setError(formatError(e));
    }
  };

  const handleRenameDiagram = async (diagramId: string, name: string) => {
    if (props.isReadonly) return;
    try {
      const target =
        ws.activeDiagram?.id === diagramId
          ? ws.activeDiagram
          : (await props.client.getErdDiagram(props.project.id, diagramId))
              .diagram;
      await props.client.saveErdDiagram(props.project.id, diagramId, {
        name,
        description: target.description,
        mode: target.mode,
        domainIds: target.domainIds,
        density: target.density,
        isGridVisible: target.isGridVisible,
        isSnapToGrid: target.isSnapToGrid,
        nodes: target.nodes,
        domainFrames: target.domainFrames,
        notes: target.notes,
        edgeWaypoints: target.edgeWaypoints,
        viewport: target.viewport,
      });
      await ws.reloadAll(ws.activeDiagram?.id);
      props.onProjectsChanged();
    } catch (e) {
      ws.setError(formatError(e));
    }
  };

  const handleDeleteDiagram = async (diagramId: string) => {
    if (props.isReadonly) return;
    try {
      await props.client.deleteErdDiagram(props.project.id, diagramId);
      const nextDiagramId =
        ws.activeDiagram?.id === diagramId
          ? ws.diagrams.find((d) => d.id !== diagramId)?.id
          : ws.activeDiagram?.id;
      await ws.reloadAll(nextDiagramId);
      props.onProjectsChanged();
    } catch (e) {
      ws.setError(formatError(e));
    }
  };

  const handleApplyProposal = async (
    proposalId: string,
    selectedIndexes: number[],
    confirmDestructive: boolean,
  ) => {
    const res = await props.client.applyErdProposal(
      props.project.id,
      proposalId,
      {
        expectedRevision: schema.revision,
        selectedOperationIndexes: selectedIndexes,
        confirm: confirmDestructive,
      },
    );
    if (res.inverseOperations.length > 0) {
      ws.pushUndoStep({
        label: `AI Proposal: ${res.proposal.title}`,
        forwardOps: res.proposal.operations,
        inverseOps: res.inverseOperations,
      });
    }
    await ws.reloadAll(ws.activeDiagram?.id);
    props.onProjectsChanged();
  };

  const handleRejectProposal = async (proposalId: string) => {
    await props.client.rejectErdProposal(props.project.id, proposalId);
    await ws.refreshProposals();
  };

  const handleExportSvg = () => {
    if (!ws.activeDiagram) return;
    const svg = renderDiagramToSvg(schema, ws.activeDiagram);
    downloadSvgFile(svg, `${props.project.id}-${ws.activeDiagram.id}.svg`);
  };

  const handleExportPng = async () => {
    if (!ws.activeDiagram) return;
    const activeDiagram = ws.activeDiagram;
    await executeErdDialogPngExport({
      liveExporter: livePngExporterRef.current,
      fallbackExport: async () => {
        const svg = renderDiagramToSvg(schema, activeDiagram);
        await downloadPngFromSvg(svg, `${props.project.id}-${activeDiagram.id}.png`);
      },
    });
  };

  return (
    <>
      <Layout
        height="fill"
        header={
          <LayoutHeader padding={0} hasDivider label="ERD workspace header">
            <VStack gap={0}>
              <ErdTopBar
                client={props.client}
                project={{
                  ...props.project,
                  revision: schema.revision,
                  tableCount: schema.tables.length,
                }}
                diagrams={ws.diagrams}
                activeDiagramId={ws.activeDiagram?.id ?? null}
                viewMode={viewMode}
                diagnostics={ws.diagnostics}
                canUndo={ws.canUndo}
                canRedo={ws.canRedo}
                isSaving={ws.isSaving}
                isReadonly={props.isReadonly}
                isCatalogVisible={leftPanel.isOpen}
                onToggleCatalog={leftPanel.toggle}
                isInspectorVisible={rightPanel.isOpen}
                onToggleInspector={rightPanel.toggle}
                onChangeView={(nextView) => handleChangeView(nextView)}
                onSelectDiagram={handleRequestSelectDiagram}
                onJumpToTable={handleJumpToTable}
                onUndo={() => void ws.undo()}
                onRedo={() => void ws.redo()}
                onOpenImport={() => setIsImportOpen(true)}
                onOpenExport={() => setIsExportOpen(true)}
                onOpenDiagnostics={() => {
                  handleChangeInspector("diagnostics");
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onBackToAll={props.onBackToAll}
              />
              {(ws.conflictMessage || ws.error) && (
                <Section
                  variant="transparent"
                  paddingInline={3}
                  paddingBlock={2}
                >
                  <VStack gap={2}>
                    {ws.conflictMessage && (
                      <HStack gap={2} align="center" justify="between">
                        <Banner
                          status="warning"
                          title="Concurrent edit detected (409 version_conflict)"
                          description={ws.conflictMessage}
                        />
                        <Button
                          label="Reload Latest Revision"
                          size="sm"
                          variant="primary"
                          onClick={() => void ws.reloadAll(ws.activeDiagram?.id)}
                        />
                      </HStack>
                    )}
                    {ws.error && (
                      <Banner
                        status="error"
                        title="Workspace error"
                        description={ws.error}
                        onDismiss={() => ws.setError(null)}
                      />
                    )}
                  </VStack>
                </Section>
              )}
            </VStack>
          </LayoutHeader>
        }
        start={
          <>
            <LayoutPanel
              label="ERD Catalog & Sub-Diagrams"
              padding={0}
              resizable={leftResize}
            >
              <ErdCatalogRail
                schema={schema}
                diagrams={ws.diagrams}
                activeDiagramId={ws.activeDiagram?.id ?? null}
                selectedTableId={selectedTableId}
                diagnostics={ws.diagnostics}
                isReadonly={props.isReadonly}
                onSelectDiagram={handleRequestSelectDiagram}
                onCreateDiagram={(name, domId) =>
                  void handleCreateDiagram(name, domId)
                }
                onOpenCreateDiagram={() =>
                  setDiagramDialog({
                    isOpen: true,
                    editingDiagram: null,
                  })
                }
                onEditDiagram={(diagram) =>
                  setDiagramDialog({
                    isOpen: true,
                    editingDiagram: diagram,
                  })
                }
                onRenameDiagram={handleRenameDiagram}
                onDuplicateDiagram={handleDuplicateDiagram}
                onDeleteDiagram={handleDeleteDiagram}
                onCombineAllDomains={() => void handleCombineAllDomains()}
                onCreateDomain={(name) =>
                  void ws.applyOperations(
                    [{ op: "create_domain", name }],
                    `Create domain ${name}`,
                  )
                }
                onCreateTable={(name, domainId) =>
                  void ws.applyOperations(
                    [
                      {
                        op: "create_table",
                        name,
                        ...(domainId ? { domainId } : {}),
                        columns: [
                          {
                            name: "id",
                            dataType: "uuid",
                            isPrimaryKey: true,
                            isNullable: false,
                          },
                        ],
                      },
                    ],
                    `Create table ${name}`,
                    { onAfterApply: props.onProjectsChanged },
                  )
                }
                onSelectTable={handleJumpToTable}
                onAddTableToDiagram={
                  viewMode === "canvas"
                    ? (tid) => void handleAddTableToActiveDiagram(tid)
                    : undefined
                }
              />
            </LayoutPanel>
            <ResizeHandle
              direction="horizontal"
              hasDivider
              isAlwaysVisible={false}
              resizable={leftResize.props}
              label="Resize ERD catalog panel"
            />
          </>
        }
        content={
          <LayoutContent
            padding={0}
            isScrollable={viewMode === "catalog"}
            role={viewMode === "agent" ? "main" : undefined}
            label={viewMode === "agent" ? "ERD AI Conversation" : undefined}
          >
            {viewMode === "agent" ? (
              <ErdAgentPanel
                client={props.client}
                gateway={props.gateway}
                projectId={props.project.id}
                projectName={props.project.name}
                schema={schema}
                activeDiagram={ws.activeDiagram}
                selectedTableId={selectedTableId}
                proposals={ws.proposals}
                requestedConversationId={props.initialSessionId}
                layout="center"
                chatWidth={props.chatWidth}
                isReadonly={props.isReadonly}
                isAutoTitleEnabled={props.isAutoTitleEnabled}
                onToggleLayout={() => {
                  handleChangeView("canvas", { inspector: "agent" });
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onProposalsChanged={ws.refreshProposals}
                onConversationsChanged={props.onConversationsChanged}
                onSelectConversationRoute={(convId) =>
                  props.onSelectConversationRoute(convId, { view: "agent" })
                }
                onApplyProposal={handleApplyProposal}
                onRejectProposal={handleRejectProposal}
              />
            ) : viewMode === "code" ? (
              <ErdCodeView
                client={props.client}
                project={{
                  ...props.project,
                  revision: schema.revision,
                  tableCount: schema.tables.length,
                }}
                schema={schema}
                activeDiagram={ws.activeDiagram}
                diagnostics={ws.diagnostics}
                selectedTableId={selectedTableId}
                isReadonly={props.isReadonly}
                onSelectTable={(tid) => setSelectedTableId(tid)}
                onOpenDiagnostics={() => {
                  handleChangeInspector("diagnostics");
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onSchemaApplied={async () => {
                  await ws.reloadAll(ws.activeDiagram?.id);
                  props.onProjectsChanged();
                }}
                onDirtyChange={setIsCodeDirty}
              />
            ) : viewMode === "catalog" || !ws.activeDiagram ? (
              <ErdCatalogTable
                schema={schema}
                diagnostics={ws.diagnostics}
                selectedTableId={selectedTableId}
                onSelectTable={(tid) => {
                  handleJumpToTable(tid);
                  if (!rightPanel.isOpen) rightPanel.setOpen(true);
                }}
                onFocusOnCanvas={(tid) => {
                  setSelectedTableId(tid);
                  setFocusHops(1);
                  handleChangeView("canvas", { tableId: tid });
                }}
              />
            ) : (
              <ErdCanvas
                schema={schema}
                diagram={ws.activeDiagram}
                diagnostics={ws.diagnostics}
                selectedTableId={selectedTableId}
                focusHops={focusHops}
                isReadonly={props.isReadonly}
                colorMode={props.colorMode}
                onSelectTable={(tid) => {
                  setSelectedTableId(tid);
                  if (tid && inspectorTab !== "detail") {
                    handleChangeInspector("detail");
                  }
                }}
                onChangeFocusHops={setFocusHops}
                onSaveDiagram={ws.saveActiveDiagram}
                onCombineAllDomains={() => void handleCombineAllDomains()}
                onSaveCombinedDomainsAsDiagram={({ mode, domainIds }) =>
                  setDiagramDialog({
                    isOpen: true,
                    editingDiagram: null,
                    initialMode: mode,
                    initialDomainIds: domainIds,
                  })
                }
                onApplySchemaOps={(ops, label) =>
                  ws.applyOperations(ops, label, {
                    onAfterApply: props.onProjectsChanged,
                  })
                }
                onRegisterPngExporter={handleRegisterPngExporter}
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
              label="Resize ERD inspector panel"
            />
            <LayoutPanel
              label="ERD Inspector & AI Agent"
              padding={0}
              isScrollable={false}
              resizable={rightResize}
            >
              <VStack gap={0} style={{ height: "100%" }}>
                <Section
                  variant="transparent"
                  paddingInline={4}
                  paddingBlockStart={1}
                  paddingBlockEnd={0}
                >
                  <TabList
                    value={viewMode === "agent" && inspectorTab === "agent" ? "detail" : inspectorTab}
                    onChange={(v) => handleChangeInspector(v as ErdInspectorTab)}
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
                            <Badge
                              label={String(pendingProposalCount)}
                              variant="info"
                            />
                          ) : undefined
                        }
                      />
                    )}
                    <Tab value="diagnostics" label="Checks" />
                    <Tab value="snapshots" label="Snapshots" />
                  </TabList>
                </Section>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: inspectorTab === "agent" && viewMode !== "agent" ? "hidden" : "auto",
                  }}
                >
                  {(inspectorTab === "detail" || (viewMode === "agent" && inspectorTab === "agent")) && (
                    <ErdTableInspector
                      schema={schema}
                      table={selectedTable}
                      diagnostics={ws.diagnostics}
                      isReadonly={props.isReadonly}
                      onApplyOps={(ops, label) =>
                        ws.applyOperations(ops, label, {
                          onAfterApply: props.onProjectsChanged,
                        })
                      }
                      onSelectTable={handleJumpToTable}
                    />
                  )}
                  {inspectorTab === "agent" && viewMode !== "agent" && (
                    <ErdAgentPanel
                      client={props.client}
                      gateway={props.gateway}
                      projectId={props.project.id}
                      projectName={props.project.name}
                      schema={schema}
                      activeDiagram={ws.activeDiagram}
                      selectedTableId={selectedTableId}
                      proposals={ws.proposals}
                      requestedConversationId={props.initialSessionId}
                      layout="sidebar"
                      chatWidth={props.chatWidth}
                      isReadonly={props.isReadonly}
                      isAutoTitleEnabled={props.isAutoTitleEnabled}
                      onToggleLayout={() => handleChangeView("agent")}
                      onProposalsChanged={ws.refreshProposals}
                      onConversationsChanged={props.onConversationsChanged}
                      onSelectConversationRoute={(convId) =>
                        props.onSelectConversationRoute(convId, {
                          view: viewMode,
                          inspector: "agent",
                        })
                      }
                      onApplyProposal={handleApplyProposal}
                      onRejectProposal={handleRejectProposal}
                    />
                  )}
                  {inspectorTab === "diagnostics" && (
                    <ErdDiagnosticsPanel
                      diagnostics={ws.diagnostics}
                      onJumpToTable={handleJumpToTable}
                    />
                  )}
                  {inspectorTab === "snapshots" && (
                    <ErdSnapshotsPanel
                      client={props.client}
                      projectId={props.project.id}
                      revision={schema.revision}
                      snapshots={ws.snapshots}
                      isReadonly={props.isReadonly}
                      onRefreshSnapshots={ws.refreshSnapshots}
                      onRestored={async () => {
                        await ws.reloadAll(ws.activeDiagram?.id);
                        props.onProjectsChanged();
                      }}
                    />
                  )}
                </div>
              </VStack>
            </LayoutPanel>
          </>
        }
      />

      <BlastRadiusConfirmDialog
        isOpen={Boolean(ws.pendingConfirm)}
        title={`Confirm: ${ws.pendingConfirm?.label ?? "Schema Mutation"}`}
        description="This destructive edit affects existing relationships, indexes, or sub-diagrams. Confirm to apply (can be reversed with Undo)."
        blastRadius={ws.pendingConfirm?.blastRadius ?? null}
        isBusy={ws.isSaving}
        onCancel={() => ws.setPendingConfirm(null)}
        onConfirm={() => void ws.confirmPendingMutation()}
      />

      <ErdDiagramDialog
        isOpen={diagramDialog.isOpen}
        schema={schema}
        editingDiagram={diagramDialog.editingDiagram}
        initialMode={diagramDialog.initialMode}
        initialDomainIds={diagramDialog.initialDomainIds}
        onOpenChange={(open) =>
          setDiagramDialog((prev) => ({
            ...prev,
            isOpen: open,
            ...(open ? {} : { editingDiagram: null, initialMode: undefined, initialDomainIds: undefined }),
          }))
        }
        onSubmit={handleSubmitDiagramDialog}
      />

      <ErdImportDialog
        isOpen={isImportOpen}
        onOpenChange={setIsImportOpen}
        client={props.client}
        projectId={props.project.id}
        revision={schema.revision}
        currentProjectSummary={{
          tables: schema.tables.length,
          relationships: schema.relationships.length,
          diagrams: ws.diagrams.length,
          domains: schema.domains.length,
        }}
        onImported={() => {
          void ws.reloadAll();
          props.onProjectsChanged();
        }}
      />

      <ErdExportDialog
        isOpen={isExportOpen}
        onOpenChange={setIsExportOpen}
        client={props.client}
        projectId={props.project.id}
        activeDiagramId={ws.activeDiagram?.id ?? null}
        onExportSvg={ws.activeDiagram ? handleExportSvg : undefined}
        onExportPng={ws.activeDiagram ? handleExportPng : undefined}
      />

      <Dialog
        isOpen={pendingDiagramSwitchId !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDiagramSwitchId(null);
        }}
        width={460}
        padding={5}
      >
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title="Discard unsaved code edits?"
              onOpenChange={(open) => {
                if (!open) setPendingDiagramSwitchId(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <Text size="sm">
                {`You have unsaved changes in Code view. Switching to "${
                  ws.diagrams.find((d) => d.id === pendingDiagramSwitchId)?.name ??
                  "the selected view"
                }" will discard your current draft.`}
              </Text>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack justify="end" gap={2}>
                <Button
                  label="Keep Editing"
                  size="sm"
                  variant="secondary"
                  onClick={() => setPendingDiagramSwitchId(null)}
                />
                <Button
                  label="Discard & Switch"
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    const targetId = pendingDiagramSwitchId;
                    setPendingDiagramSwitchId(null);
                    setIsCodeDirty(false);
                    if (targetId) {
                      void ws.loadDiagram(targetId);
                    }
                  }}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}

export function ErdPage(props: ErdPageProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportArchiveOpen, setIsImportArchiveOpen] = useState(false);
  const [renamingProject, setRenamingProject] =
    useState<ErdProjectSummary | null>(null);
  const [deletingProject, setDeletingProject] =
    useState<ErdProjectSummary | null>(null);
  const [duplicatingProjectId, setDuplicatingProjectId] = useState<string | null>(null);
  const [exportingProjectId, setExportingProjectId] = useState<string | null>(null);
  const [landingActionError, setLandingActionError] = useState<string | null>(null);
  const activeProject =
    props.erdProjects.find((p) => p.id === props.selectedProjectId) ?? null;

  const handleDuplicate = async (project: ErdProjectSummary) => {
    setDuplicatingProjectId(project.id);
    setLandingActionError(null);
    try {
      const copy = await props.client.duplicateErdProject(project.id, {
        name: `${project.name} Copy`,
      });
      props.onProjectsChanged(copy.project.id);
    } catch (e) {
      setLandingActionError(formatError(e));
    } finally {
      setDuplicatingProjectId(null);
    }
  };

  const handleExportLandingProject = async (project: ErdProjectSummary) => {
    setExportingProjectId(project.id);
    setLandingActionError(null);
    try {
      const res = await props.client.exportErdProjectArchive(project.id);
      const blob = new Blob([JSON.stringify(res.archive, null, 2)], { type: res.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setLandingActionError(formatError(e));
    } finally {
      setExportingProjectId(null);
    }
  };

  if (activeProject) {
    return (
      <ErdProjectWorkspace
        key={activeProject.id}
        client={props.client}
        gateway={props.gateway}
        project={activeProject}
        initialView={props.initialView}
        initialDiagramId={props.initialDiagramId}
        initialTableId={props.initialTableId}
        initialInspector={props.initialInspector}
        initialSessionId={props.initialSessionId}
        chatWidth={props.chatWidth}
        isReadonly={props.isReadonly}
        isAutoTitleEnabled={props.isAutoTitleEnabled}
        colorMode={props.colorMode}
        onBackToAll={() => props.onSelectProject(null)}
        onChangeViewRoute={(nextView, opts) =>
          props.onSelectProject(
            activeProject.id,
            resolveErdViewRouteOpts(
              {
                diagramId: props.initialDiagramId,
                tableId: props.initialTableId,
                inspector: props.initialInspector,
                sessionId: props.initialSessionId,
              },
              nextView,
              opts,
            ),
          )
        }
        onChangeInspectorRoute={(nextInspector) =>
          props.onSelectProject(
            activeProject.id,
            resolveErdInspectorRouteOpts(
              {
                view: props.initialView,
                diagramId: props.initialDiagramId,
                tableId: props.initialTableId,
                sessionId: props.initialSessionId,
              },
              nextInspector,
            ),
          )
        }
        onSelectConversationRoute={(convId, opts) =>
          props.onSelectProject(activeProject.id, {
            view: opts?.view ?? props.initialView,
            diagramId: props.initialDiagramId,
            tableId: props.initialTableId,
            inspector: opts?.inspector,
            sessionId: convId,
          })
        }
        onProjectsChanged={() => props.onProjectsChanged()}
        onConversationsChanged={props.onConversationsChanged}
      />
    );
  }

  return (
    <>
      <ErdProjectsLanding
        projects={props.erdProjects}
        isReadonly={props.isReadonly}
        duplicatingProjectId={duplicatingProjectId}
        exportingProjectId={exportingProjectId}
        actionError={landingActionError}
        onDismissError={() => setLandingActionError(null)}
        onSelectProject={(projectId) => props.onSelectProject(projectId)}
        onCreateProject={() => setIsCreateOpen(true)}
        onImportProject={() => setIsImportArchiveOpen(true)}
        onExportProject={(project) => void handleExportLandingProject(project)}
        onRenameProject={(project) => setRenamingProject(project)}
        onDuplicateProject={(project) => void handleDuplicate(project)}
        onDeleteProject={(project) => setDeletingProject(project)}
      />
      <ErdImportProjectArchiveDialog
        isOpen={isImportArchiveOpen}
        onOpenChange={setIsImportArchiveOpen}
        client={props.client}
        onImported={(id) => props.onProjectsChanged(id)}
      />
      <CreateErdProjectDialog
        isOpen={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        client={props.client}
        onCreated={(id) => props.onProjectsChanged(id)}
      />
      <RenameErdProjectDialog
        project={renamingProject}
        client={props.client}
        onClose={() => setRenamingProject(null)}
        onUpdated={() => props.onProjectsChanged()}
      />
      <DeleteErdProjectDialog
        project={deletingProject}
        client={props.client}
        onClose={() => setDeletingProject(null)}
        onDeleted={(deletedId) => {
          props.onProjectsChanged(
            props.selectedProjectId === deletedId ? null : undefined,
          );
        }}
      />
    </>
  );
}

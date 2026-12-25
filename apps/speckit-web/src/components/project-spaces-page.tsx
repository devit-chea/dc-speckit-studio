import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { useOutlineFromMarkdown } from "@astryxdesign/core/Outline";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import type { BrowserSpecKitRestClient, ProjectInfo } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../acp/gateway-client";
import { docKey, isMarkdownDoc, type WorkspaceDoc } from "../routes";
import { useStudioPanelRegistry } from "../panel-shortcuts/panel-registry-context";
import { useStudioPanel } from "../panel-shortcuts/use-studio-panel";
import { buildFileMentions } from "./agent/file-mentions";
import { useAgentChat } from "./agent/use-agent-chat";
import { DocumentCanvas } from "./spaces/document-canvas";
import { DocumentNavigator } from "./spaces/document-navigator";
import { FeatureShareDialog } from "./spaces/feature-share-dialog";
import { SpacesAssistant, type AssistantView } from "./spaces/spaces-assistant";
import { SpacesTopBar } from "./spaces/spaces-top-bar";
import { artifactSlotOf, isDirty, type ArtifactSlot } from "./spaces/spaces-docs";
import { NewFileDialog } from "./spaces/new-file-dialog";
import { useSpacesWorkspace } from "./spaces/use-spaces-workspace";
import { useOpenDocuments } from "./spaces/use-open-documents";
import type { EditorViewMode } from "./markdown-studio";
import type { SddStatusData } from "../utils/sdd-status";
import { CreateFeatureDialog } from "./studio/create-feature-dialog";

/** Structural panel widths (px) for the three-pane frame. */
const NAVIGATOR_PANEL = { defaultSize: 280, minSize: 220, maxSize: 420 } as const;
// Retained as "focus-assistant-panel" so existing users keep their saved assistant panel width across the rename.
const ASSISTANT_PANEL = { defaultSize: 380, minSize: 300, maxSize: 560, autoSaveId: "focus-assistant-panel" } as const;

interface ProjectSpacesPageProps {
  client: BrowserSpecKitRestClient;
  gateway: AcpGatewayClient | null;
  isAutoTitleEnabled?: boolean;
  project: ProjectInfo | null;
  projectId: string;
  initialDoc?: WorkspaceDoc;
  sddStatus: SddStatusData | null;
  readonly: boolean;
  canShare?: boolean;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
  onBackToDetail: () => void;
  onSyncUrl: (doc: WorkspaceDoc) => void;
  onOpenPalette: () => void;
  onRefreshStatus: () => void;
}

function defaultFeatureId(status: SddStatusData | null): string {
  return status?.activeFeature || status?.features[0]?.id || "";
}

export function ProjectSpacesPage(props: ProjectSpacesPageProps) {
  const { client, gateway, projectId, sddStatus, readonly: isReadonly, onSyncUrl, onRefreshStatus } = props;
  const features = sddStatus?.features ?? [];

  const [featureId, setFeatureId] = useState(() => defaultFeatureId(sddStatus));
  const [viewMode, setViewMode] = useState<EditorViewMode>("render");
  const navigatorPanel = useStudioPanel({
    slot: "left-sub-panel",
    label: "Documents",
    storageKey: "spaces-documents",
    defaultOpen: true,
  });
  const assistantPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "Assistant",
    storageKey: "spaces-assistant",
    defaultOpen: true,
  });
  const isNavigatorOpen = navigatorPanel.isOpen;
  const isAssistantOpen = assistantPanel.isOpen;
  const panelRegistry = useStudioPanelRegistry();
  const [assistantView, setAssistantView] = useState<AssistantView>("outline");
  const [error, setError] = useState<string | null>(null);
  const [isCreateFeatureOpen, setIsCreateFeatureOpen] = useState(false);
  const [isNewFileOpen, setIsNewFileOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);

  const isZen = !isNavigatorOpen && !isAssistantOpen;
  const feature = features.find((f) => f.id === featureId) ?? null;

  useEffect(() => {
    if (!featureId) setFeatureId(defaultFeatureId(sddStatus));
  }, [featureId, sddStatus]);

  const handleActiveChange = useCallback(
    (doc: WorkspaceDoc) => {
      onSyncUrl(doc);
      if (doc.kind === "feature") setFeatureId(doc.feature);
    },
    [onSyncUrl],
  );

  const workspace = useSpacesWorkspace(client, projectId, featureId, sddStatus);
  const docs = useOpenDocuments({
    client,
    projectId,
    isReadonly,
    onActiveChange: handleActiveChange,
    onSaved: () => {
      onRefreshStatus();
      void workspace.reloadEntries();
    },
    onError: setError,
  });

  // The turn-finished callback outlives renders, so it reads the open document through a ref.
  const activeRef = useRef(docs.active);
  activeRef.current = docs.active;
  const agentChat = useAgentChat({
    gateway,
    projectId,
    isReadonly,
    isAutoTitleEnabled: props.isAutoTitleEnabled,
    onTurnFinished: () => {
      onRefreshStatus();
      void workspace.reloadEntries();
      const current = activeRef.current;
      if (current && !isDirty(current)) void docs.open(current.doc, { isForcedReload: true });
    },
  });

  const outlineItems = useOutlineFromMarkdown(
    docs.active && isMarkdownDoc(docs.active.doc) ? docs.active.content : "",
  );
  const fileMentions = useMemo(
    () =>
      buildFileMentions({
        status: sddStatus,
        activeFeatureId: featureId,
        activeDoc: docs.active?.doc ?? null,
        bugs: workspace.bugs,
        ideas: workspace.ideas,
      }),
    [sddStatus, featureId, docs.active?.doc, workspace.bugs, workspace.ideas],
  );

  const dirtyKeys = useMemo(
    () => new Set(docs.documents.filter((d) => isDirty(d)).map((d) => d.key)),
    [docs.documents],
  );
  const tasksSummary = useMemo(
    () =>
      workspace.tasks.length > 0
        ? {
            done: workspace.tasks.filter((t) => t.done).length,
            total: workspace.tasks.length,
          }
        : null,
    [workspace.tasks],
  );

  const navigatorResize = useResizable({
    ...NAVIGATOR_PANEL,
    collapsible: true,
    isCollapsed: !isNavigatorOpen,
    onCollapseChange: (isCollapsed) => navigatorPanel.setOpen(!isCollapsed),
  });
  const assistantResize = useResizable({
    ...ASSISTANT_PANEL,
    collapsible: true,
    isCollapsed: !isAssistantOpen,
    onCollapseChange: (isCollapsed) => assistantPanel.setOpen(!isCollapsed),
  });

  useEffect(() => {
    docs.reset();
    const active = sddStatus?.features.find((f) => f.id === sddStatus.activeFeature);
    const target: WorkspaceDoc =
      props.initialDoc ??
      (active?.files.includes("spec.md")
        ? { kind: "feature", feature: active.id, file: "spec.md" }
        : { kind: "constitution" });
    void docs.open(target);
    // Only re-seed the open documents when the project changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const initialKey = props.initialDoc ? docKey(props.initialDoc) : "";
  useEffect(() => {
    if (props.initialDoc && initialKey !== docs.activeKey) void docs.open(props.initialDoc);
    // Follow URL-driven navigation (e.g. from the command palette) only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  const toggleZen = useCallback(() => {
    if (!panelRegistry.executeAction("toggle-zen-mode")) {
      const next = !isZen;
      navigatorPanel.setOpen(!next);
      assistantPanel.setOpen(!next);
    }
  }, [panelRegistry, isZen, navigatorPanel, assistantPanel]);

  const openSlot = (slot: ArtifactSlot) => {
    if (slot === "constitution") {
      void docs.open({ kind: "constitution" });
      return;
    }
    if (!feature) return;
    if (!feature.files.includes(slot)) setViewMode("edit");
    void docs.open({ kind: "feature", feature: feature.id, file: slot });
  };

  const selectFeature = (nextId: string) => {
    setFeatureId(nextId);
    const next = features.find((f) => f.id === nextId);
    const file = next?.files.includes("spec.md") ? "spec.md" : next?.files[0];
    if (file) void docs.open({ kind: "feature", feature: nextId, file });
  };

  const refreshAll = () => {
    onRefreshStatus();
    void workspace.reloadEntries();
  };

  const navigator = (
    <>
      <LayoutPanel label="Documents" resizable={navigatorResize} padding={0} isScrollable={false}>
        <DocumentNavigator
          activeKey={docs.activeKey}
          dirtyKeys={dirtyKeys}
          feature={feature}
          bugs={workspace.bugs}
          ideas={workspace.ideas}
          isReadonly={isReadonly}
          onOpen={(doc) => void docs.open(doc)}
          onCreateFeature={() => setIsCreateFeatureOpen(true)}
          onCreateFile={() => setIsNewFileOpen(true)}
          onRefresh={refreshAll}
        />
      </LayoutPanel>
      <ResizeHandle
        direction="horizontal"
        hasDivider
        isAlwaysVisible={false}
        resizable={navigatorResize.props}
        label="Resize documents panel"
      />
    </>
  );

  const assistant = (
    <>
      <ResizeHandle
        direction="horizontal"
        hasDivider
        isReversed
        isAlwaysVisible={false}
        resizable={assistantResize.props}
        label="Resize assistant panel"
      />
      <LayoutPanel label="Assistant" resizable={assistantResize} padding={0} isScrollable={false}>
        <SpacesAssistant
          view={assistantView}
          onViewChange={setAssistantView}
          activeDocument={docs.active}
          outlineItems={outlineItems}
          isMarkdown={Boolean(docs.active && isMarkdownDoc(docs.active.doc))}
          featureId={featureId}
          sddStatus={sddStatus}
          tasks={workspace.tasks}
          onOpenTasks={() => featureId && void docs.open({ kind: "feature", feature: featureId, file: "tasks.md" })}
          hasGateway={Boolean(gateway)}
          agentChat={agentChat}
          fileMentions={fileMentions}
          isReadonly={isReadonly}
        />
      </LayoutPanel>
    </>
  );

  return (
    <>
      <Layout
        height="fill"
        header={
          <SpacesTopBar
            projectName={props.project?.id ?? projectId}
            features={features}
            featureId={featureId}
            onFeatureChange={selectFeature}
            activeSlot={artifactSlotOf(docs.active?.doc)}
            onSlotSelect={openSlot}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            isDirty={isDirty(docs.active)}
            isSaving={docs.isSaving}
            canSave={!isReadonly && isDirty(docs.active)}
            onSave={() => void docs.saveActive()}
            canReload={Boolean(docs.active)}
            onReload={() => docs.active && void docs.open(docs.active.doc, { isForcedReload: true })}
            isZen={isZen}
            onToggleZen={toggleZen}
            isNavigatorOpen={isNavigatorOpen}
            onToggleNavigator={navigatorPanel.toggle}
            isAssistantOpen={isAssistantOpen}
            onToggleAssistant={assistantPanel.toggle}
            colorMode={props.colorMode}
            onToggleColorMode={props.onToggleColorMode}
            onOpenPalette={props.onOpenPalette}
            onBack={props.onBackToDetail}
            onCreateFeature={() => setIsCreateFeatureOpen(true)}
            onOpenShare={props.canShare ? () => setIsShareOpen(true) : undefined}
            isReadonly={isReadonly}
          />
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <VisuallyHidden as="h1">{`Spaces: ${props.project?.id ?? projectId}`}</VisuallyHidden>
            <Layout
              height="fill"
              start={navigator}
              content={
                <LayoutContent padding={0} isScrollable={false} role="main" label="Document canvas">
                  <DocumentCanvas
                    document={docs.active}
                    projectName={props.project?.id ?? projectId}
                    openDocuments={docs.documents}
                    onSelectDocument={docs.select}
                    onCloseDocument={docs.close}
                    viewMode={viewMode}
                    onViewModeChange={setViewMode}
                    isReadonly={isReadonly}
                    isSaving={docs.isSaving}
                    error={error}
                    onDismissError={() => setError(null)}
                    onChange={docs.updateActive}
                    onSave={() => void docs.saveActive()}
                    onOpenPalette={props.onOpenPalette}
                    tasksSummary={tasksSummary}
                    onOpenTasksTab={() => {
                      setAssistantView("tasks");
                      if (!isAssistantOpen) assistantPanel.setOpen(true);
                    }}
                  />
                </LayoutContent>
              }
              end={assistant}
            />
          </LayoutContent>
        }
      />

      <CreateFeatureDialog
        isOpen={isCreateFeatureOpen}
        onOpenChange={setIsCreateFeatureOpen}
        client={client}
        projectId={projectId}
        isReadonly={isReadonly}
        onCreated={(_result, isDryRun) => {
          if (!isDryRun) onRefreshStatus();
        }}
        onError={setError}
      />
      <NewFileDialog
        isOpen={isNewFileOpen}
        onOpenChange={setIsNewFileOpen}
        features={features}
        defaultFeatureId={featureId}
        onCreate={(id, file) => {
          setViewMode("edit");
          void docs.open({ kind: "feature", feature: id, file });
        }}
      />
      {props.canShare && featureId && (
        <FeatureShareDialog
          isOpen={isShareOpen}
          onOpenChange={setIsShareOpen}
          client={client}
          projectId={projectId}
          featureId={featureId}
          isReadonly={isReadonly}
        />
      )}
    </>
  );
}

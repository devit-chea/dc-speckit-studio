import { Banner } from "@astryxdesign/core/Banner";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserIdeClient, BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import type { ProjectCodeRouteOpts } from "../../routes";
import type { SddStatusData } from "../../utils/sdd-status";
import { buildFileMentions } from "../agent/file-mentions";
import { useAgentChat } from "../agent/use-agent-chat";
import { IdeAgentPanel } from "./ide-agent-panel";
import type { IdeExplorerHandle } from "./ide-explorer-panel";
import { formatAgentHandoffDraft, mergeAgentHandoffDraft } from "./ide-helpers";
import { IdeQuickOpenDialog } from "./ide-quick-open-dialog";
import { IdeSidebar } from "./ide-sidebar";
import { IdeOfflineState, NonGitNoticeBanner } from "./ide-special-states";
import { IdeTopBar } from "./ide-top-bar";
import { IdeViewerPane } from "./ide-viewer-pane";
import { IdeWorkerProvider } from "./ide-worker-provider";
import { useIdeWorkspace } from "./use-ide-workspace";

const SIDEBAR_PANEL = { defaultSize: 320, minSize: 240, maxSize: 520, autoSaveId: "ide-sidebar-panel" } as const;
const AGENT_PANEL = { defaultSize: 380, minSize: 300, maxSize: 560, autoSaveId: "ide-agent-panel" } as const;

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el?.isContentEditable);
}

export interface IdePageProps {
  client: BrowserIdeClient;
  restClient?: BrowserSpecKitRestClient | null;
  gateway?: AcpGatewayClient | null;
  sddStatus?: SddStatusData | null;
  isReadonly?: boolean;
  isAutoTitleEnabled?: boolean;
  projectId: string;
  routeState: ProjectCodeRouteOpts;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
  onSyncUrl: (opts: ProjectCodeRouteOpts) => void;
  onBackToProject: () => void;
  onOpenConnectionSettings?: () => void;
  onRefreshStatus?: () => void;
}

export function IdePage({
  client,
  restClient = null,
  gateway = null,
  sddStatus = null,
  isReadonly = false,
  isAutoTitleEnabled = true,
  projectId,
  routeState,
  colorMode,
  onToggleColorMode,
  onSyncUrl,
  onBackToProject,
  onOpenConnectionSettings,
  onRefreshStatus,
}: IdePageProps) {
  const sidebarPanel = useStudioPanel({
    slot: "left-sub-panel",
    label: "IDE Explorer",
    storageKey: "ide-sidebar",
    defaultOpen: true,
  });

  const agentPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "IDE Agent",
    storageKey: "ide-agent",
    defaultOpen: false,
  });

  const sidebarResize = useResizable({
    ...SIDEBAR_PANEL,
    collapsible: true,
    isCollapsed: !sidebarPanel.isOpen,
    onCollapseChange: (isCollapsed) => sidebarPanel.setOpen(!isCollapsed),
  });

  const agentResize = useResizable({
    ...AGENT_PANEL,
    collapsible: true,
    isCollapsed: !agentPanel.isOpen,
    onCollapseChange: (isCollapsed) => agentPanel.setOpen(!isCollapsed),
  });

  const workspace = useIdeWorkspace({ client, projectId, routeState, onSyncUrl });
  const explorerRef = useRef<IdeExplorerHandle | null>(null);

  const agentChat = useAgentChat({
    client: restClient ?? undefined,
    gateway,
    projectId,
    isReadonly,
    isAutoTitleEnabled,
    onTurnFinished: () => {
      workspace.refresh();
      onRefreshStatus?.();
    },
  });

  const fileMentions = useMemo(() => buildFileMentions({ status: sddStatus }), [sddStatus]);

  const [isQuickOpen, setIsQuickOpen] = useState(false);
  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0);
  const [findOpenTrigger, setFindOpenTrigger] = useState(0);
  const [agentFocusTrigger, setAgentFocusTrigger] = useState(0);

  const handleAskAgent = useCallback(
    (payload: {
      path: string;
      startLine: number;
      endLine: number;
      side: "old" | "new" | "source";
      excerpt: string;
      isSecret: boolean;
    }) => {
      if (payload.isSecret) return;
      const formatted = formatAgentHandoffDraft({
        projectId,
        path: payload.path,
        startLine: payload.startLine,
        endLine: payload.endLine,
        side: payload.side,
        scopeLabel: workspace.scopeLabel,
        excerpt: payload.excerpt,
        note: "",
        isSecret: payload.isSecret,
      });
      agentChat.setDraft((prev) => mergeAgentHandoffDraft(prev, formatted));
      agentPanel.setOpen(true);
      setAgentFocusTrigger((n) => n + 1);
    },
    [projectId, workspace.scopeLabel, agentChat, agentPanel],
  );

  const handleRevealBreadcrumbFolder = useCallback(
    (folderPath: string) => {
      sidebarPanel.setOpen(true);
      workspace.setSidebarMode("explorer");
      setTimeout(() => explorerRef.current?.revealFolder(folderPath), 30);
    },
    [sidebarPanel, workspace],
  );

  // IDE keyboard shortcuts (contracts/web-route-and-ui.md)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && !event.shiftKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        setIsQuickOpen(true);
        return;
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        sidebarPanel.setOpen(true);
        workspace.setSidebarMode("search");
        setSearchFocusTrigger((n) => n + 1);
        return;
      }
      if (mod && !event.shiftKey && event.key.toLowerCase() === "f" && workspace.activeFile && workspace.activeMode === "source") {
        event.preventDefault();
        setFindOpenTrigger((n) => n + 1);
        return;
      }
      if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        workspace.stepChangedFile(event.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (!mod && !event.altKey && !isTypingTarget(event.target) && event.key.toLowerCase() === "r") {
        event.preventDefault();
        workspace.refresh();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarPanel, workspace]);

  const activeChangeEntry = workspace.activeFile ? workspace.changeEntryByPath.get(workspace.activeFile) ?? null : null;
  const viewedCount = workspace.changedFilePaths.filter((p) => workspace.viewedSet.has(p)).length;
  const activeSummary = workspace.changesTree?.summary ??
    workspace.snapshot?.workingSummary ?? { changedFileCount: 0, additions: 0, deletions: 0 };

  if (workspace.isServiceOffline && !workspace.explorerTree) {
    return (
      <IdeOfflineState
        message={workspace.workspaceError ?? "Read-Only Online IDE server is unreachable."}
        onRetry={workspace.refresh}
        onOpenSettings={onOpenConnectionSettings}
      />
    );
  }

  return (
    <IdeWorkerProvider>
      <VStack height="100vh" style={{ minHeight: 0, overflow: "hidden" }}>
        <IdeTopBar
          projectId={projectId}
          snapshot={workspace.snapshot}
          scope={workspace.scope}
          stage={workspace.stage}
          baseRef={workspace.baseRef}
          commitSha={workspace.commitSha}
          summary={activeSummary}
          viewedCount={viewedCount}
          diffLayout={workspace.diffLayout}
          isSidebarOpen={sidebarPanel.isOpen}
          isAgentPanelOpen={agentPanel.isOpen}
          isAgentBusy={agentChat.live.transcript.isBusy}
          colorMode={colorMode}
          onBack={onBackToProject}
          onToggleSidebar={() => sidebarPanel.setOpen(!sidebarPanel.isOpen)}
          onToggleAgentPanel={() => agentPanel.toggle()}
          onOpenQuickOpen={() => setIsQuickOpen(true)}
          onChangeScope={workspace.updateComparisonScope}
          onChangeDiffLayout={workspace.setDiffLayout}
          onRefresh={workspace.refresh}
          onToggleColorMode={onToggleColorMode}
        />

        {workspace.workspaceError && !workspace.isServiceOffline && (
          <Banner status="error" title={workspace.workspaceError} />
        )}
        {workspace.snapshot && !workspace.snapshot.isGitRepo && <NonGitNoticeBanner />}

        <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <Layout
            height="fill"
            start={
              sidebarPanel.isOpen ? (
                <>
                  <LayoutPanel label="IDE Explorer" resizable={sidebarResize} padding={0} isScrollable={false}>
                    <IdeSidebar
                      client={client}
                      projectId={projectId}
                      mode={workspace.sidebarMode}
                      explorerTree={workspace.explorerTree}
                      changesTree={workspace.changesTree}
                      isGitRepo={workspace.snapshot?.isGitRepo ?? true}
                      isLoading={workspace.isLoadingMeta}
                      activeFile={workspace.activeFile}
                      flattenFolders={workspace.flattenFolders}
                      includeIgnored={workspace.includeIgnored}
                      viewedSet={workspace.viewedSet}
                      colorMode={colorMode}
                      searchFocusTrigger={searchFocusTrigger}
                      explorerRef={explorerRef}
                      onChangeMode={workspace.setSidebarMode}
                      onToggleFlatten={workspace.setFlattenFolders}
                      onToggleIgnored={workspace.setIncludeIgnored}
                      onOpenExplorerFile={(filePath) => workspace.openFile(filePath, "source")}
                      onOpenChangesFile={(filePath) => workspace.openFile(filePath, "diff")}
                      onOpenSearchMatch={(filePath, line) => workspace.openFile(filePath, "source", line)}
                    />
                  </LayoutPanel>
                  <ResizeHandle
                    direction="horizontal"
                    hasDivider
                    isAlwaysVisible={false}
                    resizable={sidebarResize.props}
                    label="Resize IDE sidebar"
                  />
                </>
              ) : undefined
            }
            content={
              <LayoutContent padding={0} isScrollable={false}>
                <IdeViewerPane
                  client={client}
                  projectId={projectId}
                  tabs={workspace.tabs}
                  activeFile={workspace.activeFile}
                  activeMode={workspace.activeMode}
                  diffLayout={workspace.diffLayout}
                  colorMode={colorMode}
                  isGitRepo={workspace.snapshot?.isGitRepo ?? true}
                  activeChangeEntry={activeChangeEntry}
                  changedFileCount={workspace.changedFilePaths.length}
                  isViewed={Boolean(workspace.activeFile && workspace.viewedSet.has(workspace.activeFile))}
                  fileDoc={workspace.activeFileDoc}
                  diffDoc={workspace.activeDiffDoc}
                  isLoading={workspace.isLoadingContent}
                  contentError={workspace.contentError}
                  selectedLines={workspace.selectedLines}
                  findOpenTrigger={findOpenTrigger}
                  onSelectTab={workspace.selectTab}
                  onCloseTab={workspace.closeTab}
                  onToggleMode={workspace.toggleActiveMode}
                  onToggleViewed={workspace.toggleViewed}
                  onStepChangedFile={workspace.stepChangedFile}
                  onRevealBreadcrumbFolder={handleRevealBreadcrumbFolder}
                  onSelectLines={workspace.setSelectedLines}
                  onRevealSecret={workspace.revealSecretFile}
                  onForceLoad={workspace.forceLoadLargeFile}
                  onOpenQuickOpen={() => setIsQuickOpen(true)}
                  onTriggerFind={() => setFindOpenTrigger((n) => n + 1)}
                  onAskAgent={handleAskAgent}
                />
              </LayoutContent>
            }
            end={
              agentPanel.isOpen ? (
                <>
                  <ResizeHandle
                    direction="horizontal"
                    hasDivider
                    isReversed
                    isAlwaysVisible={false}
                    resizable={agentResize.props}
                    label="Resize IDE Agent panel"
                  />
                  <LayoutPanel label="IDE Agent" resizable={agentResize} padding={0} isScrollable={false}>
                    <IdeAgentPanel
                      projectId={projectId}
                      activeFile={workspace.activeFile}
                      hasGateway={Boolean(gateway)}
                      chat={agentChat}
                      fileMentions={fileMentions}
                      isReadonly={isReadonly}
                      focusTrigger={agentFocusTrigger}
                      onCollapse={() => agentPanel.setOpen(false)}
                    />
                  </LayoutPanel>
                </>
              ) : undefined
            }
          />
        </div>

        <IdeQuickOpenDialog
          isOpen={isQuickOpen}
          paths={workspace.explorerTree?.paths ?? []}
          onClose={() => setIsQuickOpen(false)}
          onSelectFile={(filePath) => workspace.openFile(filePath, "source")}
        />
      </VStack>
    </IdeWorkerProvider>
  );
}

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { ChatLayout } from "@astryxdesign/core/Chat";
import { Code } from "@astryxdesign/core/Code";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import { ArrowUpLeft, GitBranch, GitFork, PanelRightOpen, Plug } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BrowserSpecKitRestClient, GroupInfo, ProjectInfo } from "@speckit-studio/client/browser";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { extractNativeSubagents } from "../../acp/native-subagents";
import { isActiveDelegatedTask, useDelegatedTasks } from "../../acp/use-delegated-tasks";
import type { ChatWidth } from "../../api";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import type { SddStatusData } from "../../utils/sdd-status";
import { computeNextRecommendation, STAGES } from "../../utils/stages";
import { AgentComposer } from "./agent-composer";
import { AgentLanding } from "./agent-landing";
import { AgentPlan } from "./agent-plan";
import { ChatScrollButton } from "./chat-scroll-button";
import { ComposerProjectDrawer } from "./composer-project-drawer";
import { ConversationView } from "./conversation-view";
import { ExportBranchDialog } from "./export-branch-dialog";
import { buildFileMentions, type FileMention } from "./file-mentions";
import {
  isStagedWorkspaceAvailable,
  resolveLandingDrawerStatusText,
  resolveLandingPhase,
  type StagedWorkspaceTarget,
} from "./landing-transition";
import { SandboxBadge } from "./sandbox-badge";
import { EndedSessionBanner } from "./session-list";
import { SpecCanvas, type CanvasTab } from "./spec-canvas";
import type { GroupCanvasContext } from "../groups/group-members-canvas-tab";
import { useAgentChat } from "./use-agent-chat";

/** From the Astryx ai-chat template: the chat fills its column so the composer docks at the bottom. */
const CHAT_FILL = { flex: 1, minHeight: 0 } as const;
const CANVAS_PANEL = { defaultSize: 380, minSize: 300, maxSize: 760, autoSaveId: "agent-spec-canvas" } as const;
const GENERIC_LANDING_SUGGESTIONS = [
  "/speckit.specify Define user stories, acceptance criteria, and edge cases",
  "/speckit.plan Design the architecture and implementation plan",
  "Summarize this project's specs and what is left to do",
];
const EMPTY_PROJECTS: readonly ProjectInfo[] = [];
const EMPTY_GROUPS: readonly GroupInfo[] = [];
const EMPTY_MENTIONS: FileMention[] = [];

interface AgentChatPageProps {
  client: BrowserSpecKitRestClient;
  gateway: AcpGatewayClient | null;
  chatWidth: ChatWidth;
  isAutoTitleEnabled?: boolean;
  projectId: string;
  /** True on the initial Agent landing (`#/`) before a first message spins up a session. */
  isLandingMode?: boolean;
  /** Staged workspace target on `#/`, or null until the user picks a project or group. */
  stagedWorkspace?: StagedWorkspaceTarget | null;
  /** Projects offered inside the composer project-selection drawer when on `#/`. */
  availableProjects?: readonly ProjectInfo[];
  /** Project groups offered inside the composer project-selection drawer when on `#/`. */
  availableGroups?: readonly GroupInfo[];
  /** Optional draft carried over into the composer. */
  initialDraft?: string;
  /** Stages a project or group locally on `#/` without jumping or starting a session. */
  onStageWorkspace?: (target: StagedWorkspaceTarget) => void;
  /** Called once full agent spin-up (session creation + first prompt) succeeds on `#/`. */
  onLandingSessionReady?: (target: StagedWorkspaceTarget, sessionId: string) => void;
  /** True when the workspace is a Project Group (disables Docker Sandbox toggle). */
  isGroup?: boolean;
  /** Optional group context shown as a Members tab in the right-hand workspace panel. */
  groupWorkspace?: GroupCanvasContext;
  /** Optional initial tab to open in the right-hand workspace panel. */
  initialCanvasTab?: CanvasTab;
  /** Session explicitly requested by the route, or null for the uninitialized Agent landing page. */
  sessionId: string | null;
  status: SddStatusData | null;
  isStatusLoading: boolean;
  isReadonly: boolean;
  onRefreshStatus: () => void;
}

export function AgentChatPage({
  client,
  gateway,
  chatWidth,
  isAutoTitleEnabled = true,
  projectId,
  isLandingMode = false,
  stagedWorkspace = null,
  availableProjects = EMPTY_PROJECTS,
  availableGroups = EMPTY_GROUPS,
  initialDraft,
  onStageWorkspace,
  onLandingSessionReady,
  isGroup = false,
  groupWorkspace,
  initialCanvasTab,
  sessionId,
  status,
  isStatusLoading,
  isReadonly,
  onRefreshStatus,
}: AgentChatPageProps) {
  const chat = useAgentChat({
    client,
    gateway,
    projectId,
    isGroup,
    isLandingMode,
    stagedWorkspace,
    validateBeforeSpinUp: () => {
      if (!stagedWorkspace) return "Choose a project to start chatting.";
      if (!isStagedWorkspaceAvailable(stagedWorkspace, availableProjects, availableGroups)) {
        return stagedWorkspace.kind === "group"
          ? "The selected project group is no longer available. Choose another workspace to continue."
          : "The selected project is no longer available. Choose another project to continue.";
      }
      return null;
    },
    onLandingSessionReady,
    initialSessionId: sessionId,
    initialDraft,
    isReadonly,
    isAutoTitleEnabled,
    onTurnFinished: onRefreshStatus,
  });
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [sideSessionId, setSideSessionId] = useState<string | null>(null);
  const [selectedNativeSubagentId, setSelectedNativeSubagentId] = useState<string | null>(null);
  const [requestedCanvasTab, setRequestedCanvasTab] = useState<CanvasTab | undefined>(initialCanvasTab);
  const isDeferredLanding = isLandingMode && !chat.chats.activeSessionId;

  const childSessionsSyncKey = useMemo(() => {
    const activeId = chat.chats.activeSessionId;
    if (!activeId) return "";
    return chat.chats.sessions
      .filter((s) => s.parentSessionId === activeId)
      .map((s) => `${s.id}:${s.status}:${s.isBusy ? 1 : 0}`)
      .join(",");
  }, [chat.chats.activeSessionId, chat.chats.sessions]);

  const delegated = useDelegatedTasks({
    gateway,
    parentSessionId: chat.chats.activeSessionId,
    transcript: chat.live.transcript,
    externalSyncKey: childSessionsSyncKey,
  });

  useEffect(() => {
    setRequestedCanvasTab(initialCanvasTab);
  }, [initialCanvasTab]);

  useEffect(() => {
    setSideSessionId(null);
    setSelectedNativeSubagentId(null);
  }, [chat.chats.activeSessionId]);

  const canvasPanel = useStudioPanel({
    slot: "right-sub-panel",
    label: "Spec, Agent & Skills panel",
    storageKey: "agent-spec-canvas",
    defaultOpen: true,
    isEnabled: !isDeferredLanding,
  });
  const isCanvasOpen = canvasPanel.isOpen;
  const setIsCanvasOpen = canvasPanel.setOpen;
  useEffect(() => {
    if (initialCanvasTab === "members") {
      setIsCanvasOpen(true);
    }
  }, [initialCanvasTab, setIsCanvasOpen]);
  const isCanvasCollapsed = isDeferredLanding || !isCanvasOpen;
  const canvasResize = useResizable({
    ...CANVAS_PANEL,
    collapsible: true,
    isCollapsed: isCanvasCollapsed,
    onCollapseChange: (isCollapsed) => {
      if (!isDeferredLanding) setIsCanvasOpen(!isCollapsed);
    },
  });

  const handleSubmit = useCallback(() => {
    void chat.submit();
  }, [chat.submit]);
  const handleStop = useCallback(() => {
    void chat.live.cancel().finally(() => {
      void delegated.refresh();
    });
  }, [chat.live.cancel, delegated.refresh]);
  const handleRespond = useCallback(
    (requestId: string, optionId: string | null) => {
      void chat.live.respond(requestId, optionId);
    },
    [chat.live.respond],
  );
  const handleCollapseCanvas = useCallback(() => setIsCanvasOpen(false), [setIsCanvasOpen]);
  const handleInspectChild = useCallback(
    (childId: string) => {
      setSelectedNativeSubagentId(null);
      setSideSessionId(childId);
      setRequestedCanvasTab("delegated");
      setIsCanvasOpen(true);
    },
    [setIsCanvasOpen],
  );
  const handleInspectNative = useCallback(
    (subagentId: string) => {
      setSideSessionId(null);
      setSelectedNativeSubagentId(subagentId);
      setRequestedCanvasTab("delegated");
      setIsCanvasOpen(true);
    },
    [setIsCanvasOpen],
  );
  const handleCloseChildPane = useCallback(() => {
    setSideSessionId(null);
  }, []);
  const handleCloseNativePane = useCallback(() => {
    setSelectedNativeSubagentId(null);
  }, []);
  const handleOpenChildInMain = useCallback(
    (childId: string) => {
      setSideSessionId(null);
      setSelectedNativeSubagentId(null);
      chat.chats.setActiveSessionId(childId);
    },
    [chat.chats.setActiveSessionId],
  );
  const handleCancelDelegatedTask = useCallback(
    (taskId: string) => {
      void delegated.cancelTask(taskId);
    },
    [delegated.cancelTask],
  );
  const handleOpenDelegatedTab = useCallback(() => {
    setRequestedCanvasTab("delegated");
    setIsCanvasOpen(true);
  }, [setIsCanvasOpen]);
  const handleRefreshDelegations = useCallback(() => {
    void delegated.refresh();
  }, [delegated.refresh]);

  const allDelegatedTasks = useMemo(() => {
    const activeId = chat.chats.activeSessionId;
    if (!activeId) return delegated.tasks;
    const knownChildIds = new Set(
      delegated.tasks.map((t) => t.childSessionId).filter((id): id is string => Boolean(id)),
    );
    const persistedOnly = chat.chats.sessions
      .filter((s) => s.parentSessionId === activeId && !knownChildIds.has(s.id))
      .map((s) => {
        const cleanedTitle = s.title
          ?.replace(/^Act as the [a-z]+ sub-agent for this task\.\s*/i, "")
          .trim();
        return {
          taskId: `session:${s.id}`,
          parentSessionId: activeId,
          childSessionId: s.id,
          projectId: s.projectId,
          agentId: s.agentId,
          agentLabel: s.agentLabel,
          title: cleanedTitle || `${s.agentLabel} subagent`,
          role: "general" as const,
          status: s.isBusy ? ("running" as const) : s.status === "failed" ? ("failed" as const) : ("completed" as const),
          workState: s.isBusy ? ("working" as const) : ("result_available" as const),
          summary: null,
          error: null,
          createdAt: s.createdAt,
          completedAt: s.isBusy ? null : s.lastActivityAt,
        };
      });
    return persistedOnly.length > 0 ? [...delegated.tasks, ...persistedOnly] : delegated.tasks;
  }, [chat.chats.activeSessionId, chat.chats.sessions, delegated.tasks]);

  const nativeSubagents = useMemo(
    () =>
      extractNativeSubagents(chat.live.transcript, {
        agentId: chat.chats.activeSession?.agentId ?? chat.harness.agentId,
        agentLabel: chat.chats.activeSession?.agentLabel ?? chat.agentLabel,
      }),
    [
      chat.live.transcript,
      chat.chats.activeSession?.agentId,
      chat.chats.activeSession?.agentLabel,
      chat.harness.agentId,
      chat.agentLabel,
    ],
  );

  const activeDelegatedCount = useMemo(
    () =>
      allDelegatedTasks.reduce((count, t) => count + (isActiveDelegatedTask(t) ? 1 : 0), 0) +
      nativeSubagents.reduce((count, s) => count + (s.status === "running" ? 1 : 0), 0),
    [allDelegatedTasks, nativeSubagents],
  );
  const totalSubagentCount = allDelegatedTasks.length + nativeSubagents.length;

  const feature = status?.features.find((f) => f.id === status.activeFeature) ?? status?.features[0] ?? null;
  const mentions = useMemo(() => buildFileMentions({ status, activeFeatureId: feature?.id }), [status, feature?.id]);

  const sideSessionSummary = useMemo(
    () => (sideSessionId ? (chat.chats.sessions.find((s) => s.id === sideSessionId) ?? null) : null),
    [chat.chats.sessions, sideSessionId],
  );
  const sideDelegatedTask = useMemo(
    () => (sideSessionId ? (allDelegatedTasks.find((t) => t.childSessionId === sideSessionId) ?? null) : null),
    [allDelegatedTasks, sideSessionId],
  );
  const inspectedChild = useMemo(
    () =>
      sideSessionId
        ? {
            childSessionId: sideSessionId,
            childSummary: sideSessionSummary,
            task: sideDelegatedTask,
            agents: chat.chats.agents,
            mentions,
            projectId,
            hasSpeckitTools: chat.chats.hasSpeckitTools,
            isCancelling: sideDelegatedTask
              ? delegated.cancellingTaskIds.has(sideDelegatedTask.taskId)
              : false,
            onBackToSubagents: handleCloseChildPane,
            onOpenInMain: handleOpenChildInMain,
            onCancelTask: handleCancelDelegatedTask,
            onClose: handleCloseChildPane,
          }
        : null,
    [
      sideSessionId,
      sideSessionSummary,
      sideDelegatedTask,
      chat.chats.agents,
      mentions,
      projectId,
      chat.chats.hasSpeckitTools,
      delegated.cancellingTaskIds,
      handleCloseChildPane,
      handleOpenChildInMain,
      handleCancelDelegatedTask,
    ],
  );
  const inspectedNative = useMemo(() => {
    if (!selectedNativeSubagentId) return null;
    const found = nativeSubagents.find((s) => s.id === selectedNativeSubagentId);
    if (!found) return null;
    return {
      subagent: found,
      onBackToSubagents: handleCloseNativePane,
      onClose: handleCloseNativePane,
    };
  }, [selectedNativeSubagentId, nativeSubagents, handleCloseNativePane]);
  const delegationPanelProps = useMemo(
    () => ({
      tasks: allDelegatedTasks,
      nativeSubagents,
      isLoading: delegated.isLoading,
      error: delegated.error,
      activeCount: activeDelegatedCount,
      selectedChildSessionId: sideSessionId,
      selectedNativeSubagentId,
      cancellingTaskIds: delegated.cancellingTaskIds,
      inspectedChild,
      inspectedNative,
      onInspectChild: handleInspectChild,
      onInspectNative: handleInspectNative,
      onOpenInMain: handleOpenChildInMain,
      onCancelTask: handleCancelDelegatedTask,
      onRefresh: handleRefreshDelegations,
    }),
    [
      allDelegatedTasks,
      nativeSubagents,
      delegated.isLoading,
      delegated.error,
      activeDelegatedCount,
      sideSessionId,
      selectedNativeSubagentId,
      delegated.cancellingTaskIds,
      inspectedChild,
      inspectedNative,
      handleInspectChild,
      handleInspectNative,
      handleOpenChildInMain,
      handleCancelDelegatedTask,
      handleRefreshDelegations,
    ],
  );

  const next = computeNextRecommendation(status, feature);
  const nextStage = STAGES.find((s) => s.id === next.phase);
  const suggestions = [
    ...(nextStage?.starters.map((s) => `/speckit.${nextStage.id} ${s}`) ?? []),
    "Summarize this project's specs and what is left to do",
  ];

  if (!gateway) return null;
  if (chat.isOffline) {
    return <GatewayOffline message={chat.chats.gatewayError!} onRetry={() => void chat.chats.refresh()} />;
  }

  const activeSandbox = chat.chats.activeSession?.sandbox ?? null;
  const canExportBranch = activeSandbox?.mode === "clone" && activeSandbox.status !== "removed";
  const hasStagedWorkspace = Boolean(stagedWorkspace);
  const isAwaitingWorkspace = isDeferredLanding && !hasStagedWorkspace;
  const stagedWorkspaceLabel = stagedWorkspace
    ? stagedWorkspace.kind === "group"
      ? (availableGroups.find((g) => g.id === stagedWorkspace.id)?.name ?? stagedWorkspace.id)
      : stagedWorkspace.id
    : null;
  const isSpinningUp = chat.isLandingSpinningUp || chat.chats.isCreating;
  const landingPhase = resolveLandingPhase({
    isLandingMode: isDeferredLanding,
    stagedWorkspace,
    isSpinningUp,
  });
  const drawerStatusText = resolveLandingDrawerStatusText({
    phase: landingPhase,
    workspaceLabel: stagedWorkspaceLabel,
    agentLabel: chat.agentLabel,
  });
  const projectDrawer = isDeferredLanding ? (
    <ComposerProjectDrawer
      projects={availableProjects}
      groups={availableGroups}
      selectedTarget={stagedWorkspace}
      isDisabled={landingPhase === "spinning_up"}
      isSpinningUp={landingPhase === "spinning_up"}
      statusText={drawerStatusText}
      onSelectProject={(id) => onStageWorkspace?.({ kind: "project", id })}
      onSelectGroup={(id) => onStageWorkspace?.({ kind: "group", id })}
    />
  ) : undefined;

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={0} isScrollable={false} role="main" label="Conversation">
          <VisuallyHidden as="h1">
            {isAwaitingWorkspace
              ? "Agent"
              : chat.chats.activeSession?.title
                ? `Agent: ${chat.chats.activeSession.title}`
                : `Agent: ${stagedWorkspaceLabel ?? projectId}`}
          </VisuallyHidden>
          <VStack height="100%" className="sk-chat-workspace-stage">
            {!isDeferredLanding && (!isCanvasOpen || totalSubagentCount > 0) && (
              <HStack className="sk-chat-panel-float" align="center" gap={2}>
                {totalSubagentCount > 0 && (
                  <Button
                    label={
                      activeDelegatedCount > 0
                        ? `${activeDelegatedCount} active`
                        : totalSubagentCount === 1
                          ? "1 subagent"
                          : `${totalSubagentCount} subagents`
                    }
                    size="sm"
                    variant="secondary"
                    elevation="low"
                    icon={<Icon icon={GitFork} size="xsm" />}
                    onClick={handleOpenDelegatedTab}
                  />
                )}
                {!isCanvasOpen && (
                  <IconButton
                    label={formatTooltipWithShortcut("Open workspace panel", "toggle-right-panel")}
                    tooltip={formatTooltipWithShortcut("Open Spec, Agent & Skills panel", "toggle-right-panel")}
                    size="sm"
                    variant="secondary"
                    elevation="low"
                    icon={<Icon icon={PanelRightOpen} size="sm" />}
                    onClick={() => setIsCanvasOpen(true)}
                  />
                )}
              </HStack>
            )}
            <ChatLayout
              // Default: Astryx's "spacious" 800px column. Fill: "balanced", the whole area.
              // Wide: the whole area, padded in to a centered column (styles.css .sk-chat-wide).
              density={chatWidth === "default" ? "spacious" : "balanced"}
              className={chatWidth === "wide" ? "sk-chat-wide" : undefined}
              style={CHAT_FILL}
              scrollButton={
                <ChatScrollButton sessionKey={chat.chats.activeSessionId} transcript={chat.live.transcript} />
              }
              composer={
                <VStack gap={2}>
                  {chat.error && (
                    <Banner
                      status="error"
                      title="Agent request failed"
                      description={chat.error}
                      isDismissable
                      onDismiss={chat.dismissError}
                    />
                  )}
                  {chat.sessionBanner && <EndedSessionBanner {...chat.sessionBanner} />}
                  {chat.chats.activeSession?.parentSessionId && (
                    <HStack justify="between" align="center" gap={2} className="sk-delegated-parent-bar">
                      <HStack align="center" gap={2} style={{ minWidth: 0, flex: 1 }}>
                        <Icon icon={GitFork} size="xsm" color="secondary" />
                        <Text type="supporting" color="secondary" className="sk-delegated-task-meta">
                          {`Delegated from ${
                            chat.chats.sessions.find((s) => s.id === chat.chats.activeSession?.parentSessionId)
                              ?.title ?? "parent session"
                          }`}
                        </Text>
                      </HStack>
                      <Button
                        label="Open parent"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={ArrowUpLeft} size="xsm" />}
                        onClick={() => chat.chats.setActiveSessionId(chat.chats.activeSession!.parentSessionId!)}
                      />
                    </HStack>
                  )}
                  {activeSandbox && (
                    <HStack justify="between" align="center" gap={2} wrap="wrap">
                      <HStack gap={2} align="center">
                        <SandboxBadge sandbox={activeSandbox} />
                        <Text type="supporting" color="secondary">
                          {`Policy: ${activeSandbox.policy.globalPreset}${
                            activeSandbox.policy.denyNetwork.length > 0
                              ? ` (${activeSandbox.policy.denyNetwork.length} denied)`
                              : ""
                          }`}
                        </Text>
                      </HStack>
                      {canExportBranch && (
                        <Button
                          label="Export branch"
                          size="sm"
                          variant="secondary"
                          icon={<Icon icon={GitBranch} size="xsm" />}
                          isDisabled={isReadonly}
                          onClick={() => setIsExportOpen(true)}
                        />
                      )}
                    </HStack>
                  )}
                  <AgentPlan plan={chat.live.transcript.plan} />
                  {chat.live.transcript.status === "failed" && chat.live.transcript.statusMessage && (
                    <Banner status="error" title="Agent stopped" description={chat.live.transcript.statusMessage} />
                  )}
                  <AgentComposer
                    draftStore={chat.draftStore}
                    dictationContextKey={`${projectId}:${chat.chats.activeSessionId ?? "new"}`}
                    onSubmit={handleSubmit}
                    onStop={handleStop}
                    agentLabel={chat.agentLabel}
                    status={chat.chats.activeSessionId ? chat.live.transcript.status : null}
                    isBusy={chat.live.transcript.isBusy}
                    activeSubagentsCount={activeDelegatedCount}
                    isDisabled={chat.isDisabled}
                    isSubmitDisabled={isAwaitingWorkspace || landingPhase === "spinning_up"}
                    isStarting={isSpinningUp}
                    commands={chat.live.transcript.commands}
                    mentions={isAwaitingWorkspace ? EMPTY_MENTIONS : mentions}
                    harness={chat.harness}
                    attachments={chat.attachments}
                    drawer={projectDrawer}
                  />
                </VStack>
              }
              emptyState={
                chat.live.isLoadingHistory ? (
                  <Center height="100%" padding={6}>
                    <Spinner size="lg" label="Loading conversation…" />
                  </Center>
                ) : (
                  <AgentLanding
                    projectName={isAwaitingWorkspace ? null : (stagedWorkspaceLabel ?? projectId)}
                    nextStepTitle={next.title}
                    suggestions={isAwaitingWorkspace ? GENERIC_LANDING_SUGGESTIONS : suggestions}
                    agentId={chat.harness.agentId}
                    agentLabel={chat.agentLabel}
                    onSuggestion={chat.setDraft}
                  />
                )
              }
            >
              {chat.hasConversation ? (
                <ConversationView
                  transcript={chat.live.transcript}
                  sessionKey={chat.chats.activeSessionId}
                  agentId={chat.harness.agentId}
                  agentLabel={chat.agentLabel}
                  isReadonly={isReadonly}
                  isConnecting={chat.isConnecting}
                  pendingFirstTurn={chat.pendingFirstTurn}
                  executionContext={chat.executionContext}
                  delegatedTasks={allDelegatedTasks}
                  onRespond={handleRespond}
                  onRespondQuestion={chat.live.respondQuestion}
                  onInspectChildSession={handleInspectChild}
                />
              ) : null}
            </ChatLayout>
          </VStack>
        </LayoutContent>
      }
      end={
        <>
          {!isDeferredLanding && (
            <ResizeHandle
              direction="horizontal"
              hasDivider={isCanvasOpen}
              isReversed
              isAlwaysVisible={false}
              resizable={canvasResize.props}
              label="Resize spec and agent panel"
            />
          )}
          {/* Stays mounted even while on `#/` (collapsed to 0) so transitioning into a session glides open smoothly. */}
          <LayoutPanel label="Spec, Agent & Skills panel" resizable={canvasResize} padding={0} isScrollable={false}>
            {!isDeferredLanding && (
              <div className="sk-spec-canvas-enter">
                <SpecCanvas
                  client={client}
                  gateway={gateway}
                  projectId={projectId}
                  groupWorkspace={groupWorkspace}
                  delegation={delegationPanelProps}
                  initialTab={requestedCanvasTab}
                  status={status}
                  isStatusLoading={isStatusLoading}
                  session={chat.chats.activeSession}
                  commands={chat.live.transcript.commands}
                  isReadonly={isReadonly}
                  onCollapse={handleCollapseCanvas}
                  onUseCommand={chat.applySlashCommand}
                  onRefreshStatus={onRefreshStatus}
                />
              </div>
            )}
          </LayoutPanel>
          {!isDeferredLanding && isExportOpen && chat.chats.activeSession && (
            <ExportBranchDialog
              gateway={gateway}
              sessionId={chat.chats.activeSession.id}
              defaultBranch={feature?.id ? `feature/${feature.id}` : `sandbox/${chat.chats.activeSession.id.slice(0, 8)}`}
              onClose={() => setIsExportOpen(false)}
              onExported={() => void chat.chats.refresh()}
            />
          )}
        </>
      }
    />
  );
}

export function GatewayOffline({
  message,
  onRetry,
  isCompact = false,
}: {
  message: string;
  onRetry: () => void;
  isCompact?: boolean;
}) {
  return (
    <Center height="100%" padding={isCompact ? 4 : 6}>
      <EmptyState
        isCompact={isCompact}
        headingLevel={isCompact ? 3 : 1}
        icon={<Icon icon={Plug} size={isCompact ? "md" : "lg"} color="secondary" />}
        title="Agent gateway isn't running"
        description={`${message}. Start it with the command below, then retry.`}
        actions={
          <VStack gap={3} align="center">
            <Code>pnpm --filter speckit-acp start</Code>
            <Button label="Retry" size={isCompact ? "sm" : "md"} variant="primary" onClick={onRetry} />
          </VStack>
        }
      />
    </Center>
  );
}

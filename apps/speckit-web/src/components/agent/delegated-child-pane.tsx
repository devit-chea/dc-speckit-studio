import { Banner } from "@astryxdesign/core/Banner";
import { Center } from "@astryxdesign/core/Center";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  clearStagedImagesList,
  createComposerDraftStore,
  removeStagedImage,
  stageImageFiles,
  type StagedImage,
} from "@speckit-studio/agent-chat-ui";
import type { DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { ArrowLeft, ArrowUpRight, Square, X } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { hasPendingTurnInteraction } from "../../acp/transcript";
import type { AgentListing, PromptImageInput, SessionSummary } from "../../acp/types";
import { useAgentSession } from "../../acp/use-agent-session";
import { isActiveDelegatedTask } from "../../acp/use-delegated-tasks";
import { resolveSessionVision } from "../../acp/vision-capability";
import { AgentComposer, type ComposerAttachments, type ComposerHarness } from "./agent-composer";
import { AgentPlan } from "./agent-plan";
import { ConversationView } from "./conversation-view";
import { formatElapsedDuration } from "./delegated-tasks-panel";
import type { FileMention } from "./file-mentions";
import { HarnessLogo } from "./harness-logo";
import { EndedSessionBanner, sessionBannerKindFor } from "./session-list";
import type { ToolExecutionContext } from "../../acp/tool-call-presenter";

const EMPTY_AGENTS: AgentListing[] = [];
const EMPTY_MENTIONS: FileMention[] = [];
const NOOP_AGENT_CHANGE = () => {};
const NOOP_TOOLS_CHANGE = () => {};

export interface DelegatedChildPaneProps {
  gateway: AcpGatewayClient | null;
  childSessionId: string;
  childSummary: SessionSummary | null;
  task: DelegatedTaskResult | null;
  agents?: AgentListing[];
  mentions?: FileMention[];
  projectId?: string;
  hasSpeckitTools?: boolean;
  isReadonly: boolean;
  isCancelling?: boolean;
  onBackToSubagents?: () => void;
  onOpenInMain: (childSessionId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onClose: () => void;
}

/**
 * Right-panel subagent inspection pane mirroring T3 Code's `SideThreadPane` + `SubagentPaneHeader`.
 * Lives inside the resizable right panel so the main chat stays full-width and mounted while letting
 * users inspect the transcript and send normal follow-up messages directly to the subagent.
 */
export const DelegatedChildPane = memo(function DelegatedChildPane({
  gateway,
  childSessionId,
  childSummary,
  task,
  agents = EMPTY_AGENTS,
  mentions = EMPTY_MENTIONS,
  projectId,
  hasSpeckitTools = false,
  isReadonly,
  isCancelling = false,
  onBackToSubagents,
  onOpenInMain,
  onCancelTask,
  onClose,
}: DelegatedChildPaneProps) {
  const live = useAgentSession(gateway, childSessionId, {
    summary: childSummary,
    canWrite: !isReadonly,
  });

  const draftStore = useMemo(() => createComposerDraftStore(), [childSessionId]);
  const [stagedImages, setStagedImages] = useState<StagedImage[]>([]);
  const stagedImagesRef = useRef<StagedImage[]>(stagedImages);
  stagedImagesRef.current = stagedImages;
  const [imageError, setImageError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const clearStagedImages = useCallback(() => {
    clearStagedImagesList(stagedImagesRef.current);
    stagedImagesRef.current = [];
    setStagedImages([]);
    setImageError(null);
  }, []);

  useEffect(() => {
    setSubmitError(null);
    return () => {
      clearStagedImagesList(stagedImagesRef.current);
      stagedImagesRef.current = [];
    };
  }, [childSessionId]);

  const handleRespond = useCallback(
    (requestId: string, optionId: string | null) => {
      void live.respond(requestId, optionId);
    },
    [live.respond],
  );

  const agentId = task?.agentId ?? childSummary?.agentId ?? "";
  const agentLabel = task?.agentLabel ?? childSummary?.agentLabel ?? "Subagent";
  const childTitle = task?.title ?? childSummary?.title ?? agentLabel;
  const isTaskActive = Boolean(task && isActiveDelegatedTask(task));
  const isWorking = isTaskActive || live.transcript.isBusy;

  const statusLabel = live.transcript.isBusy
    ? "Running"
    : task
      ? task.status.charAt(0).toUpperCase() + task.status.slice(1)
      : live.isEnded
        ? "Ended"
        : "Ready";
  const elapsed = task ? formatElapsedDuration(task.createdAt, task.completedAt) : null;
  const statusText = elapsed && !live.transcript.isBusy ? `${statusLabel} · ${elapsed}` : statusLabel;

  const promptCapabilities = live.transcript.promptCapabilities ?? childSummary?.promptCapabilities ?? null;
  const vision = useMemo(
    () =>
      resolveSessionVision({
        promptCapabilities,
        configOptions: live.transcript.configOptions,
        agentLabel,
        isSessionInitialized: true,
      }),
    [promptCapabilities, live.transcript.configOptions, agentLabel],
  );
  const visionRef = useRef(vision);
  visionRef.current = vision;

  useEffect(() => {
    if (vision.isSupported) setImageError(null);
  }, [vision.isSupported]);

  const addFiles = useCallback(async (files: readonly File[]) => {
    if (files.length === 0) return;
    if (!visionRef.current.isSupported) {
      setImageError(visionRef.current.reason ?? "Image attachments are not supported for this session.");
      return;
    }
    const result = await stageImageFiles(files, stagedImagesRef.current);
    if (result.staged.length > 0) {
      setStagedImages((prev) => [...prev, ...result.staged]);
    }
    setImageError(result.errorMessage);
  }, []);

  const removeImage = useCallback((id: string) => {
    setStagedImages((prev) => removeStagedImage(prev, id));
    setImageError(null);
  }, []);

  const hasPendingInteraction = useMemo(
    () => hasPendingTurnInteraction(live.transcript.items),
    [live.transcript.items],
  );
  const isSteeringSupported = Boolean(
    live.transcript.status === "ready" &&
      !isReadonly &&
      !live.isEnded &&
      live.openBlock === null &&
      promptCapabilities?.steering === true,
  );
  const isComposerDisabled = isReadonly || live.isEnded || live.openBlock !== null || !gateway;

  const handleStop = useCallback(() => {
    if (isTaskActive && task && onCancelTask) {
      onCancelTask(task.taskId);
    } else {
      void live.cancel();
    }
  }, [isTaskActive, task, onCancelTask, live.cancel]);

  const handleSubmit = useCallback(() => {
    const rawDraft = draftStore.getDraft();
    const text = rawDraft.trim();
    const images = stagedImagesRef.current;
    if ((!text && images.length === 0) || !gateway || isComposerDisabled || isSubmittingRef.current) return;
    if (images.length > 0 && !visionRef.current.isSupported) return;
    if (live.transcript.isBusy && (!isSteeringSupported || hasPendingInteraction)) return;

    isSubmittingRef.current = true;
    setSubmitError(null);
    const payloadImages: PromptImageInput[] | undefined =
      images.length > 0
        ? images.map((img) => ({ mimeType: img.mimeType, data: img.data, name: img.name }))
        : undefined;
    const intent: "prompt" | "steer" = live.transcript.isBusy ? "steer" : "prompt";

    void live
      .send(text, payloadImages, { intent })
      .then((ok) => {
        if (!ok) return;
        const currentDraft = draftStore.getDraft();
        if (currentDraft === rawDraft || currentDraft.trim() === text) {
          draftStore.clear();
        }
        clearStagedImages();
      })
      .finally(() => {
        isSubmittingRef.current = false;
      });
  }, [
    draftStore,
    gateway,
    isComposerDisabled,
    live.transcript.isBusy,
    live.send,
    isSteeringSupported,
    hasPendingInteraction,
    clearStagedImages,
  ]);

  const composerAgents = useMemo<AgentListing[]>(() => {
    if (!agentId) return agents;
    if (agents.some((a) => a.id === agentId)) return agents;
    return [
      ...agents,
      {
        id: agentId,
        label: agentLabel,
        description: "",
        command: agentId,
        isAvailable: true,
      },
    ];
  }, [agents, agentId, agentLabel]);

  const harness = useMemo<ComposerHarness>(
    () => ({
      agents: composerAgents,
      agentId,
      canSwitchAgent: false,
      onAgentChange: NOOP_AGENT_CHANGE,
      modes: live.transcript.modes,
      configOptions: live.transcript.configOptions,
      isLoadingControls:
        (live.transcript.status === "starting" || live.isLoadingHistory) &&
        !live.transcript.modes &&
        live.transcript.configOptions.length === 0,
      loadingControlKeys: live.updatingControlKeys,
      usage: live.transcript.usage,
      onSetMode: (modeId: string) => void live.setMode(modeId),
      onSetConfig: (configId: string, value: string | boolean) => void live.setConfigOption(configId, value),
      speckitTools: {
        value: childSummary?.hasSpeckitTools ?? hasSpeckitTools,
        isAvailable: hasSpeckitTools,
        isLocked: true,
        onChange: NOOP_TOOLS_CHANGE,
      },
      steering: {
        isSupported: isSteeringSupported,
        isBlockedByInteraction: hasPendingInteraction,
      },
    }),
    [
      composerAgents,
      agentId,
      live.transcript.modes,
      live.transcript.configOptions,
      live.transcript.status,
      live.transcript.usage,
      live.isLoadingHistory,
      live.updatingControlKeys,
      live.setMode,
      live.setConfigOption,
      childSummary?.hasSpeckitTools,
      hasSpeckitTools,
      isSteeringSupported,
      hasPendingInteraction,
    ],
  );

  const attachments = useMemo<ComposerAttachments>(
    () => ({
      images: stagedImages,
      error: imageError,
      vision,
      onAddFiles: (files) => void addFiles(files),
      onRemoveImage: removeImage,
    }),
    [stagedImages, imageError, vision, addFiles, removeImage],
  );

  const sessionBannerKind = sessionBannerKindFor({
    isEnded: live.isEnded,
    openBlock: live.openBlock,
    reopenMode: childSummary?.reopen,
    endReason: live.transcript.endReason ?? childSummary?.endReason,
    isReadonly,
  });

  const executionContext = useMemo<ToolExecutionContext | undefined>(
    () =>
      childSummary
        ? {
            projectId: childSummary.projectId,
            cwd: childSummary.cwd,
            sandboxMode: childSummary.sandbox?.mode,
          }
        : undefined,
    [childSummary],
  );

  const composerError = submitError ?? live.actionError;
  const dismissError = useCallback(() => {
    setSubmitError(null);
    live.clearActionError();
  }, [live.clearActionError]);

  return (
    <div data-testid="delegated-child-pane" data-side-chat-pane={childSessionId} className="sk-delegated-child-pane">
      <div className="sk-delegated-child-pane-header">
        {onBackToSubagents && (
          <IconButton
            label="Back to subagents"
            tooltip="Back to subagents"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowLeft} size="xsm" />}
            onClick={onBackToSubagents}
          />
        )}
        <HarnessLogo harness={agentId || agentLabel} size="xsm" />
        <Text type="label" weight="medium" className="sk-delegated-child-pane-title">
          {childTitle}
        </Text>
        <Text
          type="supporting"
          color="secondary"
          className={
            isWorking
              ? "sk-delegated-task-trailing sk-delegated-task-status-active"
              : task?.status === "failed"
                ? "sk-delegated-task-trailing sk-delegated-task-status-failed"
                : "sk-delegated-task-trailing"
          }
        >
          {statusText}
        </Text>
        <HStack align="center" gap={0.5} style={{ flexShrink: 0 }}>
          {isWorking && !isReadonly && (
            <IconButton
              label="Stop delegated task"
              tooltip="Stop"
              size="sm"
              variant="ghost"
              isDisabled={isCancelling}
              icon={<Icon icon={Square} size="xsm" />}
              onClick={handleStop}
            />
          )}
          <IconButton
            label="Open child session in main chat"
            tooltip="Open in main"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowUpRight} size="xsm" />}
            onClick={() => onOpenInMain(childSessionId)}
          />
          <IconButton
            label="Close child inspection pane"
            tooltip="Close"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="xsm" />}
            onClick={onClose}
          />
        </HStack>
      </div>

      <div className="sk-delegated-child-pane-body">
        {live.isLoadingHistory && live.transcript.items.length === 0 ? (
          <Center height="100%" padding={4}>
            <Spinner size="md" label="Loading child conversation…" />
          </Center>
        ) : (
          <ConversationView
            transcript={live.transcript}
            sessionKey={childSessionId}
            agentId={agentId || undefined}
            agentLabel={agentLabel}
            isReadonly={isReadonly}
            isConnecting={live.transcript.status === "starting" && live.transcript.items.length === 0}
            executionContext={executionContext}
            density="compact"
            onRespond={handleRespond}
            onRespondQuestion={live.respondQuestion}
          />
        )}
      </div>

      <div className="sk-delegated-child-pane-composer">
        <VStack gap={2}>
          {composerError && (
            <Banner
              status="error"
              title="Subagent request failed"
              description={composerError}
              isDismissable
              onDismiss={dismissError}
            />
          )}
          {sessionBannerKind && (
            <EndedSessionBanner
              kind={sessionBannerKind}
              onReopen={sessionBannerKind === "ended" || sessionBannerKind === "idle-evicted" ? live.reopen : undefined}
            />
          )}
          <AgentPlan plan={live.transcript.plan} />
          {live.transcript.status === "failed" && live.transcript.statusMessage && (
            <Banner status="error" title="Subagent stopped" description={live.transcript.statusMessage} />
          )}
          <AgentComposer
            draftStore={draftStore}
            dictationContextKey={`${projectId ?? childSummary?.projectId ?? "subagent"}:${childSessionId}`}
            onSubmit={handleSubmit}
            onStop={handleStop}
            agentLabel={agentLabel}
            status={live.transcript.status}
            isBusy={live.transcript.isBusy}
            isDisabled={isComposerDisabled}
            isStarting={live.transcript.status === "starting"}
            commands={live.transcript.commands}
            mentions={mentions}
            harness={harness}
            attachments={attachments}
            isCompact
            elevation="none"
          />
        </VStack>
      </div>
    </div>
  );
});

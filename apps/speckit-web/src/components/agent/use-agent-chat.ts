import {
  applyDraftSendOutcome,
  clearStagedImagesList,
  createComposerDraftStore,
  removeStagedImage,
  stageImageFiles,
  type ComposerDraftStore,
  type ComposerSteerItem,
  type StagedImage,
} from "@speckit-studio/agent-chat-ui";
import type { BrowserSpecKitRestClient, ProjectSandboxSettings } from "@speckit-studio/client/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import type { ToolExecutionContext } from "../../acp/tool-call-presenter";
import {
  readSavedLaunchOptions,
  resolveHarnessLaunchOptions,
  type SavedHarnessLaunchOptions,
  updateHarnessLaunchOption,
  writeSavedLaunchOptions,
} from "../../acp/harness-launch-options";
import { saveHarnessConfigPref, saveHarnessModePref } from "../../acp/harness-session-prefs";
import { DEFAULT_SANDBOX_SETTINGS, resolveSandboxToggleState } from "../../acp/sandbox-options";
import { hasPendingTurnInteraction } from "../../acp/transcript";
import type { EndReason, PromptImageInput, SandboxMode, SessionStatus, SessionSummary, StopReason } from "../../acp/types";
import { useAgentSession } from "../../acp/use-agent-session";
import { resolveSessionVision } from "../../acp/vision-capability";
import { getProjectSettings } from "../../api";
import { notifyProjectBusy } from "../shell/use-busy-projects";
import type { ComposerAttachments, ComposerHarness, ComposerSteering } from "./agent-composer";
import type { PendingFirstTurn } from "./conversation-view";
import type { StagedWorkspaceTarget } from "./landing-transition";
import { sessionBannerKindFor, type SessionBannerKind, type SessionListProps } from "./session-list";
import { useGatewaySessions } from "./use-gateway-sessions";
import { useHarnessOptionsProbe } from "./use-harness-options-probe";

export interface PendingSteerEntry {
  id: string;
  rawText: string;
  wireText: string;
  stagedImages: StagedImage[];
  at: string;
  status: "pending" | "submitting";
  error: string | null;
}

const EMPTY_STEER_ITEMS: readonly ComposerSteerItem[] = [];

/** Maps unsubmitted/in-flight steering queue entries for display in the AgentComposer drawer. */
export function buildComposerSteerItems(pendingSteers: readonly PendingSteerEntry[]): readonly ComposerSteerItem[] {
  if (pendingSteers.length === 0) return EMPTY_STEER_ITEMS;
  return pendingSteers.map(
    (entry): ComposerSteerItem => ({
      id: entry.id,
      text: entry.rawText,
      imageCount: entry.stagedImages.length,
      at: entry.at,
      status: entry.status,
      error: entry.error,
    }),
  );
}

/**
 * Pulls a queued (`pending`) steering item out of the steering drawer and returns its text and
 * staged images back to the composer so the user can edit text and add or remove images.
 * If the composer already holds unsent text or images, they are preserved in the queue.
 */
export function pullPendingSteerToComposer(input: {
  entryId: string;
  pendingSteers: readonly PendingSteerEntry[];
  currentDraft: string;
  currentImages: readonly StagedImage[];
  transformPrompt?: (draftText: string) => string;
  createEntryId: () => string;
  nowIso: string;
}): {
  found: boolean;
  nextPendingSteers: PendingSteerEntry[];
  nextDraft: string;
  nextImages: StagedImage[];
} {
  const target = input.pendingSteers.find((item) => item.id === input.entryId && item.status === "pending");
  if (!target) {
    return {
      found: false,
      nextPendingSteers: [...input.pendingSteers],
      nextDraft: input.currentDraft,
      nextImages: [...input.currentImages],
    };
  }
  const remaining = input.pendingSteers.filter((item) => item.id !== input.entryId);
  const trimmedCurrent = input.currentDraft.trim();
  const hasCurrentContent = trimmedCurrent.length > 0 || input.currentImages.length > 0;
  const nextPendingSteers = hasCurrentContent
    ? [
        ...remaining,
        {
          id: input.createEntryId(),
          rawText: trimmedCurrent,
          wireText: input.transformPrompt ? input.transformPrompt(trimmedCurrent) : trimmedCurrent,
          stagedImages: [...input.currentImages],
          at: input.nowIso,
          status: "pending" as const,
          error: null,
        },
      ]
    : remaining;
  return {
    found: true,
    nextPendingSteers,
    nextDraft: target.rawText,
    nextImages: [...target.stagedImages],
  };
}

/** True when a completed turn should automatically submit the next queued steering message. */
export function shouldAutoSubmitQueuedSteer(input: {
  wasBusy: boolean;
  isBusy: boolean;
  status: SessionStatus;
  lastStopReason: StopReason | null;
  isReadonly: boolean;
  isEnded: boolean;
  pendingSteers: readonly PendingSteerEntry[];
}): PendingSteerEntry | null {
  if (!input.wasBusy || input.isBusy) return null;
  if (input.status !== "ready" || input.isReadonly || input.isEnded) return null;
  if (input.lastStopReason === "cancelled" || input.lastStopReason === "error") return null;
  if (input.pendingSteers.some((item) => item.status === "submitting")) return null;
  return input.pendingSteers.find((item) => item.status === "pending") ?? null;
}

/**
 * Resolves the composer draft text after an active-session prompt or steering send settles:
 * - On acceptance: clears if the draft still matches what was submitted (button click), preserving any newer typing.
 * - On rejection: restores the submitted draft if Enter had cleared the input synchronously.
 */
export function resolvePostSendDraft(input: {
  currentDraft: string;
  rawDraft: string;
  trimmedText: string;
  accepted: boolean;
}): { shouldUpdateDraft: boolean; nextDraft: string } {
  if (input.accepted) {
    if (input.currentDraft === input.rawDraft || input.currentDraft.trim() === input.trimmedText) {
      return { shouldUpdateDraft: true, nextDraft: "" };
    }
    return { shouldUpdateDraft: false, nextDraft: input.currentDraft };
  }
  if (input.currentDraft.trim().length === 0 && input.rawDraft.length > 0) {
    return { shouldUpdateDraft: true, nextDraft: input.rawDraft };
  }
  return { shouldUpdateDraft: false, nextDraft: input.currentDraft };
}

export interface DeferredSpinUpDeps {
  target: StagedWorkspaceTarget;
  validateBeforeSpinUp?: () => string | null;
  startDeferredSession: () => Promise<SessionSummary | null>;
  sendInitialPrompt: (sessionId: string) => Promise<unknown>;
  cleanupUnusedSession: (sessionId: string) => Promise<unknown>;
  isCancelled: () => boolean;
  onSpinUpStart: () => void;
  onSpinUpFailure: (errorMessage: string | null) => void;
  onSpinUpCommit: (session: SessionSummary, target: StagedWorkspaceTarget) => void;
  onSpinUpFinally: () => void;
}

export type DeferredSpinUpOutcome =
  | { status: "committed"; sessionId: string }
  | { status: "cancelled" }
  | { status: "failed"; error: string | null };

/**
 * Executes the atomic deferred landing spin-up lifecycle:
 * validates the staged workspace -> creates the session without activating -> sends the first prompt
 * -> cleans up the 0-turn session if prompt fails -> commits transition only if not navigated away.
 */
export async function executeDeferredLandingSpinUp(deps: DeferredSpinUpDeps): Promise<DeferredSpinUpOutcome> {
  const validationError = deps.validateBeforeSpinUp?.() ?? null;
  if (validationError) {
    deps.onSpinUpFailure(validationError);
    return { status: "failed", error: validationError };
  }
  deps.onSpinUpStart();
  try {
    const session = await deps.startDeferredSession();
    if (!session) {
      deps.onSpinUpFailure(null);
      return { status: "failed", error: null };
    }
    try {
      await deps.sendInitialPrompt(session.id);
    } catch (error) {
      await deps.cleanupUnusedSession(session.id).catch(() => {});
      const message = error instanceof Error ? error.message : String(error);
      deps.onSpinUpFailure(message);
      return { status: "failed", error: message };
    }
    if (deps.isCancelled()) {
      return { status: "cancelled" };
    }
    deps.onSpinUpCommit(session, deps.target);
    return { status: "committed", sessionId: session.id };
  } finally {
    deps.onSpinUpFinally();
  }
}

interface UseAgentChatOptions {
  client?: BrowserSpecKitRestClient;
  gateway: AcpGatewayClient | null;
  projectId: string;
  /** True when the workspace is a Project Group (Docker Sandbox unsupported in v1). */
  isGroup?: boolean;
  /** True while rendered on `#/` in deferred landing mode (preserve draft/images across pre-submit workspace switches). */
  isLandingMode?: boolean;
  /** Currently staged workspace target on `#/`, or null when none is selected yet. */
  stagedWorkspace?: StagedWorkspaceTarget | null;
  /** Optional availability guard run immediately before deferred spin-up. */
  validateBeforeSpinUp?: () => string | null;
  /** Invoked only after both session creation and first prompt delivery succeed on `#/`. */
  onLandingSessionReady?: (target: StagedWorkspaceTarget, sessionId: string) => void;
  /** Route-specified session id (`null` for the landing page); omit to reuse the remembered pointer (e.g. Focus rail). */
  initialSessionId?: string | null;
  /** Optional pre-populated draft carried over when choosing a project from the landing composer. */
  initialDraft?: string;
  isReadonly: boolean;
  /** Whether automatic background session title generation is enabled for prompt submissions (default true). */
  isAutoTitleEnabled?: boolean;
  /** Called whenever a running agent turn transitions from busy to idle. */
  onTurnFinished?: () => void;
  /** Optional transform applied to the outgoing wire prompt (keeps visible composer draft clean). */
  transformPrompt?: (draftText: string) => string;
  /** Called whenever a session is created or its summary metadata (agentSessionId, title, status) updates. */
  onSessionSynced?: (session: SessionSummary) => void;
}

/**
 * Shared agent chat controller used by both the project detail Agent page and
 * the Spaces assistant rail. Both views share the same gateway session
 * storage per project, so switching views keeps the same live conversation.
 * Sessions and agents are initialized lazily on first prompt or explicit open.
 */
export function useAgentChat({
  client,
  gateway,
  projectId,
  isGroup = false,
  isLandingMode = false,
  stagedWorkspace = null,
  validateBeforeSpinUp,
  onLandingSessionReady,
  initialSessionId,
  initialDraft = "",
  isReadonly,
  isAutoTitleEnabled = true,
  onTurnFinished,
  transformPrompt,
  onSessionSynced,
}: UseAgentChatOptions) {
  const chats = useGatewaySessions(gateway, projectId, initialSessionId);
  const live = useAgentSession(gateway, chats.activeSessionId, { summary: chats.activeSession, canWrite: !isReadonly });
  const draftStoreRef = useRef<ComposerDraftStore | null>(null);
  if (!draftStoreRef.current) {
    draftStoreRef.current = createComposerDraftStore(initialDraft);
  }
  const draftStore = draftStoreRef.current;
  const getDraft = useCallback(() => draftStore.getDraft(), [draftStore]);
  const setDraft = useCallback(
    (next: string | ((prev: string) => string)) => draftStore.setDraft(next),
    [draftStore],
  );
  const applySlashCommand = useCallback((command: string) => draftStore.applySlashCommand(command), [draftStore]);
  const [stagedImages, setStagedImages] = useState<StagedImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const stagedImagesRef = useRef<StagedImage[]>([]);
  stagedImagesRef.current = stagedImages;
  const [pendingSteers, setPendingSteers] = useState<PendingSteerEntry[]>([]);
  const pendingSteersRef = useRef<PendingSteerEntry[]>([]);
  pendingSteersRef.current = pendingSteers;
  const nextPendingSteerIdRef = useRef(0);
  const [withSpeckitTools, setWithSpeckitTools] = useState(true);
  const [launchOptionsByAgent, setLaunchOptionsByAgent] = useState<SavedHarnessLaunchOptions>(() =>
    typeof localStorage !== "undefined" ? readSavedLaunchOptions(localStorage) : {},
  );
  const [projectSandbox, setProjectSandbox] = useState<ProjectSandboxSettings>(DEFAULT_SANDBOX_SETTINGS);
  const [sandboxOverride, setSandboxOverride] = useState<boolean | null>(null);
  const [sandboxModeOverride, setSandboxModeOverride] = useState<SandboxMode | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isLandingSpinningUp, setIsLandingSpinningUp] = useState(false);
  const spinUpEpochRef = useRef(0);
  /** Optimistic first user turn while POST /sessions is initializing the harness. */
  const [pendingFirstTurn, setPendingFirstTurn] = useState<PendingFirstTurn | null>(null);
  /** The unused session being deleted to switch harness or tools; its stream closing is not a real "ended". */
  const [replacingSessionId, setReplacingSessionId] = useState<string | null>(null);

  useEffect(() => {
    setSandboxOverride(null);
    setSandboxModeOverride(null);
    if (!client) return;
    let cancelled = false;
    getProjectSettings(client, projectId)
      .then((res) => {
        if (!cancelled) setProjectSandbox(res.settings.sandbox);
      })
      .catch(() => {
        if (!cancelled) setProjectSandbox(DEFAULT_SANDBOX_SETTINGS);
      });
    return () => {
      cancelled = true;
    };
  }, [client, projectId]);

  const activeAgentId = chats.activeSession?.agentId ?? chats.agentId;
  const activeAgent = chats.agents.find((a) => a.id === activeAgentId);
  const hasUserMessages = live.transcript.items.some((item) => item.kind === "user");
  const isSessionStarted = hasUserMessages || (chats.activeSession?.turnCount ?? 0) > 0;
  const isConnecting =
    !live.isLoadingHistory &&
    (chats.isCreating || isLandingSpinningUp || Boolean(pendingFirstTurn && live.transcript.items.length === 0));
  const hasConversation = live.transcript.items.length > 0 || isConnecting;
  const sandboxState = useMemo(
    () =>
      resolveSandboxToggleState({
        agent: activeAgent,
        runtime: chats.sandboxRuntime,
        projectSettings: projectSandbox,
        userOverrideEnabled: chats.activeSession ? Boolean(chats.activeSession.sandbox) : sandboxOverride,
        userOverrideMode: chats.activeSession?.sandbox?.mode ?? sandboxModeOverride,
        isLocked: isSessionStarted,
        isGroup,
      }),
    [
      activeAgent,
      chats.sandboxRuntime,
      projectSandbox,
      chats.activeSession,
      sandboxOverride,
      sandboxModeOverride,
      isSessionStarted,
      isGroup,
    ],
  );
  const sandboxLaunchOpt = sandboxState.isEnabled ? { mode: sandboxState.mode } : undefined;
  const resolvedLaunchOptions = useMemo(
    () => resolveHarnessLaunchOptions(activeAgent, launchOptionsByAgent, chats.activeSession?.launchOptions),
    [activeAgent, launchOptionsByAgent, chats.activeSession?.launchOptions],
  );
  const probe = useHarnessOptionsProbe({
    gateway,
    projectId,
    agentId: activeAgentId,
    isAgentAvailable: Boolean(activeAgent?.isAvailable),
    hasActiveSession: Boolean(chats.activeSessionId),
  });

  const clearStagedImages = useCallback(() => {
    setStagedImages((prev) => clearStagedImagesList(prev));
    setImageError(null);
  }, []);

  const clearPendingSteers = useCallback(() => {
    setPendingSteers((prev) => {
      for (const entry of prev) {
        clearStagedImagesList(entry.stagedImages);
      }
      return prev.length === 0 ? prev : [];
    });
  }, []);

  const removeImage = useCallback((id: string) => {
    setStagedImages((prev) => removeStagedImage(prev, id));
    setImageError(null);
  }, []);

  const prevProjectIdRef = useRef(projectId);
  useEffect(() => {
    if (live.transcript.items.length > 0 || live.isLoadingHistory) {
      setPendingFirstTurn(null);
    }
  }, [live.transcript.items.length, live.isLoadingHistory]);

  const isLandingModeRef = useRef(isLandingMode);
  isLandingModeRef.current = isLandingMode;
  const stagedWorkspaceRef = useRef(stagedWorkspace);
  stagedWorkspaceRef.current = stagedWorkspace;
  const validateBeforeSpinUpRef = useRef(validateBeforeSpinUp);
  validateBeforeSpinUpRef.current = validateBeforeSpinUp;
  const onLandingSessionReadyRef = useRef(onLandingSessionReady);
  onLandingSessionReadyRef.current = onLandingSessionReady;

  useEffect(() => {
    if (!isLandingMode) {
      spinUpEpochRef.current += 1;
    }
  }, [isLandingMode]);

  useEffect(
    () => () => {
      spinUpEpochRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    if (prevProjectIdRef.current !== projectId) {
      prevProjectIdRef.current = projectId;
      // Switching staged workspace on `#/` before starting a session preserves compatible staged images & draft.
      if (!isLandingModeRef.current) {
        clearStagedImages();
      }
      clearPendingSteers();
      setPendingFirstTurn(null);
    }
  }, [projectId, clearStagedImages, clearPendingSteers]);

  useEffect(() => {
    if (live.isGone && chats.activeSessionId) {
      clearStagedImages();
      clearPendingSteers();
      chats.recoverFromGone(chats.activeSessionId);
    }
  }, [live.isGone, chats, clearStagedImages, clearPendingSteers]);

  /** Before the first message, changing harness or tools replaces any unused session (deleted, so it never becomes history). */
  const replaceUnusedSession = async (apply: () => void) => {
    const unusedId = chats.activeSessionId;
    if (unusedId && !hasUserMessages && !live.isEnded) {
      setReplacingSessionId(unusedId);
      try {
        await chats.deleteSession(unusedId);
      } finally {
        setReplacingSessionId(null);
      }
    }
    apply();
  };

  const startNewChat = () => {
    clearStagedImages();
    clearPendingSteers();
    setPendingFirstTurn(null);
    chats.setActiveSessionId(null);
    void chats.refresh();
  };

  // Notify callers whenever an agent turn completes (e.g. to refresh status / open docs)
  // and broadcast busy state immediately so the project sidebar spinner reacts without lag.
  const onSessionSyncedRef = useRef(onSessionSynced);
  onSessionSyncedRef.current = onSessionSynced;
  const activeSession = chats.activeSession;
  useEffect(() => {
    if (activeSession) {
      onSessionSyncedRef.current?.(activeSession);
    }
  }, [
    activeSession?.id,
    activeSession?.agentSessionId,
    activeSession?.title,
    activeSession?.status,
    activeSession?.turnCount,
    activeSession?.lastActivityAt,
  ]);

  const onTurnFinishedRef = useRef(onTurnFinished);
  onTurnFinishedRef.current = onTurnFinished;
  const wasBusy = useRef(false);
  useEffect(() => {
    notifyProjectBusy(projectId, live.transcript.isBusy);
    if (wasBusy.current && !live.transcript.isBusy) onTurnFinishedRef.current?.();
    wasBusy.current = live.transcript.isBusy;
  }, [projectId, live.transcript.isBusy]);

  useEffect(() => () => notifyProjectBusy(projectId, false), [projectId]);

  useEffect(
    () => () => {
      clearStagedImagesList(stagedImagesRef.current);
      for (const entry of pendingSteersRef.current) {
        clearStagedImagesList(entry.stagedImages);
      }
    },
    [],
  );

  const agentLabel =
    chats.activeSession?.agentLabel ?? chats.agents.find((a) => a.id === chats.agentId)?.label ?? "the agent";

  const promptCapabilities = chats.activeSessionId
    ? (live.transcript.promptCapabilities ?? chats.activeSession?.promptCapabilities ?? null)
    : probe.promptCapabilities;
  const effectiveConfigOptions = chats.activeSessionId ? live.transcript.configOptions : probe.configOptions;
  const hasActiveSession = Boolean(chats.activeSessionId);
  const vision = useMemo(
    () =>
      resolveSessionVision({
        promptCapabilities,
        configOptions: effectiveConfigOptions,
        agentLabel,
        isSessionInitialized: hasActiveSession,
      }),
    [promptCapabilities, effectiveConfigOptions, agentLabel, hasActiveSession],
  );
  const visionRef = useRef(vision);
  visionRef.current = vision;

  // Clear stale vision-rejection notices once the user switches back to a vision-capable target.
  const prevVisionSupportedRef = useRef(vision.isSupported);
  useEffect(() => {
    if (!prevVisionSupportedRef.current && vision.isSupported) {
      setImageError(null);
    }
    prevVisionSupportedRef.current = vision.isSupported;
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

  const hasPendingInteraction = useMemo(
    () => hasPendingTurnInteraction(live.transcript.items),
    [live.transcript.items],
  );
  const isSteeringSupported = Boolean(
    chats.activeSessionId &&
      live.transcript.status === "ready" &&
      !isReadonly &&
      !live.isEnded &&
      live.openBlock === null &&
      promptCapabilities?.steering === true,
  );

  const dispatchPendingSteer = useCallback(
    async (entryId: string, entry: PendingSteerEntry) => {
      const sessionId = chats.activeSessionId;
      if (!gateway || !sessionId) return;
      const payloadImages: PromptImageInput[] | undefined =
        entry.stagedImages.length > 0
          ? entry.stagedImages.map((img) => ({ mimeType: img.mimeType, data: img.data, name: img.name }))
          : undefined;
      const intent: "prompt" | "steer" = live.transcript.isBusy ? "steer" : "prompt";
      try {
        await gateway.prompt(sessionId, entry.wireText, payloadImages, {
          autoTitle: isAutoTitleEnabled,
          intent,
        });
        setPendingSteers((prev) => {
          const match = prev.find((item) => item.id === entryId);
          if (match) clearStagedImagesList(match.stagedImages);
          return prev.filter((item) => item.id !== entryId);
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setPendingSteers((prev) =>
          prev.map((item) => (item.id === entryId ? { ...item, status: "pending", error: message } : item)),
        );
      }
    },
    [gateway, chats.activeSessionId, live.transcript.isBusy, isAutoTitleEnabled],
  );

  const editPendingSteer = useCallback(
    (entryId: string) => {
      if (isReadonly || live.isEnded) return;
      const outcome = pullPendingSteerToComposer({
        entryId,
        pendingSteers: pendingSteersRef.current,
        currentDraft: draftStore.getDraft(),
        currentImages: stagedImagesRef.current,
        transformPrompt,
        createEntryId: () => `pending-steer-${++nextPendingSteerIdRef.current}`,
        nowIso: new Date().toISOString(),
      });
      if (!outcome.found) return;
      pendingSteersRef.current = outcome.nextPendingSteers;
      stagedImagesRef.current = outcome.nextImages;
      setPendingSteers(outcome.nextPendingSteers);
      setStagedImages(outcome.nextImages);
      setImageError(null);
      draftStore.setDraft(outcome.nextDraft);
    },
    [isReadonly, live.isEnded, draftStore, transformPrompt],
  );

  const submitPendingSteer = useCallback(
    (entryId: string) => {
      if (live.transcript.status !== "ready") return;
      if (live.transcript.isBusy && hasPendingInteraction) return;
      const target = pendingSteersRef.current.find((item) => item.id === entryId);
      if (!target || target.status !== "pending") return;
      const nextEntry: PendingSteerEntry = { ...target, status: "submitting", error: null };
      setPendingSteers((prev) => prev.map((item) => (item.id === entryId ? nextEntry : item)));
      void dispatchPendingSteer(entryId, nextEntry);
    },
    [live.transcript.status, live.transcript.isBusy, hasPendingInteraction, dispatchPendingSteer],
  );

  const cancelPendingSteer = useCallback((entryId: string) => {
    setPendingSteers((prev) => {
      const target = prev.find((item) => item.id === entryId);
      if (!target || target.status !== "pending") return prev;
      clearStagedImagesList(target.stagedImages);
      return prev.filter((item) => item.id !== entryId);
    });
  }, []);

  // When an active turn finishes normally, automatically submit the next queued steering message.
  const prevBusyForQueueRef = useRef(live.transcript.isBusy);
  useEffect(() => {
    const nextQueued = shouldAutoSubmitQueuedSteer({
      wasBusy: prevBusyForQueueRef.current,
      isBusy: live.transcript.isBusy,
      status: live.transcript.status,
      lastStopReason: live.transcript.lastStopReason,
      isReadonly,
      isEnded: live.isEnded,
      pendingSteers: pendingSteersRef.current,
    });
    prevBusyForQueueRef.current = live.transcript.isBusy;
    if (nextQueued) {
      submitPendingSteer(nextQueued.id);
    }
  }, [
    live.transcript.isBusy,
    live.transcript.status,
    live.transcript.lastStopReason,
    isReadonly,
    live.isEnded,
    submitPendingSteer,
  ]);

  // One message per submit, even if Enter and a click arrive together.
  const isSubmitting = useRef(false);
  const sendDraft = async (text: string, images: readonly StagedImage[], rawDraft: string) => {
    if (!gateway) return;
    setSubmitError(null);
    const wireText = transformPrompt ? transformPrompt(text) : text;
    const payloadImages: PromptImageInput[] | undefined =
      images.length > 0
        ? images.map((img) => ({ mimeType: img.mimeType, data: img.data, name: img.name }))
        : undefined;
    if (chats.activeSessionId) {
      // Never start a second session for a chat that already has one.
      if (live.transcript.status !== "ready") {
        setSubmitError(`${agentLabel} is still connecting; try again in a moment.`);
        if (draftStore.getDraft().trim().length === 0 && rawDraft.length > 0) {
          draftStore.setDraft(rawDraft);
        }
        return;
      }
      if (live.transcript.isBusy && isSteeringSupported) {
        const entryId = `pending-steer-${++nextPendingSteerIdRef.current}`;
        const ownedImages = [...images];
        const currentDraft = draftStore.getDraft();
        const draftOutcome = resolvePostSendDraft({ currentDraft, rawDraft, trimmedText: text, accepted: true });
        if (draftOutcome.shouldUpdateDraft) {
          draftStore.setDraft(draftOutcome.nextDraft);
        }
        // Transfer staged image ownership into the queued steering item until submitted or cancelled.
        setStagedImages([]);
        setImageError(null);

        const entry: PendingSteerEntry = {
          id: entryId,
          rawText: text,
          wireText,
          stagedImages: ownedImages,
          at: new Date().toISOString(),
          status: "pending",
          error: null,
        };
        setPendingSteers((prev) => [...prev, entry]);
        return;
      }
      const intent: "prompt" | "steer" = live.transcript.isBusy ? "steer" : "prompt";
      const accepted = await live.send(wireText, payloadImages, { autoTitle: isAutoTitleEnabled, intent });
      const currentDraft = draftStore.getDraft();
      const draftOutcome = resolvePostSendDraft({ currentDraft, rawDraft, trimmedText: text, accepted });
      if (draftOutcome.shouldUpdateDraft) {
        draftStore.setDraft(draftOutcome.nextDraft);
      }
      if (accepted) {
        const next = applyDraftSendOutcome({ draft: currentDraft, stagedImages: images }, { accepted: true });
        setStagedImages(next.stagedImages);
        setImageError(null);
      }
      return;
    }
    const pendingTurn: PendingFirstTurn = {
      text: wireText,
      ...(images.length > 0
        ? {
            images: images.map((img) => ({
              id: img.id,
              mimeType: img.mimeType,
              byteSize: img.byteSize,
              name: img.name,
              data: img.data,
            })),
          }
        : {}),
      at: new Date().toISOString(),
    };
    const initialConfigOptions =
      Object.keys(probe.pendingConfigOptions).length > 0 ? probe.pendingConfigOptions : undefined;

    if (isLandingModeRef.current && stagedWorkspaceRef.current) {
      const target = stagedWorkspaceRef.current;
      const epoch = ++spinUpEpochRef.current;
      await executeDeferredLandingSpinUp({
        target,
        validateBeforeSpinUp: () => validateBeforeSpinUpRef.current?.() ?? null,
        startDeferredSession: () =>
          chats.startSession({
            withSpeckitTools,
            sandbox: sandboxLaunchOpt,
            launchOptions: resolvedLaunchOptions.values,
            ...(probe.pendingModeId ? { initialModeId: probe.pendingModeId } : {}),
            ...(initialConfigOptions ? { initialConfigOptions } : {}),
            deferActivation: true,
          }),
        sendInitialPrompt: (sessionId) =>
          gateway.prompt(sessionId, wireText, payloadImages, { autoTitle: isAutoTitleEnabled }),
        cleanupUnusedSession: async (sessionId) => {
          await gateway.deleteSession(sessionId);
        },
        isCancelled: () => !isLandingModeRef.current || spinUpEpochRef.current !== epoch,
        onSpinUpStart: () => {
          setIsLandingSpinningUp(true);
          setPendingFirstTurn(pendingTurn);
        },
        onSpinUpFailure: (errorMessage) => {
          setPendingFirstTurn(null);
          if (errorMessage) setSubmitError(errorMessage);
        },
        onSpinUpCommit: (session, commitTarget) => {
          const next = applyDraftSendOutcome({ draft: draftStore.getDraft(), stagedImages: images }, { accepted: true });
          draftStore.setDraft(next.draft);
          setStagedImages(next.stagedImages);
          setImageError(null);
          chats.activateSession(session.id, { announce: false });
          onSessionSyncedRef.current?.(session);
          onLandingSessionReadyRef.current?.(commitTarget, session.id);
        },
        onSpinUpFinally: () => {
          setIsLandingSpinningUp(false);
        },
      });
      return;
    }

    setPendingFirstTurn(pendingTurn);
    const session = await chats.startSession({
      withSpeckitTools,
      sandbox: sandboxLaunchOpt,
      launchOptions: resolvedLaunchOptions.values,
      ...(probe.pendingModeId ? { initialModeId: probe.pendingModeId } : {}),
      ...(initialConfigOptions ? { initialConfigOptions } : {}),
    });
    if (!session) {
      setPendingFirstTurn(null);
      return;
    }
    onSessionSyncedRef.current?.(session);
    try {
      // Clear only once accepted: after a reload the draft is either sent (in the transcript) or still here.
      await gateway.prompt(session.id, wireText, payloadImages, { autoTitle: isAutoTitleEnabled });
      const next = applyDraftSendOutcome({ draft: draftStore.getDraft(), stagedImages: images }, { accepted: true });
      draftStore.setDraft(next.draft);
      setStagedImages(next.stagedImages);
      setImageError(null);
    } catch (error) {
      setPendingFirstTurn(null);
      setSubmitError(error instanceof Error ? error.message : String(error));
    }
  };

  const sendDraftRef = useRef(sendDraft);
  sendDraftRef.current = sendDraft;
  const gatewayRef = useRef(gateway);
  gatewayRef.current = gateway;

  const submit = useCallback(
    async (overrideText?: string) => {
      const rawDraft = overrideText ?? draftStore.getDraft();
      const text = rawDraft.trim();
      const images = stagedImagesRef.current;
      if ((!text && images.length === 0) || !gatewayRef.current || isSubmitting.current) return;
      if (isLandingModeRef.current && !stagedWorkspaceRef.current) return;
      if (images.length > 0 && !visionRef.current.isSupported) return;
      isSubmitting.current = true;
      try {
        await sendDraftRef.current(text, images, rawDraft);
      } finally {
        isSubmitting.current = false;
      }
    },
    [draftStore],
  );

  const hasGatewayContact = chats.hasLoadedAgents || chats.agents.length > 0;
  const error = submitError ?? live.actionError ?? (hasGatewayContact ? chats.gatewayError : null);
  const isOffline = Boolean(chats.gatewayError && !hasGatewayContact);

  const { clearActionError } = live;
  const { clearGatewayError } = chats;
  const dismissError = useCallback(() => {
    setSubmitError(null);
    clearActionError();
    clearGatewayError();
  }, [clearActionError, clearGatewayError]);

  const sessionList: SessionListProps = {
    sessions: chats.sessions,
    activeSessionId: chats.activeSessionId,
    isReadonly,
    seenAt: chats.seenAt,
    onOpen: (id) => {
      if (id !== chats.activeSessionId) {
        clearStagedImages();
        clearPendingSteers();
        setPendingFirstTurn(null);
      }
      chats.setActiveSessionId(id);
    },
    onEnd: (id) => void chats.endSession(id),
    onRename: (id, title) => void chats.renameSession(id, title),
    onRegenerateTitle: (id) => void chats.regenerateSessionTitle(id),
    regeneratingSessionIds: chats.regeneratingSessionIds,
    onSetArchived: (id, isArchived) => void chats.setSessionArchived(id, isArchived),
    onDelete: (id, discard) => {
      if (id === chats.activeSessionId) {
        clearStagedImages();
        clearPendingSteers();
      }
      return chats.deleteSession(id, null, { discard });
    },
  };

  const isUpdatingActiveModel =
    Boolean(chats.activeSessionId) &&
    Array.from(live.updatingControlKeys).some((key) => {
      const opt = live.transcript.configOptions.find((o) => o.id === key);
      return opt?.category === "model" || key === "model";
    });

  const harnessActionsRef = useRef({
    onAgentChange: (id: string) => {
      if (id === activeAgentId) return;
      void replaceUnusedSession(() => chats.setAgentId(id));
    },
    onSetMode: (modeId: string) => {
      if (chats.activeSessionId) {
        if (activeAgentId) saveHarnessModePref(localStorage, activeAgentId, modeId);
        void live.setMode(modeId);
      } else {
        probe.setPendingMode(modeId);
      }
    },
    onSetConfig: (configId: string, value: string | boolean) => {
      if (chats.activeSessionId) {
        if (activeAgentId) saveHarnessConfigPref(localStorage, activeAgentId, configId, value);
        void live.setConfigOption(configId, value);
      } else {
        probe.setPendingConfig(configId, value);
      }
    },
    onSpeckitToolsChange: (value: boolean) => void replaceUnusedSession(() => setWithSpeckitTools(value)),
    onLaunchOptionChange: (optionId: string, value: boolean) => {
      if (!activeAgent) return;
      const targetAgentId = activeAgent.id;
      void replaceUnusedSession(() => {
        setLaunchOptionsByAgent((prev) => {
          const next = updateHarnessLaunchOption(prev, targetAgentId, optionId, value);
          writeSavedLaunchOptions(localStorage, next);
          return next;
        });
      });
    },
    onSandboxToggle: (enabled: boolean) => void replaceUnusedSession(() => setSandboxOverride(enabled)),
    onSandboxModeChange: (mode: SandboxMode) => void replaceUnusedSession(() => setSandboxModeOverride(mode)),
  });
  harnessActionsRef.current = {
    onAgentChange: (id: string) => {
      if (id === activeAgentId) return;
      void replaceUnusedSession(() => chats.setAgentId(id));
    },
    onSetMode: (modeId: string) => {
      if (chats.activeSessionId) {
        if (activeAgentId) saveHarnessModePref(localStorage, activeAgentId, modeId);
        void live.setMode(modeId);
      } else {
        probe.setPendingMode(modeId);
      }
    },
    onSetConfig: (configId: string, value: string | boolean) => {
      if (chats.activeSessionId) {
        if (activeAgentId) saveHarnessConfigPref(localStorage, activeAgentId, configId, value);
        void live.setConfigOption(configId, value);
      } else {
        probe.setPendingConfig(configId, value);
      }
    },
    onSpeckitToolsChange: (value: boolean) => void replaceUnusedSession(() => setWithSpeckitTools(value)),
    onLaunchOptionChange: (optionId: string, value: boolean) => {
      if (!activeAgent) return;
      const targetAgentId = activeAgent.id;
      void replaceUnusedSession(() => {
        setLaunchOptionsByAgent((prev) => {
          const next = updateHarnessLaunchOption(prev, targetAgentId, optionId, value);
          writeSavedLaunchOptions(localStorage, next);
          return next;
        });
      });
    },
    onSandboxToggle: (enabled: boolean) => void replaceUnusedSession(() => setSandboxOverride(enabled)),
    onSandboxModeChange: (mode: SandboxMode) => void replaceUnusedSession(() => setSandboxModeOverride(mode)),
  };

  const stableHarnessCallbacks = useMemo(
    () => ({
      onAgentChange: (id: string) => harnessActionsRef.current.onAgentChange(id),
      onSetMode: (modeId: string) => harnessActionsRef.current.onSetMode(modeId),
      onSetConfig: (configId: string, value: string | boolean) =>
        harnessActionsRef.current.onSetConfig(configId, value),
      onSpeckitToolsChange: (value: boolean) => harnessActionsRef.current.onSpeckitToolsChange(value),
      onLaunchOptionChange: (optionId: string, value: boolean) =>
        harnessActionsRef.current.onLaunchOptionChange(optionId, value),
      onSandboxToggle: (enabled: boolean) => harnessActionsRef.current.onSandboxToggle(enabled),
      onSandboxModeChange: (mode: SandboxMode) => harnessActionsRef.current.onSandboxModeChange(mode),
    }),
    [],
  );

  const canSwitchAgent = !hasUserMessages && !live.transcript.isBusy;
  const steerItems = useMemo(() => buildComposerSteerItems(pendingSteers), [pendingSteers]);
  const steering: ComposerSteering = useMemo(
    () => ({
      isSupported: isSteeringSupported,
      isBlockedByInteraction: hasPendingInteraction,
      items: steerItems,
      onEditItem: editPendingSteer,
      onSubmitItem: submitPendingSteer,
      onCancelItem: cancelPendingSteer,
    }),
    [
      isSteeringSupported,
      hasPendingInteraction,
      steerItems,
      editPendingSteer,
      submitPendingSteer,
      cancelPendingSteer,
    ],
  );
  const effectiveModes = chats.activeSessionId ? live.transcript.modes : probe.modes;
  const isLoadingControls = chats.activeSessionId
    ? (live.transcript.status === "starting" || live.isLoadingHistory) &&
      !live.transcript.modes &&
      live.transcript.configOptions.length === 0
    : probe.isLoading;
  const isLoadingDependentControls = chats.activeSessionId
    ? isUpdatingActiveModel
    : probe.isLoadingDependentControls;
  const loadingControlKeys = chats.activeSessionId ? live.updatingControlKeys : undefined;
  const speckitToolsValue = chats.activeSession?.hasSpeckitTools ?? withSpeckitTools;

  const harness: ComposerHarness = useMemo(
    () => ({
      agents: chats.agents,
      hasLoadedAgents: chats.hasLoadedAgents,
      agentId: activeAgentId,
      canSwitchAgent,
      onAgentChange: stableHarnessCallbacks.onAgentChange,
      modes: effectiveModes,
      configOptions: effectiveConfigOptions,
      isLoadingControls,
      isLoadingDependentControls,
      loadingControlKeys,
      usage: live.transcript.usage,
      onSetMode: stableHarnessCallbacks.onSetMode,
      onSetConfig: stableHarnessCallbacks.onSetConfig,
      speckitTools: {
        value: speckitToolsValue,
        isAvailable: chats.hasSpeckitTools,
        isLocked: hasUserMessages,
        onChange: stableHarnessCallbacks.onSpeckitToolsChange,
      },
      ...(activeAgent && resolvedLaunchOptions.items.length > 0
        ? {
            launchOptions: {
              agentLabel: activeAgent.label,
              items: resolvedLaunchOptions.items,
              isLocked: hasUserMessages,
              onChange: stableHarnessCallbacks.onLaunchOptionChange,
            },
          }
        : {}),
      sandbox: {
        state: sandboxState,
        onToggle: stableHarnessCallbacks.onSandboxToggle,
        onModeChange: stableHarnessCallbacks.onSandboxModeChange,
      },
      steering,
    }),
    [
      chats.agents,
      chats.hasLoadedAgents,
      activeAgentId,
      canSwitchAgent,
      stableHarnessCallbacks,
      effectiveModes,
      effectiveConfigOptions,
      isLoadingControls,
      isLoadingDependentControls,
      loadingControlKeys,
      live.transcript.usage,
      speckitToolsValue,
      chats.hasSpeckitTools,
      hasUserMessages,
      activeAgent,
      resolvedLaunchOptions.items,
      sandboxState,
      steering,
    ],
  );

  const onAddFilesCallback = useCallback((files: readonly File[]) => void addFiles(files), [addFiles]);
  const attachments: ComposerAttachments = useMemo(
    () => ({
      images: stagedImages,
      error: imageError,
      vision,
      onAddFiles: onAddFilesCallback,
      onRemoveImage: removeImage,
    }),
    [stagedImages, imageError, vision, onAddFilesCallback, removeImage],
  );

  const activeSessionProjectId = chats.activeSession?.projectId;
  const activeSessionCwd = chats.activeSession?.cwd;
  const activeSessionSandboxMode = chats.activeSession?.sandbox?.mode;
  const executionContext = useMemo<ToolExecutionContext | undefined>(
    () =>
      activeSessionProjectId !== undefined ||
      activeSessionCwd !== undefined ||
      activeSessionSandboxMode !== undefined
        ? {
            projectId: activeSessionProjectId,
            cwd: activeSessionCwd,
            sandboxMode: activeSessionSandboxMode,
          }
        : undefined,
    [activeSessionProjectId, activeSessionCwd, activeSessionSandboxMode],
  );

  return {
    chats,
    live,
    draftStore,
    get draft() {
      return draftStore.getDraft();
    },
    getDraft,
    setDraft,
    applySlashCommand,
    executionContext,
    agentLabel,
    hasUserMessages,
    hasConversation,
    isConnecting,
    isLandingSpinningUp,
    pendingFirstTurn,
    error,
    isOffline,
    /** The open session has no running agent: why, for the banner above the composer. */
    sessionBanner:
      replacingSessionId !== null && replacingSessionId === chats.activeSessionId
        ? null
        : sessionBannerOf(
            live,
            chats.activeSession?.reopen,
            live.transcript.endReason ?? chats.activeSession?.endReason,
            isReadonly,
          ),
    isDisabled: isReadonly || live.isEnded || live.openBlock !== null || (!chats.activeSessionId && !chats.agentId),
    sessionList,
    harness,
    attachments,
    submit,
    startNewChat,
    dismissError,
  };
}

export type AgentChatController = ReturnType<typeof useAgentChat>;

/** Which banner explains a session without a running agent; null while it runs. */
function sessionBannerOf(
  live: { isEnded: boolean; openBlock: "needs-write" | "cannot-reopen" | null; reopen: () => void },
  reopenMode: "replay" | "resume" | "none" | undefined,
  endReason: EndReason | null | undefined,
  isReadonly: boolean,
): { kind: SessionBannerKind; onReopen?: () => void } | null {
  const kind = sessionBannerKindFor({
    isEnded: live.isEnded,
    openBlock: live.openBlock,
    reopenMode,
    endReason,
    isReadonly,
  });
  if (!kind) return null;
  return kind === "ended" || kind === "idle-evicted" ? { kind, onReopen: live.reopen } : { kind };
}

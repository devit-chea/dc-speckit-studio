import { Badge } from "@astryxdesign/core/Badge";
import { ChatComposer, ChatComposerInput, ChatSendButton, type ChatComposerTrigger } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { createStaticSource } from "@astryxdesign/core/Typeahead";
import { VStack } from "@astryxdesign/core/VStack";
import { ImagePlus } from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  ALLOWED_IMAGE_ACCEPT,
  deriveComposerControls,
  shouldCancelTurnOnEscape,
  type ComposerCommand,
  type ComposerDraftStore,
  type ComposerSessionStatus,
} from "../core/index.js";
import { ComposerFooterControls, type FooterControl } from "./composer-footer-controls.js";
import { ComposerImageDrawer } from "./composer-image-drawer.js";
import { ComposerSteeringDrawer } from "./composer-steering-drawer.js";
import { ComposerWorkingStopButton } from "./composer-working-stop-button.js";
import type { AgentComposerProps, ComposerInputHandle, ComposerLabels, ComposerMention } from "./types.js";
import { useComposerDraftValue } from "./use-composer-draft-value.js";

/** Structural width of a row in the "/" command and "@" mention menus. */
const COMMAND_ROW_WIDTH = 440;
const COMPACT_MENU_ROW_WIDTH = 280;
const EMPTY_COMMANDS: readonly ComposerCommand[] = [];
const EMPTY_MENTIONS: readonly ComposerMention[] = [];
const EMPTY_EXTRA_TRIGGERS: readonly ChatComposerTrigger[] = [];

function deduplicateCommands(commands: readonly ComposerCommand[]): ComposerCommand[] {
  const unique = new Map<string, ComposerCommand>();
  for (const command of commands) {
    if (!unique.has(command.name)) {
      unique.set(command.name, command);
    }
  }
  return [...unique.values()];
}

function statusText(
  status: ComposerSessionStatus | null,
  isBusy: boolean,
  isWorking: boolean,
  isWaitingForInteraction = false,
  activeSubagentsCount = 0,
): string {
  if (isWorking) return "Connecting…";
  if (status === null) return "Not started";
  if (status === "failed") return "Failed";
  if (status === "closed") return "Closed";
  if (status !== "ready") return "Not connected";
  if (isBusy && isWaitingForInteraction) return "Waiting for response";
  if (isBusy) {
    return activeSubagentsCount > 0
      ? `Working · ${activeSubagentsCount} ${activeSubagentsCount === 1 ? "subagent" : "subagents"}`
      : "Working";
  }
  if (activeSubagentsCount > 0) {
    return `${activeSubagentsCount} ${activeSubagentsCount === 1 ? "subagent" : "subagents"} working`;
  }
  return "Ready";
}

function statusVariant(status: ComposerSessionStatus | null, isBusy: boolean, isWorking: boolean) {
  if (isWorking || isBusy) return "warning" as const;
  if (status === "failed") return "error" as const;
  return status === "ready" ? ("success" as const) : ("neutral" as const);
}

export const AgentComposer = memo(function AgentComposer(props: AgentComposerProps) {
  const { runtime, labels } = props;
  const internalInputHandleRef = useRef<ComposerInputHandle | null>(null);
  const inputHandleRef = props.inputHandleRef ?? internalInputHandleRef;

  const footerControls = useMemo<FooterControl[]>(() => {
    const { selects, toggles } = deriveComposerControls(runtime.modes, runtime.configOptions);
    return [
      ...selects.map((c) => ({ ...c, kind: "select" as const })),
      ...toggles.map((c) => ({ ...c, kind: "toggle" as const })),
    ].sort((a, b) => a.order - b.order);
  }, [runtime.modes, runtime.configOptions]);

  const rawCommands = props.commands ?? EMPTY_COMMANDS;
  const commands = useMemo(() => deduplicateCommands(rawCommands), [rawCommands]);
  const menuRowWidth = props.isCompact ? COMPACT_MENU_ROW_WIDTH : COMMAND_ROW_WIDTH;
  const commandMenuLabel = props.commandTrigger?.menuLabel ?? "Commands";
  const commandEmptyText = props.commandTrigger?.emptySearchText ?? "No matching commands";

  const slashTrigger = useMemo<ChatComposerTrigger | null>(() => {
    if (commands.length === 0) return null;
    return {
      character: "/",
      menuLabel: commandMenuLabel,
      searchSource: createStaticSource(
        commands.map((c) => ({ id: c.name, label: `/${c.name}`, auxiliaryData: c.description })),
      ),
      renderItem: (item) => (
        <VStack gap={0.5} width={menuRowWidth}>
          <Text weight="semibold" maxLines={1}>
            {item.label}
          </Text>
          <Text type="supporting" color="secondary" maxLines={2} hasTruncateTooltip={false}>
            {String(item.auxiliaryData ?? "")}
          </Text>
        </VStack>
      ),
      onSelect: (item) => `/${item.id} `,
      emptySearchText: commandEmptyText,
    };
  }, [commands, commandMenuLabel, commandEmptyText, menuRowWidth]);

  const mentions = props.mentions ?? EMPTY_MENTIONS;
  const mentionMenuLabel = props.mentionTrigger?.menuLabel ?? "References";
  const mentionEmptyText = props.mentionTrigger?.emptySearchText ?? "No matching items";

  const mentionTrigger = useMemo<ChatComposerTrigger | null>(() => {
    if (mentions.length === 0) return null;
    const byValue = new Map<string, ComposerMention>();
    const items = mentions.map((m) => {
      const tokenValue = m.value ?? `@${m.id}`;
      byValue.set(tokenValue, m);
      return {
        id: m.id,
        label: m.label,
        auxiliaryData: m,
      };
    });
    const toToken = (mention: ComposerMention) => ({
      value: mention.value ?? `@${mention.id}`,
      label: `@${mention.label}`,
      variant: mention.chipVariant ?? ("blue" as const),
      ...(mention.icon ? { icon: mention.icon } : {}),
    });
    return {
      character: "@",
      menuLabel: mentionMenuLabel,
      searchSource: createStaticSource(items, {
        keywords: (item) => {
          const m = item.auxiliaryData;
          return [m.id, m.subtitle ?? "", ...(m.keywords ?? [])];
        },
      }),
      renderItem: (item) => {
        const mention = item.auxiliaryData as ComposerMention;
        return (
          <HStack gap={2} align="center" width={menuRowWidth}>
            {mention.icon ?? null}
            <StackItem size="fill">
              <VStack gap={0.5}>
                <HStack justify="between" align="center" gap={1.5}>
                  <Text weight="semibold" maxLines={1}>
                    {mention.label}
                  </Text>
                  {mention.badge ? (
                    <Badge label={mention.badge.label} variant={mention.badge.variant ?? "neutral"} />
                  ) : null}
                </HStack>
                {mention.subtitle ? (
                  <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip={false}>
                    {mention.subtitle}
                  </Text>
                ) : null}
              </VStack>
            </StackItem>
          </HStack>
        );
      },
      onSelect: (item) => toToken(item.auxiliaryData as ComposerMention),
      deserialize: (raw) => {
        const mention = byValue.get(raw);
        return mention ? toToken(mention) : null;
      },
      emptySearchText: mentionEmptyText,
    };
  }, [mentions, mentionMenuLabel, mentionEmptyText, menuRowWidth]);

  const extraTriggers = props.extraTriggers ?? EMPTY_EXTRA_TRIGGERS;
  const triggers = useMemo(() => {
    const list: ChatComposerTrigger[] = [];
    if (slashTrigger) list.push(slashTrigger);
    if (mentionTrigger) list.push(mentionTrigger);
    if (extraTriggers.length > 0) list.push(...extraTriggers);
    return list;
  }, [slashTrigger, mentionTrigger, extraTriggers]);

  // Esc stops a running turn or active subagents unless an open popup/menu/dialog handles it first.
  const { isBusy, onStop } = props;
  const activeSubagentsCount = props.activeSubagentsCount ?? 0;
  const hasActiveSubagents = activeSubagentsCount > 0;
  useEffect(() => {
    if (!isBusy && !hasActiveSubagents) return;
    const onKey = (event: KeyboardEvent) => {
      if (shouldCancelTurnOnEscape(event)) onStop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isBusy, hasActiveSubagents, onStop]);

  const isSettingsDisabled = props.isDisabled || props.isStarting || (props.status !== null && props.status !== "ready");
  const stagedImages = props.attachments?.images ?? [];
  const hasStagedImages = stagedImages.length > 0;
  const vision = props.attachments?.vision;
  const isVisionSupported = vision ? vision.isSupported : true;
  const visionReason = vision?.reason ?? null;
  const isSteeringSupported = Boolean(runtime.steering?.isSupported);
  const isSteerBlockedByInteraction = Boolean(
    props.isBusy && isSteeringSupported && runtime.steering?.isBlockedByInteraction,
  );
  const canAuthorSteer = Boolean(props.isBusy && isSteeringSupported);
  const isComposerInactive = props.isDisabled || props.isStarting || (props.isBusy && !canAuthorSteer);
  const isAttachButtonDisabled = isComposerInactive || !isVisionSupported;
  const hasIncompatibleImages = hasStagedImages && !isVisionSupported;
  const canSendBase =
    !props.isDisabled &&
    !props.isSubmitDisabled &&
    !props.isStarting &&
    (!props.isBusy || canAuthorSteer) &&
    !hasIncompatibleImages;
  const isWorking = props.isStarting || props.status === "starting";

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dropZoneRef = useRef<HTMLElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragActive, setIsDragActive] = useState(false);

  const onAddFilesRef = useRef(props.attachments?.onAddFiles);
  onAddFilesRef.current = props.attachments?.onAddFiles;
  const isComposerInactiveRef = useRef(isComposerInactive);
  isComposerInactiveRef.current = isComposerInactive;
  const isVisionSupportedRef = useRef(isVisionSupported);
  isVisionSupportedRef.current = isVisionSupported;

  useEffect(() => {
    const node = dropZoneRef.current;
    if (!node) return;
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      if (!isComposerInactiveRef.current && isVisionSupportedRef.current) setIsDragActive(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = isComposerInactiveRef.current ? "none" : "copy";
      }
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragActive(false);
    };
    const onDropCapture = (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragActive(false);
      if (!isComposerInactiveRef.current) onAddFilesRef.current?.(files);
    };
    node.addEventListener("dragenter", onDragEnter);
    node.addEventListener("dragover", onDragOver);
    node.addEventListener("dragleave", onDragLeave);
    node.addEventListener("drop", onDropCapture, { capture: true });
    return () => {
      node.removeEventListener("dragenter", onDragEnter);
      node.removeEventListener("dragover", onDragOver);
      node.removeEventListener("dragleave", onDragLeave);
      node.removeEventListener("drop", onDropCapture, { capture: true });
    };
  }, []);

  const hasNoConfiguredAgents =
    runtime.hasLoadedAgents === true && runtime.agents.length === 0 && !runtime.agentId && props.status === null;

  const composerStatus = useMemo(
    () =>
      hasIncompatibleImages
        ? {
            type: "warning" as const,
            message: `${visionReason ?? "This session does not support images."} Remove staged images or switch to a vision-capable agent or model to send.`,
          }
        : props.attachments?.error
          ? { type: "error" as const, message: props.attachments.error }
          : isSteerBlockedByInteraction
            ? {
                type: "warning" as const,
                message:
                  labels?.steeringBlockedStatus ??
                  "Waiting for permission or question — queued steering messages can be submitted once answered.",
              }
            : hasNoConfiguredAgents
              ? {
                  type: "warning" as const,
                  message: labels?.emptyAgentsStatus ?? "No agents configured.",
                }
              : props.statusBanner,
    [
      hasIncompatibleImages,
      visionReason,
      props.attachments?.error,
      isSteerBlockedByInteraction,
      hasNoConfiguredAgents,
      labels?.steeringBlockedStatus,
      labels?.emptyAgentsStatus,
      props.statusBanner,
    ],
  );

  const attachLabel = labels?.attachLabel ?? "Attach images";
  const attachTooltip = !isVisionSupported && visionReason ? visionReason : (labels?.attachTooltip ?? attachLabel);

  const onEditSteerItem = runtime.steering?.onEditItem;
  const handleEditSteerItem = useCallback(
    (id: string) => {
      onEditSteerItem?.(id);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          const editable = dropZoneRef.current?.querySelector<HTMLElement>('[contenteditable="true"]');
          if (!editable) return;
          editable.focus();
          const selection = typeof window !== "undefined" ? window.getSelection?.() : null;
          if (selection && typeof document !== "undefined") {
            const range = document.createRange();
            range.selectNodeContents(editable);
            range.collapse(false);
            selection.removeAllRanges();
            selection.addRange(range);
          }
        });
      }
    },
    [onEditSteerItem],
  );

  const steeringItems = runtime.steering?.items ?? [];
  const steeringDrawer = useMemo(
    () =>
      steeringItems.length > 0 ? (
        <ComposerSteeringDrawer
          items={steeringItems}
          isBlockedByInteraction={isSteerBlockedByInteraction}
          isDisabled={props.isDisabled}
          onEditItem={onEditSteerItem ? handleEditSteerItem : undefined}
          onSubmitItem={runtime.steering?.onSubmitItem}
          onCancelItem={runtime.steering?.onCancelItem}
        />
      ) : null,
    [
      steeringItems,
      isSteerBlockedByInteraction,
      props.isDisabled,
      onEditSteerItem,
      handleEditSteerItem,
      runtime.steering?.onSubmitItem,
      runtime.steering?.onCancelItem,
    ],
  );

  const imageDrawer = useMemo(
    () =>
      hasStagedImages && props.attachments ? (
        <ComposerImageDrawer
          images={stagedImages}
          isDisabled={isComposerInactive}
          onRemove={props.attachments.onRemoveImage}
        />
      ) : null,
    [hasStagedImages, props.attachments, stagedImages, isComposerInactive],
  );

  const composerDrawer = useMemo(() => {
    const sections: Array<{ key: string; node: ReactNode }> = [];
    if (props.drawer) sections.push({ key: "drawer", node: props.drawer });
    if (steeringDrawer) sections.push({ key: "steering", node: steeringDrawer });
    if (imageDrawer) sections.push({ key: "images", node: imageDrawer });
    if (props.trailingDrawer) sections.push({ key: "trailing", node: props.trailingDrawer });
    if (sections.length === 0) return undefined;
    if (sections.length === 1) return sections[0]!.node;
    return (
      <VStack gap={1.5} width="100%">
        {sections.map((section) => (
          <Fragment key={section.key}>{section.node}</Fragment>
        ))}
      </VStack>
    );
  }, [props.drawer, steeringDrawer, imageDrawer, props.trailingDrawer]);

  const headerActions = useMemo(
    () =>
      props.attachments ? (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_IMAGE_ACCEPT}
            multiple
            hidden
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length > 0 && !isAttachButtonDisabled) onAddFilesRef.current?.(files);
            }}
          />
          <IconButton
            icon={<Icon icon={ImagePlus} size="sm" />}
            label={attachLabel}
            tooltip={attachTooltip}
            size="sm"
            variant="ghost"
            isDisabled={isAttachButtonDisabled}
            onClick={() => fileInputRef.current?.click()}
          />
        </>
      ) : undefined,
    [props.attachments, isAttachButtonDisabled, attachLabel, attachTooltip],
  );

  const footerActions = useMemo(
    () => (
      <ComposerFooterControls
        runtime={runtime}
        footerControls={footerControls}
        isSettingsDisabled={isSettingsDisabled}
        isWorking={isWorking || props.isBusy || hasActiveSubagents}
        optionsMenu={props.optionsMenu}
        renderAgentIcon={props.renderAgentIcon}
        labels={labels}
        leadingActions={props.footerLeadingActions}
        trailingActions={props.footerTrailingActions}
      />
    ),
    [
      runtime,
      footerControls,
      isSettingsDisabled,
      isWorking,
      props.isBusy,
      hasActiveSubagents,
      props.optionsMenu,
      props.renderAgentIcon,
      labels,
      props.footerLeadingActions,
      props.footerTrailingActions,
    ],
  );

  const headerContext = useMemo(() => {
    const label = statusText(props.status, props.isBusy, isWorking, isSteerBlockedByInteraction, activeSubagentsCount);
    return (
      <HStack gap={1.5} align="center" wrap="wrap">
        <StatusDot
          variant={statusVariant(props.status, props.isBusy || hasActiveSubagents, isWorking)}
          label={label}
          isPulsing={props.isBusy || hasActiveSubagents || isWorking}
        />
        <Text type="supporting" color="secondary">
          {props.agentLabel} · {label}
        </Text>
        {props.headerMeta}
      </HStack>
    );
  }, [
    props.status,
    props.isBusy,
    activeSubagentsCount,
    hasActiveSubagents,
    isWorking,
    isSteerBlockedByInteraction,
    props.agentLabel,
    props.headerMeta,
  ]);

  const placeholder = resolvePlaceholder({
    agentLabel: props.agentLabel,
    isBusy: props.isBusy,
    isSteeringSupported,
    isCompact: Boolean(props.isCompact),
    hasCommands: commands.length > 0,
    hasMentions: mentions.length > 0,
    labels,
  });

  const handleFiles = useCallback((files: readonly File[]) => {
    if (!isComposerInactiveRef.current && files.length > 0) onAddFilesRef.current?.(files);
  }, []);

  const inputLabel = labels?.inputLabel ?? `Message ${props.agentLabel}`;

  return (
    <VStack
      ref={dropZoneRef}
      {...(props.containerDataAttributes as Record<string, string | undefined>)}
      data-drop-active={isDragActive ? "true" : undefined}
      className={isDragActive ? "acu-composer-drop-active" : undefined}
    >
      {props.draftStore ? (
        <StoreBoundChatComposer
          draftStore={props.draftStore}
          onSubmit={props.onSubmit}
          onStop={props.onStop}
          onBeforeSubmit={props.onBeforeSubmit}
          inputHandleRef={inputHandleRef}
          isDisabled={props.isDisabled}
          isBusy={props.isBusy}
          activeSubagentsCount={activeSubagentsCount}
          isSteeringSupported={isSteeringSupported}
          canSendBase={canSendBase}
          hasStagedImages={hasStagedImages}
          elevation={props.elevation ?? "low"}
          composerStatus={composerStatus}
          composerDrawer={composerDrawer}
          headerActions={headerActions}
          footerActions={footerActions}
          headerContext={headerContext}
          triggers={triggers}
          placeholder={placeholder}
          label={inputLabel}
          labels={labels}
          onFiles={handleFiles}
        />
      ) : (
        <ControlledChatComposer
          value={props.value ?? ""}
          onChange={props.onChange}
          onSubmit={props.onSubmit}
          onStop={props.onStop}
          onBeforeSubmit={props.onBeforeSubmit}
          inputHandleRef={inputHandleRef}
          isDisabled={props.isDisabled}
          isBusy={props.isBusy}
          activeSubagentsCount={activeSubagentsCount}
          isSteeringSupported={isSteeringSupported}
          canSendBase={canSendBase}
          hasStagedImages={hasStagedImages}
          elevation={props.elevation ?? "low"}
          composerStatus={composerStatus}
          composerDrawer={composerDrawer}
          headerActions={headerActions}
          footerActions={footerActions}
          headerContext={headerContext}
          triggers={triggers}
          placeholder={placeholder}
          label={inputLabel}
          labels={labels}
          onFiles={handleFiles}
        />
      )}
    </VStack>
  );
});

function resolvePlaceholder(input: {
  agentLabel: string;
  isBusy: boolean;
  isSteeringSupported: boolean;
  isCompact: boolean;
  hasCommands: boolean;
  hasMentions: boolean;
  labels?: ComposerLabels;
}): string {
  const { agentLabel, isBusy, isSteeringSupported, isCompact, hasCommands, hasMentions, labels } = input;
  if (isBusy && isSteeringSupported) {
    if (isCompact) return labels?.compactSteeringPlaceholder ?? "Queue steering message…";
    return (
      labels?.steeringPlaceholder ??
      `Queue a steering message while ${agentLabel} works — Enter to queue, Esc to stop`
    );
  }
  if (isCompact) {
    if (labels?.compactPlaceholder) return labels.compactPlaceholder;
    if (hasCommands && hasMentions) return `Ask ${agentLabel} (/ commands, @ mentions)`;
    if (hasCommands) return `Ask ${agentLabel} (/ for commands)`;
    if (hasMentions) return `Ask ${agentLabel} (@ for mentions)`;
    return `Ask ${agentLabel}`;
  }
  if (labels?.placeholder) return labels.placeholder;
  if (hasCommands && hasMentions) return `Message ${agentLabel} — / for commands, @ for mentions`;
  if (hasCommands) return `Message ${agentLabel} — type / for commands`;
  if (hasMentions) return `Message ${agentLabel} — type @ for mentions`;
  return `Message ${agentLabel}`;
}

interface ChatComposerFrameProps {
  value: string;
  onChange?: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onBeforeSubmit?: () => void;
  inputHandleRef?: RefObject<ComposerInputHandle | null>;
  isDisabled: boolean;
  isBusy: boolean;
  activeSubagentsCount: number;
  isSteeringSupported: boolean;
  canSendBase: boolean;
  hasStagedImages: boolean;
  elevation: "none" | "low";
  composerStatus?: { type: "warning" | "error"; message: string };
  composerDrawer?: ReactNode;
  headerActions?: ReactNode;
  footerActions: ReactNode;
  headerContext: ReactNode;
  triggers: ChatComposerTrigger[];
  placeholder: string;
  label: string;
  labels?: ComposerLabels;
  onFiles: (files: readonly File[]) => void;
}

/** Subscribes solely to `draftStore` so typing never re-renders `AgentComposer` or `ComposerFooterControls`. */
function StoreBoundChatComposer(
  props: Omit<ChatComposerFrameProps, "value" | "onChange"> & { draftStore: ComposerDraftStore },
) {
  const { draftStore, ...rest } = props;
  const value = useComposerDraftValue(draftStore);
  return <ControlledChatComposer {...rest} value={value} onChange={draftStore.setDraft} />;
}

function ControlledChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  onBeforeSubmit,
  inputHandleRef,
  isDisabled,
  isBusy,
  activeSubagentsCount,
  isSteeringSupported,
  canSendBase,
  hasStagedImages,
  elevation,
  composerStatus,
  composerDrawer,
  headerActions,
  footerActions,
  headerContext,
  triggers,
  placeholder,
  label,
  labels,
  onFiles,
}: ChatComposerFrameProps) {
  const canSend = canSendBase && (value.trim().length > 0 || hasStagedImages);
  const hasActiveSubagents = activeSubagentsCount > 0;
  const showDualSteerControls = isBusy && isSteeringSupported;
  const showSubagentDualControls = !isBusy && hasActiveSubagents && canSend;
  const showPrimaryStopRing = (isBusy && !showDualSteerControls) || (!isBusy && hasActiveSubagents && !canSend);
  const stopLabel =
    !isBusy && hasActiveSubagents
      ? (labels?.stopSubagentsLabel ?? "Stop active subagents")
      : (labels?.stopAgentLabel ?? "Stop the agent");
  const stopTooltip =
    !isBusy && hasActiveSubagents
      ? (labels?.stopSubagentsTooltip ?? "Stop active subagents (Esc)")
      : (labels?.stopAgentTooltip ?? "Stop (Esc)");
  const steerTooltip = labels?.steerSendTooltip ?? "Add to steering queue (Enter)";
  const submitWithLifecycle = () => {
    if (!canSend) return;
    onBeforeSubmit?.();
    onSubmit();
  };

  return (
    <ChatComposer
      value={value}
      onChange={onChange}
      onSubmit={submitWithLifecycle}
      isDisabled={isDisabled}
      isStopShown={showPrimaryStopRing}
      onStop={onStop}
      density="balanced"
      elevation={elevation}
      status={composerStatus}
      statusPosition="top"
      drawer={composerDrawer}
      headerActions={headerActions}
      sendActions={
        showDualSteerControls || showSubagentDualControls ? (
          <ComposerWorkingStopButton onStop={onStop} label={stopLabel} tooltip={stopTooltip} />
        ) : undefined
      }
      sendButton={
        showDualSteerControls ? (
          <Tooltip content={steerTooltip}>
            <ChatSendButton data-steer-send="true" isDisabled={!canSend} onSend={submitWithLifecycle} />
          </Tooltip>
        ) : showPrimaryStopRing ? (
          <ComposerWorkingStopButton onStop={onStop} label={stopLabel} tooltip={stopTooltip} />
        ) : (
          <ChatSendButton isDisabled={!canSend} onSend={submitWithLifecycle} />
        )
      }
      input={
        <ChatComposerInput
          handleRef={inputHandleRef}
          triggers={triggers}
          // Disable default pasteAsToken to prevent HoverCard portals inside contentEditable
          // from causing unmount crashes and duplicated serialization text on large pastes.
          pasteAsToken={false}
          onFiles={onFiles}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              if (!canSend) {
                event.preventDefault();
                return;
              }
              if (value.trim().length === 0 && hasStagedImages) {
                event.preventDefault();
                submitWithLifecycle();
              }
            }
          }}
          placeholder={placeholder}
          label={label}
        />
      }
      footerActions={footerActions}
      headerContext={headerContext}
    />
  );
}

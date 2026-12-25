import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import {
  AgentComposer as GenericAgentComposer,
  ComposerOptionsMenuContent,
  shouldCancelTurnOnEscape,
  type ComposerAgentOption,
  type ComposerAttachments as GenericComposerAttachments,
  type ComposerDraftStore,
  type ComposerInputHandle,
  type ComposerLabels,
  type ComposerMention,
  type ComposerOptionItem,
  type ComposerOptionSection,
  type ComposerOptionsMenuConfig,
  type ComposerRuntimeConfig,
  type ComposerSteeringState,
  type StagedImage,
} from "@speckit-studio/agent-chat-ui";
import { Bug, FileCode2, FileText, Lightbulb, Settings, type LucideIcon } from "lucide-react";
import { memo, useCallback, useMemo, useRef, type ReactNode } from "react";
import type { SandboxToggleState } from "../../acp/sandbox-options";
import type {
  AgentListing,
  AvailableCommand,
  SandboxMode,
  SessionConfigOption,
  SessionModeState,
  SessionStatus,
  UsageInfo,
} from "../../acp/types";
import type { SessionVisionState } from "../../acp/vision-capability";
import { STAGES } from "../../utils/stages";
import { ComposerDictationControl } from "./dictation/composer-dictation-control";
import { ComposerDictationFeedback } from "./dictation/dictation-feedback";
import { useComposerDictationBinding } from "./dictation/use-composer-dictation";
import type { FileMention } from "./file-mentions";
import { HarnessLogo } from "./harness-logo";

export { shouldCancelTurnOnEscape };

const EMPTY_MENTIONS: FileMention[] = [];

const MENTION_ICONS: Record<FileMention["kind"], LucideIcon> = {
  constitution: FileText,
  hooks: Settings,
  feature: FileCode2,
  bug: Bug,
  assessment: Lightbulb,
};

const STUDIO_COMMAND_TRIGGER = {
  menuLabel: "Spec Kit commands",
  emptySearchText: "No matching commands",
} as const;

const STUDIO_MENTION_TRIGGER = {
  menuLabel: "Project files",
  emptySearchText: "No matching files",
} as const;

export type ComposerSteering = ComposerSteeringState;

export interface ComposerHarness {
  agents: AgentListing[];
  /** True once the gateway's agent catalog has been fetched at least once. */
  hasLoadedAgents?: boolean;
  agentId: string;
  onAgentChange: (id: string) => void;
  /** The harness can only be switched before the first message of a chat. */
  canSwitchAgent: boolean;
  modes: SessionModeState | null;
  configOptions: SessionConfigOption[];
  /** True while background options probing (or initial session handshake) is loading inline Mode/Model/Effort controls. */
  isLoadingControls?: boolean;
  /** True while re-probing or updating model-dependent inline options (effort, toggles) after selecting a different model. */
  isLoadingDependentControls?: boolean;
  /** Control keys (`"mode"` or `configId`) with an in-flight update in an active session, rendered as inline skeletons. */
  loadingControlKeys?: ReadonlySet<string>;
  usage: UsageInfo | null;
  onSetMode: (modeId: string) => void;
  onSetConfig: (configId: string, value: string | boolean) => void;
  speckitTools: { value: boolean; onChange: (value: boolean) => void; isAvailable: boolean; isLocked: boolean };
  launchOptions?: {
    agentLabel: string;
    items: Array<{ id: string; label: string; description: string; value: boolean }>;
    isLocked: boolean;
    onChange: (optionId: string, value: boolean) => void;
  };
  sandbox?: {
    state: SandboxToggleState;
    onToggle: (enabled: boolean) => void;
    onModeChange: (mode: SandboxMode) => void;
  };
  /** Live mid-turn steering capability and pending-interaction blocking state for the active session. */
  steering?: ComposerSteering;
}

export interface ComposerAttachments extends Omit<GenericComposerAttachments, "vision" | "images"> {
  images: readonly StagedImage[];
  vision: SessionVisionState;
}

interface AgentComposerProps {
  /** Isolated draft store preferred by chat surfaces so keystrokes never re-render parent pages or footers. */
  draftStore?: ComposerDraftStore;
  /** Legacy controlled value for standalone callers/tests without a `draftStore`. */
  value?: string;
  /** Legacy change callback for standalone callers/tests without a `draftStore`. */
  onChange?: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  agentLabel: string;
  status: SessionStatus | null;
  isBusy: boolean;
  /** Number of active delegated/native subagents currently working for this session. */
  activeSubagentsCount?: number;
  isDisabled: boolean;
  isStarting: boolean;
  /** Disable sending (e.g. until a workspace project is selected) while keeping draft typing and selectors active. */
  isSubmitDisabled?: boolean;
  /** Slash commands the agent advertised; Spec Kit phases are offered when it advertised none. */
  commands: AvailableCommand[];
  /** Project/feature files that can be mentioned with `@`. */
  mentions?: FileMention[];
  harness: ComposerHarness;
  attachments?: ComposerAttachments;
  /** Optional supplementary drawer rendered in ChatComposer's drawer slot (e.g. pending ERD proposals). */
  drawer?: ReactNode;
  /** Narrow side-rail layout: concise placeholder and narrower trigger popups while keeping balanced inner padding. */
  isCompact?: boolean;
  elevation?: "none" | "low";
  /** Stable identity for the current chat/workspace context; changing it cancels active dictation. */
  dictationContextKey?: string;
}

const isSpeckitCommand = (name: string) => name.startsWith("speckit");

/**
 * Agent-advertised commands, de-duplicated by name, with Spec Kit commands first
 * so they aren't buried among every installed skill. Phases as fallback.
 */
function slashCommands(commands: AvailableCommand[]): AvailableCommand[] {
  if (commands.length > 0) {
    const unique = [...new Map(commands.map((c) => [c.name, c])).values()];
    return [...unique.filter((c) => isSpeckitCommand(c.name)), ...unique.filter((c) => !isSpeckitCommand(c.name))];
  }
  return STAGES.map((s) => ({ name: `speckit.${s.id}`, description: s.tagline }));
}

function buildStudioComposerOptionSections(harness: ComposerHarness): ComposerOptionSection[] {
  const sections: ComposerOptionSection[] = [];
  const tools = harness.speckitTools;
  sections.push({
    id: "speckit",
    title: "Spec Kit",
    items: [
      {
        kind: "checkbox",
        id: "speckit-tools",
        label: "Spec Kit tools",
        description: !tools.isAvailable
          ? "Build apps/speckit-mcp to enable"
          : tools.isLocked
            ? "Fixed for this chat; start a new chat to change"
            : "Give the agent speckit-mcp (uses your token)",
        checked: tools.value && tools.isAvailable,
        isDisabled: !tools.isAvailable || tools.isLocked,
        onChange: tools.onChange,
      },
    ],
  });

  const sandbox = harness.sandbox;
  if (sandbox && sandbox.state.isVisible) {
    const sandboxItems: ComposerOptionItem[] = [
      {
        kind: "checkbox",
        id: "sandbox-toggle",
        label: "Run in sandbox",
        description:
          sandbox.state.disabledReason ??
          (sandbox.state.isEnabled && sandbox.state.policySummary
            ? sandbox.state.policySummary
            : "Isolate agent execution inside a Docker sandbox"),
        checked: sandbox.state.isEnabled,
        isDisabled: sandbox.state.isDisabled,
        onChange: sandbox.onToggle,
      },
    ];
    if (sandbox.state.isEnabled) {
      sandboxItems.push({
        kind: "radio-group",
        id: "sandbox-mode",
        label: "Sandbox mode",
        value: sandbox.state.mode,
        hasCloseOnSelect: false,
        isDisabled: sandbox.state.isDisabled,
        onChange: (v) => {
          if (v === "shared" || v === "clone") sandbox.onModeChange(v);
        },
        options: [
          {
            value: "shared",
            label: "Shared folder",
            description: "Mounts the project directory directly",
          },
          {
            value: "clone",
            label: "Isolated copy",
            description: "Private in-container git clone",
          },
        ],
      });
    }
    sections.push({ id: "sandbox", title: "Sandbox", items: sandboxItems });
  }

  const launch = harness.launchOptions;
  if (launch && launch.items.length > 0) {
    sections.push({
      id: "launch-options",
      title: launch.agentLabel,
      items: launch.items.map((opt) => ({
        kind: "checkbox" as const,
        id: opt.id,
        label: opt.label,
        description: launch.isLocked ? "Fixed for this chat; start a new chat to change" : opt.description,
        checked: opt.value,
        isDisabled: launch.isLocked,
        onChange: (checked: boolean) => launch.onChange(opt.id, checked),
      })),
    });
  }

  return sections;
}

/** Menu items inside the Studio composer Options dropdown (exported for direct testing). */
export function OptionsMenuContent({ harness }: { harness: ComposerHarness }) {
  const sections = useMemo(() => buildStudioComposerOptionSections(harness), [harness]);
  return <ComposerOptionsMenuContent sections={sections} />;
}

/** Spec Kit Studio adapter over `@speckit-studio/agent-chat-ui`'s generic `AgentComposer`. */
export const AgentComposer = memo(function AgentComposer(props: AgentComposerProps) {
  const { harness } = props;
  const inputHandleRef = useRef<ComposerInputHandle | null>(null);
  const canDictate = !props.isDisabled;
  const dictation = useComposerDictationBinding({
    contextKey: props.dictationContextKey ?? "default",
    canDictate,
    inputRef: inputHandleRef,
  });

  const commands = useMemo(() => slashCommands(props.commands), [props.commands]);

  const rawMentions = props.mentions ?? EMPTY_MENTIONS;
  const mentions = useMemo<ComposerMention[]>(
    () =>
      rawMentions.map((m) => ({
        id: m.path,
        value: `@${m.path}`,
        label: m.label,
        subtitle: m.path,
        icon: <Icon icon={MENTION_ICONS[m.kind]} size="xsm" color="secondary" />,
        badge: m.isOpenDoc ? { label: "Open", variant: "neutral" as const } : undefined,
        keywords: [m.path, m.group, m.isOpenDoc ? "open current" : ""],
        chipVariant: "blue" as const,
      })),
    [rawMentions],
  );

  const runtime = useMemo<ComposerRuntimeConfig>(
    () => ({
      agents: harness.agents.map(
        (a): ComposerAgentOption => ({
          id: a.id,
          label: a.label,
          description: a.description,
          isAvailable: a.isAvailable,
          unavailableDescription: a.installHint ?? "Not installed",
          iconUrl: a.iconUrl,
        }),
      ),
      hasLoadedAgents: harness.hasLoadedAgents,
      agentId: harness.agentId,
      onAgentChange: harness.onAgentChange,
      canSwitchAgent: harness.canSwitchAgent,
      modes: harness.modes,
      configOptions: harness.configOptions,
      isLoadingControls: harness.isLoadingControls,
      isLoadingDependentControls: harness.isLoadingDependentControls,
      loadingControlKeys: harness.loadingControlKeys,
      usage: harness.usage,
      onSetMode: harness.onSetMode,
      onSetConfig: harness.onSetConfig,
      steering: harness.steering,
    }),
    [harness],
  );

  const optionsMenu = useMemo<ComposerOptionsMenuConfig>(
    () => ({
      sections: buildStudioComposerOptionSections(harness),
    }),
    [harness],
  );

  const renderAgentIcon = useCallback(
    (agent: ComposerAgentOption, size: "xsm" | "sm") => (
      <HarnessLogo harness={agent.id} iconUrl={agent.iconUrl} size={size} />
    ),
    [],
  );

  const headerMeta = useMemo(() => {
    const sandboxState = harness.sandbox?.state;
    if (!sandboxState?.isEnabled || (!sandboxState.policySummary && !sandboxState.policyWarning)) {
      return undefined;
    }
    return (
      <>
        {sandboxState.policySummary && (
          <Text type="supporting" color="secondary">
            · {sandboxState.policySummary}
          </Text>
        )}
        {sandboxState.policyWarning && <Badge label={sandboxState.policyWarning} variant="warning" />}
      </>
    );
  }, [harness.sandbox?.state.isEnabled, harness.sandbox?.state.policySummary, harness.sandbox?.state.policyWarning]);

  const dictationControl = useMemo(
    () => <ComposerDictationControl ownerId={dictation.ownerId} canDictate={canDictate} isCompact={props.isCompact} />,
    [dictation.ownerId, canDictate, props.isCompact],
  );

  const dictationFeedback = useMemo(
    () => <ComposerDictationFeedback ownerId={dictation.ownerId} canDictate={canDictate} isCompact={props.isCompact} />,
    [dictation.ownerId, canDictate, props.isCompact],
  );

  const labels = useMemo<ComposerLabels>(
    () => ({
      placeholder:
        rawMentions.length > 0
          ? `Message ${props.agentLabel} — / for commands, @ for files`
          : `Message ${props.agentLabel} — type / for Spec Kit commands`,
      compactPlaceholder:
        rawMentions.length > 0
          ? `Ask ${props.agentLabel} (/ commands, @ files)`
          : `Ask ${props.agentLabel} (/ for commands)`,
      emptyAgentsPlaceholder: "No harnesses installed",
      emptyAgentsDisabledMessage: "Install a harness in Settings → ACP Harnesses",
      emptyAgentsStatus:
        "No ACP harnesses installed. Open Settings → ACP Harnesses to install one from the ACP Registry or add a local command.",
      loadingControlsLabel: "Loading harness options",
    }),
    [props.agentLabel, rawMentions.length],
  );

  const containerDataAttributes = useMemo(
    () => ({ "data-dictation-composer": dictation.ownerId }),
    [dictation.ownerId],
  );

  return (
    <GenericAgentComposer
      draftStore={props.draftStore}
      value={props.value}
      onChange={props.onChange}
      onSubmit={props.onSubmit}
      onStop={props.onStop}
      onBeforeSubmit={dictation.cancelForSubmit}
      inputHandleRef={inputHandleRef}
      agentLabel={props.agentLabel}
      status={props.status}
      isBusy={props.isBusy}
      activeSubagentsCount={props.activeSubagentsCount}
      isDisabled={props.isDisabled}
      isStarting={props.isStarting}
      isSubmitDisabled={props.isSubmitDisabled}
      commands={commands}
      commandTrigger={STUDIO_COMMAND_TRIGGER}
      mentions={mentions}
      mentionTrigger={STUDIO_MENTION_TRIGGER}
      runtime={runtime}
      attachments={props.attachments}
      optionsMenu={optionsMenu}
      renderAgentIcon={renderAgentIcon}
      headerMeta={headerMeta}
      footerLeadingActions={dictationControl}
      drawer={props.drawer}
      trailingDrawer={dictationFeedback}
      labels={labels}
      isCompact={props.isCompact}
      elevation={props.elevation}
      containerDataAttributes={containerDataAttributes}
    />
  );
});

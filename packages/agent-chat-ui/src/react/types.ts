import type { BadgeVariant } from "@astryxdesign/core/Badge";
import type { ChatComposerInputHandle, ChatComposerTrigger } from "@astryxdesign/core/Chat";
import type { ReactNode, RefObject } from "react";
import type {
  ComposerAgentOption,
  ComposerCommand,
  ComposerConfigOption,
  ComposerDraftStore,
  ComposerModeState,
  ComposerSessionStatus,
  ComposerSteeringState,
  ComposerUsageInfo,
  ComposerVisionState,
  StagedImage,
} from "../core/index.js";

export type ComposerInputHandle = ChatComposerInputHandle;

export interface ComposerMentionBadge {
  label: string;
  variant?: BadgeVariant;
}

export interface ComposerMention {
  id: string;
  label: string;
  /** Serialized token value; defaults to `@${id}`. */
  value?: string;
  subtitle?: string;
  badge?: ComposerMentionBadge;
  icon?: ReactNode;
  keywords?: readonly string[];
  chipVariant?: "blue" | "neutral" | "green" | "red" | "yellow";
}

export interface ComposerTriggerLabels {
  menuLabel?: string;
  emptySearchText?: string;
}

export interface ComposerOptionCheckboxItem {
  kind: "checkbox";
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  isDisabled?: boolean;
  onChange: (checked: boolean) => void;
}

export interface ComposerOptionRadioOption {
  value: string;
  label: string;
  description?: string;
  isDisabled?: boolean;
}

export interface ComposerOptionRadioGroupItem {
  kind: "radio-group";
  id: string;
  label: string;
  value: string;
  hasCloseOnSelect?: boolean;
  isDisabled?: boolean;
  options: readonly ComposerOptionRadioOption[];
  onChange: (value: string) => void;
}

export type ComposerOptionItem = ComposerOptionCheckboxItem | ComposerOptionRadioGroupItem;

export interface ComposerOptionSection {
  id: string;
  title: string;
  items: readonly ComposerOptionItem[];
}

export interface ComposerOptionsMenuConfig {
  sections: readonly ComposerOptionSection[];
  label?: string;
  tooltip?: string;
  menuWidth?: number;
  menuMaxHeight?: number;
}

export interface ComposerAttachments {
  images: readonly StagedImage[];
  error: string | null;
  vision: ComposerVisionState;
  onAddFiles: (files: readonly File[]) => void;
  onRemoveImage: (id: string) => void;
}

export interface ComposerRuntimeConfig {
  agents: readonly ComposerAgentOption[];
  /** True once the host's agent catalog has been fetched at least once. */
  hasLoadedAgents?: boolean;
  agentId: string;
  onAgentChange: (id: string) => void;
  /** Whether the user can switch agents (e.g. before the first message). */
  canSwitchAgent: boolean;
  modes: ComposerModeState | null;
  configOptions: readonly ComposerConfigOption[];
  /** True while background probing or initial session handshake is loading inline controls. */
  isLoadingControls?: boolean;
  /** True while refreshing model-dependent options after selecting a different model. */
  isLoadingDependentControls?: boolean;
  /** Control keys (`"mode"` or `configId`) currently updating in place, rendered as skeletons. */
  loadingControlKeys?: ReadonlySet<string>;
  usage: ComposerUsageInfo | null;
  onSetMode: (modeId: string) => void;
  onSetConfig: (configId: string, value: string | boolean) => void;
  /** Optional mid-turn steering capability and queued items. */
  steering?: ComposerSteeringState;
}

export interface ComposerLabels {
  placeholder?: string;
  compactPlaceholder?: string;
  steeringPlaceholder?: string;
  compactSteeringPlaceholder?: string;
  inputLabel?: string;
  emptyAgentsPlaceholder?: string;
  pickAgentPlaceholder?: string;
  emptyAgentsDisabledMessage?: string;
  lockedAgentMessage?: string;
  emptyAgentsStatus?: string;
  steeringBlockedStatus?: string;
  attachTooltip?: string;
  attachLabel?: string;
  stopAgentLabel?: string;
  stopAgentTooltip?: string;
  stopSubagentsLabel?: string;
  stopSubagentsTooltip?: string;
  steerSendTooltip?: string;
  loadingControlsLabel?: string;
}

export interface AgentComposerProps {
  /** Isolated draft store preferred so keystrokes never re-render parent views or footers. */
  draftStore?: ComposerDraftStore;
  /** Controlled draft value when `draftStore` is omitted. */
  value?: string;
  /** Controlled draft change handler when `draftStore` is omitted. */
  onChange?: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  /** Lifecycle hook invoked synchronously right before `onSubmit` (e.g. cancel active dictation). */
  onBeforeSubmit?: () => void;
  /** Imperative input handle (focus / insertText) for external integrations like voice dictation. */
  inputHandleRef?: RefObject<ComposerInputHandle | null>;

  agentLabel: string;
  status: ComposerSessionStatus | null;
  isBusy: boolean;
  /** Number of active delegated/native subagents currently working for this session. */
  activeSubagentsCount?: number;
  isDisabled: boolean;
  isStarting: boolean;
  /** Disable sending while keeping draft typing and selectors active. */
  isSubmitDisabled?: boolean;

  /** Slash (`/`) commands in display order (de-duplicated by name). */
  commands?: readonly ComposerCommand[];
  commandTrigger?: ComposerTriggerLabels;
  /** `@` mentions with optional icons, subtitles, badges, and search keywords. */
  mentions?: readonly ComposerMention[];
  mentionTrigger?: ComposerTriggerLabels;
  /** Additional custom Astryx `ChatComposerTrigger` definitions appended after `/` and `@`. */
  extraTriggers?: readonly ChatComposerTrigger[];

  runtime: ComposerRuntimeConfig;
  attachments?: ComposerAttachments;
  optionsMenu?: ComposerOptionsMenuConfig;

  /** Custom agent icon renderer (defaults to safe HTTPS `iconUrl` or generic `Bot` icon). */
  renderAgentIcon?: (agent: ComposerAgentOption, size: "xsm" | "sm") => ReactNode;
  /** Optional inline metadata rendered next to the header status summary. */
  headerMeta?: ReactNode;
  /** Optional leading footer controls (e.g. voice dictation control). */
  footerLeadingActions?: ReactNode;
  /** Optional trailing footer controls rendered after the options menu. */
  footerTrailingActions?: ReactNode;
  /** Optional leading drawer rendered above steering and image drawers. */
  drawer?: ReactNode;
  /** Optional trailing drawer rendered after steering and image drawers (e.g. dictation status). */
  trailingDrawer?: ReactNode;
  /** Optional status banner fallback when no higher-priority attachment/steering/empty-catalog warning applies. */
  statusBanner?: { type: "warning" | "error"; message: string };

  /** Configurable domain copy overrides with neutral built-in defaults. */
  labels?: ComposerLabels;
  /** Narrow side-rail layout: concise placeholder and narrower trigger popups. */
  isCompact?: boolean;
  elevation?: "none" | "low";
  /** Optional `data-*` attributes attached to the outer composer wrapper. */
  containerDataAttributes?: Readonly<Record<string, string | undefined>>;
}

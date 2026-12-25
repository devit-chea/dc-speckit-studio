export type ComposerSessionStatus = "starting" | "ready" | "closed" | "failed";

/** Context-window usage reported by an agent (tokens) and optional running cost. */
export interface ComposerUsageInfo {
  used: number;
  size: number;
  cost?: { amount: number; currency: string } | null;
}

/** Slash (`/`) command entry shown in the composer command menu. */
export interface ComposerCommand {
  name: string;
  description: string;
}

/** Agent option rendered in the composer's agent selector. */
export interface ComposerAgentOption {
  id: string;
  label: string;
  description?: string;
  isAvailable: boolean;
  unavailableDescription?: string;
  iconUrl?: string | null;
}

/** Whether the active session/model can accept image attachments. */
export interface ComposerVisionState {
  isSupported: boolean;
  reason: string | null;
}

export type ComposerSteerStatus = "pending" | "submitting";

/** Unsubmitted or in-flight mid-turn steering queue item. */
export interface ComposerSteerItem {
  id: string;
  text: string;
  imageCount?: number;
  at: string;
  status: ComposerSteerStatus;
  /** Optional error explanation if a previous steering submission failed. */
  error?: string | null;
}

/** Live mid-turn steering capability and queued items for the active session. */
export interface ComposerSteeringState {
  /** True when the active session supports queueing steering messages mid-turn. */
  isSupported: boolean;
  /** True when the active turn is paused waiting for user approval or a question response. */
  isBlockedByInteraction: boolean;
  /** Unsubmitted or in-flight steering queue items rendered inside the composer drawer. */
  items?: readonly ComposerSteerItem[];
  /** Return a queued (`pending`) steering item back to the composer for editing. */
  onEditItem?: (id: string) => void;
  /** Submit a queued (`pending`) steering item immediately. */
  onSubmitItem?: (id: string) => void;
  /** Cancel/remove a queued (`pending`) steering item. */
  onCancelItem?: (id: string) => void;
}

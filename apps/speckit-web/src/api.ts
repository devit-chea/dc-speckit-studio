import {
  BrowserErdClient,
  BrowserIdeClient,
  BrowserShareClient,
  BrowserSpecKitRestClient,
  BrowserSystemDesignClient,
  SpecKitRestError,
  type ProjectSandboxSettings,
  type ProjectSettings,
} from "@speckit-studio/client/browser";

export {
  TOKEN_STORAGE_KEY,
  clearSavedToken,
  loadSavedToken,
  saveToken,
  subscribeToTokenChanges,
  type TokenSaveResult,
} from "./token-storage";

const LS_URL = "speckit_studio_url";
const LS_MODE = "speckit_studio_mode";
const LS_ACP_URL = "speckit_studio_acp_url";
const LS_SANDBOX_URL = "speckit_studio_sandbox_url";
const LS_ERD_URL = "speckit_studio_erd_url";
const LS_SYSTEM_DESIGN_URL = "speckit_studio_system_design_url";
const LS_IDE_URL = "speckit_studio_ide_url";

export function loadSavedUrl(): string {
  return localStorage.getItem(LS_URL) ?? "";
}

export function saveUrl(url: string): void {
  localStorage.setItem(LS_URL, url.trim());
}

/** Agent gateway (speckit-acp) base URL; empty means same-origin via the dev proxy. */
export function loadSavedAcpUrl(): string {
  return localStorage.getItem(LS_ACP_URL) ?? "";
}

export function saveAcpUrl(url: string): void {
  localStorage.setItem(LS_ACP_URL, url.trim());
}

/** Sandbox service (speckit-sandbox) base URL; empty means same-origin via the dev proxy. */
export function loadSavedSandboxUrl(): string {
  return localStorage.getItem(LS_SANDBOX_URL) ?? "";
}

export function saveSandboxUrl(url: string): void {
  localStorage.setItem(LS_SANDBOX_URL, url.trim());
}

/** ERD persistence service (speckit-erd) base URL; empty means same-origin via the dev proxy (/v1/erd). */
export function loadSavedErdUrl(): string {
  return localStorage.getItem(LS_ERD_URL) ?? "";
}

export function saveErdUrl(url: string): void {
  localStorage.setItem(LS_ERD_URL, url.trim());
}

/** System Design persistence service (speckit-system-design) base URL; empty means same-origin via the dev proxy (/v1/system-design). */
export function loadSavedSystemDesignUrl(): string {
  return localStorage.getItem(LS_SYSTEM_DESIGN_URL) ?? "";
}

export function saveSystemDesignUrl(url: string): void {
  localStorage.setItem(LS_SYSTEM_DESIGN_URL, url.trim());
}

/** Read-Only Online IDE service (speckit-ide) base URL; empty means same-origin via the dev proxy (/v1/ide). */
export function loadSavedIdeUrl(): string {
  return localStorage.getItem(LS_IDE_URL) ?? "";
}

export function saveIdeUrl(url: string): void {
  localStorage.setItem(LS_IDE_URL, url.trim());
}

/**
 * Agent chat column: Default is Astryx's centered 800px column, Wide a centered
 * ~1040px column, Fill the whole area beside the sidebar and spec canvas.
 */
export type ChatWidth = "default" | "wide" | "fill";
const LS_CHAT_WIDTH = "speckit_studio_chat_width";

export function loadChatWidth(): ChatWidth {
  const stored = localStorage.getItem(LS_CHAT_WIDTH);
  // Values saved by the earlier two-option setting carry over.
  if (stored === "fill" || stored === "full") return "fill";
  if (stored === "wide") return "wide";
  return "default";
}

export function saveChatWidth(width: ChatWidth): void {
  localStorage.setItem(LS_CHAT_WIDTH, width);
}

const LS_AUTO_TITLE = "speckit_studio_auto_title";

/** Automatic session sidebar title generation preference; enabled by default (FR-011). */
export function loadAutoTitleEnabled(): boolean {
  return localStorage.getItem(LS_AUTO_TITLE) !== "false";
}

export function saveAutoTitleEnabled(enabled: boolean): void {
  localStorage.setItem(LS_AUTO_TITLE, enabled ? "true" : "false");
}

/**
 * Controls how agent activity previews (thinking and tool-call groups) expand:
 * - `"expanded"`: always expanded by default.
 * - `"collapsed"`: always collapsed by default.
 * - `"auto"`: expand during a live turn and collapse automatically when the turn ends.
 */
export type AgentActivityPreviewMode = "expanded" | "collapsed" | "auto";
export const AGENT_ACTIVITY_PREVIEW_STORAGE_KEY = "speckit_studio_agent_activity_preview";
const DEFAULT_AGENT_ACTIVITY_PREVIEW_MODE: AgentActivityPreviewMode = "collapsed";

const activityPreviewListeners = new Set<() => void>();
let fallbackActivityPreviewMode: AgentActivityPreviewMode | null = null;

function parseAgentActivityPreviewMode(raw: string | null): AgentActivityPreviewMode {
  if (raw === "expanded" || raw === "collapsed" || raw === "auto") return raw;
  return DEFAULT_AGENT_ACTIVITY_PREVIEW_MODE;
}

export function loadAgentActivityPreviewMode(): AgentActivityPreviewMode {
  try {
    if (typeof localStorage !== "undefined" && typeof localStorage.getItem === "function") {
      return parseAgentActivityPreviewMode(localStorage.getItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY));
    }
  } catch {
    // Fall back to in-memory preference if localStorage is blocked.
  }
  return fallbackActivityPreviewMode ?? DEFAULT_AGENT_ACTIVITY_PREVIEW_MODE;
}

export function saveAgentActivityPreviewMode(mode: AgentActivityPreviewMode): void {
  fallbackActivityPreviewMode = mode;
  try {
    if (typeof localStorage !== "undefined" && typeof localStorage.setItem === "function") {
      localStorage.setItem(AGENT_ACTIVITY_PREVIEW_STORAGE_KEY, mode);
    }
  } catch {
    // Keep in-memory fallback when localStorage is unavailable or full.
  }
  for (const listener of activityPreviewListeners) {
    listener();
  }
}

export function subscribeAgentActivityPreviewMode(listener: () => void): () => void {
  activityPreviewListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AGENT_ACTIVITY_PREVIEW_STORAGE_KEY) {
      fallbackActivityPreviewMode =
        event.key === AGENT_ACTIVITY_PREVIEW_STORAGE_KEY ? parseAgentActivityPreviewMode(event.newValue) : null;
      listener();
    }
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    activityPreviewListeners.delete(listener);
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function loadColorMode(): "light" | "dark" {
  const v = localStorage.getItem(LS_MODE);
  return v === "dark" ? "dark" : "light";
}

export function saveColorMode(mode: "light" | "dark"): void {
  localStorage.setItem(LS_MODE, mode);
}

export function createClient(baseUrl: string, apiKey: string): BrowserSpecKitRestClient {
  return new BrowserSpecKitRestClient({ baseUrl, apiKey });
}

export function createErdClient(baseUrl: string, apiKey: string): BrowserErdClient {
  return new BrowserErdClient({ baseUrl, apiKey });
}

export function createSystemDesignClient(baseUrl: string, apiKey: string): BrowserSystemDesignClient {
  return new BrowserSystemDesignClient({ baseUrl, apiKey });
}

export function createIdeClient(baseUrl: string, apiKey: string): BrowserIdeClient {
  return new BrowserIdeClient({ baseUrl, apiKey });
}

export function createShareClient(baseUrl: string, shareToken: string): BrowserShareClient {
  return new BrowserShareClient({ baseUrl, shareToken });
}

export function getProjectSettings(
  client: BrowserSpecKitRestClient,
  projectId: string,
): Promise<{ ok: true; settings: ProjectSettings }> {
  return client.getProjectSettings(projectId);
}

export function patchProjectSettings(
  client: BrowserSpecKitRestClient,
  projectId: string,
  sandbox: Partial<ProjectSandboxSettings>,
): Promise<{ ok: true; settings: ProjectSettings }> {
  return client.patchProjectSettings(projectId, sandbox);
}

export function formatError(err: unknown): string {
  if (err instanceof SpecKitRestError) {
    return `${err.message} (${err.code}, HTTP ${err.status})`;
  }
  return err instanceof Error ? err.message : String(err);
}

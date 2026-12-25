export const TOKEN_STORAGE_KEY = "speckit_studio_token";

export const DEGRADED_STORAGE_WARNING = "Browser-wide storage is unavailable; token is active for this tab only.";

export type TokenStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface TokenStorageAdapters {
  local?: TokenStorageLike | null;
  session?: TokenStorageLike | null;
}

export interface TokenSaveResult {
  ok: boolean;
  token: string;
  persistedAcrossTabs: boolean;
  warning: string | null;
}

export interface TokenStorageEventLike {
  key: string | null;
  newValue: string | null;
  storageArea?: unknown;
}

export interface TokenWindowLike {
  addEventListener: (type: "storage", listener: (event: TokenStorageEventLike) => void) => void;
  removeEventListener: (type: "storage", listener: (event: TokenStorageEventLike) => void) => void;
}

function resolveStorage(explicit: TokenStorageLike | null | undefined, kind: "localStorage" | "sessionStorage"): TokenStorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    return typeof globalThis !== "undefined" && kind in globalThis
      ? (globalThis[kind] as TokenStorageLike | undefined) ?? null
      : null;
  } catch {
    return null;
  }
}

function safeGet(storage: TokenStorageLike | null, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: TokenStorageLike | null, key: string, value: string): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(storage: TokenStorageLike | null, key: string): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the workspace bearer token from browser-wide localStorage.
 * If missing there, performs a one-time migration from legacy tab-scoped sessionStorage.
 */
export function loadSavedToken(adapters?: TokenStorageAdapters): string {
  const local = resolveStorage(adapters?.local, "localStorage");
  const session = resolveStorage(adapters?.session, "sessionStorage");

  const localRaw = safeGet(local, TOKEN_STORAGE_KEY);
  const localToken = localRaw?.trim() ?? "";
  if (localToken) {
    safeRemove(session, TOKEN_STORAGE_KEY);
    return localToken;
  }

  const legacyRaw = safeGet(session, TOKEN_STORAGE_KEY);
  const legacyToken = legacyRaw?.trim() ?? "";
  if (legacyToken) {
    if (safeSet(local, TOKEN_STORAGE_KEY, legacyToken)) {
      safeRemove(session, TOKEN_STORAGE_KEY);
    }
    return legacyToken;
  }

  return "";
}

/**
 * Save a normalized workspace bearer token to browser-wide localStorage.
 * Rejects empty/whitespace-only values without overwriting an existing token,
 * and falls back gracefully if localStorage is blocked or full.
 */
export function saveToken(token: string, adapters?: TokenStorageAdapters): TokenSaveResult {
  const normalized = token.trim();
  if (!normalized) {
    return { ok: false, token: "", persistedAcrossTabs: false, warning: null };
  }

  const local = resolveStorage(adapters?.local, "localStorage");
  const session = resolveStorage(adapters?.session, "sessionStorage");

  if (safeSet(local, TOKEN_STORAGE_KEY, normalized)) {
    safeRemove(session, TOKEN_STORAGE_KEY);
    return { ok: true, token: normalized, persistedAcrossTabs: true, warning: null };
  }

  safeSet(session, TOKEN_STORAGE_KEY, normalized);
  return {
    ok: true,
    token: normalized,
    persistedAcrossTabs: false,
    warning: DEGRADED_STORAGE_WARNING,
  };
}

/**
 * Remove the saved workspace bearer token from both browser-wide localStorage
 * and any legacy tab-scoped sessionStorage. Never throws on storage failures.
 */
export function clearSavedToken(adapters?: TokenStorageAdapters): void {
  const local = resolveStorage(adapters?.local, "localStorage");
  const session = resolveStorage(adapters?.session, "sessionStorage");
  safeRemove(local, TOKEN_STORAGE_KEY);
  safeRemove(session, TOKEN_STORAGE_KEY);
}

/**
 * Subscribe to cross-tab localStorage token changes via the browser's `storage` event.
 * Fires on updates, removals, and full site-data clears (`key === null`), ignoring
 * unrelated keys and `sessionStorage` events.
 */
export function subscribeToTokenChanges(
  onChange: (nextToken: string) => void,
  options?: { targetWindow?: TokenWindowLike | null; local?: TokenStorageLike | null },
): () => void {
  const targetWindow =
    options?.targetWindow !== undefined
      ? options.targetWindow
      : typeof window !== "undefined"
        ? (window as unknown as TokenWindowLike)
        : null;
  if (!targetWindow) return () => {};

  const local = resolveStorage(options?.local, "localStorage");
  let active = true;

  const handler = (event: TokenStorageEventLike) => {
    if (event.storageArea && local && event.storageArea !== local) return;
    if (event.key === null) {
      onChange("");
      return;
    }
    if (event.key !== TOKEN_STORAGE_KEY) return;
    onChange((event.newValue ?? "").trim());
  };

  targetWindow.addEventListener("storage", handler);
  return () => {
    if (!active) return;
    active = false;
    targetWindow.removeEventListener("storage", handler);
  };
}

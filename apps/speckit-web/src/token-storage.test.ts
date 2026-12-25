import { describe, expect, it, vi } from "vitest";
import {
  TOKEN_STORAGE_KEY,
  clearSavedToken,
  loadSavedToken,
  saveToken,
  subscribeToTokenChanges,
  type TokenStorageEventLike,
  type TokenStorageLike,
  type TokenWindowLike,
} from "./token-storage";

function createMemoryStorage(initial: Record<string, string> = {}): TokenStorageLike & { dump: () => Record<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    dump: () => Object.fromEntries(data.entries()),
  };
}

function createThrowingStorage(message = "Storage disabled"): TokenStorageLike {
  return {
    getItem: () => {
      throw new Error(message);
    },
    setItem: () => {
      throw new Error(message);
    },
    removeItem: () => {
      throw new Error(message);
    },
  };
}

describe("token-storage (US1: browser-wide persistence, migration, and fallback)", () => {
  it("should save a trimmed bearer token to localStorage and remove any legacy sessionStorage copy", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "old-tab-token" });

    const result = saveToken("  sk_live_abc123\n", { local, session });

    expect(result).toEqual({
      ok: true,
      token: "sk_live_abc123",
      persistedAcrossTabs: true,
      warning: null,
    });
    expect(local.getItem(TOKEN_STORAGE_KEY)).toBe("sk_live_abc123");
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(loadSavedToken({ local, session })).toBe("sk_live_abc123");
  });

  it("should reject empty or whitespace-only tokens without overwriting an existing saved token", () => {
    const local = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "existing-valid-token" });
    const session = createMemoryStorage();

    const emptyResult = saveToken("", { local, session });
    const whitespaceResult = saveToken("   \n\t ", { local, session });

    expect(emptyResult).toEqual({
      ok: false,
      token: "",
      persistedAcrossTabs: false,
      warning: null,
    });
    expect(whitespaceResult).toEqual({
      ok: false,
      token: "",
      persistedAcrossTabs: false,
      warning: null,
    });
    expect(local.getItem(TOKEN_STORAGE_KEY)).toBe("existing-valid-token");
  });

  it("should migrate a legacy sessionStorage token into localStorage on startup and remove the legacy copy", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "  legacy-token-42  " });

    const loaded = loadSavedToken({ local, session });

    expect(loaded).toBe("legacy-token-42");
    expect(local.getItem(TOKEN_STORAGE_KEY)).toBe("legacy-token-42");
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it("should prefer localStorage over a stale legacy sessionStorage token and clean up the legacy copy", () => {
    const local = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "browser-wide-token" });
    const session = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "stale-tab-token" });

    const loaded = loadSavedToken({ local, session });

    expect(loaded).toBe("browser-wide-token");
    expect(local.getItem(TOKEN_STORAGE_KEY)).toBe("browser-wide-token");
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it("should keep legacy sessionStorage token intact when localStorage is blocked during startup load", () => {
    const local = createThrowingStorage("QuotaExceededError");
    const session = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "fallback-tab-token" });

    const loaded = loadSavedToken({ local, session });

    expect(loaded).toBe("fallback-tab-token");
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBe("fallback-tab-token");
  });

  it("should degrade gracefully when localStorage throws on save and never leak the raw token in the warning", () => {
    const local = createThrowingStorage("SecurityError");
    const session = createMemoryStorage();
    const rawToken = "sk_secret_never_leak_999";

    const result = saveToken(`  ${rawToken}  `, { local, session });

    expect(result.ok).toBe(true);
    expect(result.token).toBe(rawToken);
    expect(result.persistedAcrossTabs).toBe(false);
    expect(result.warning).toBeTruthy();
    expect(result.warning).not.toContain(rawToken);
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBe(rawToken);
  });

  it("should still accept the token for the current tab when both localStorage and sessionStorage throw", () => {
    const local = createThrowingStorage("SecurityError");
    const session = createThrowingStorage("SecurityError");
    const rawToken = "sk_memory_only_secret";

    const result = saveToken(rawToken, { local, session });

    expect(result.ok).toBe(true);
    expect(result.token).toBe(rawToken);
    expect(result.persistedAcrossTabs).toBe(false);
    expect(result.warning).toBeTruthy();
    expect(result.warning).not.toContain(rawToken);
    expect(loadSavedToken({ local, session })).toBe("");
  });
});

function createMockWindow(): TokenWindowLike & {
  emit: (event: TokenStorageEventLike) => void;
  listenerCount: () => number;
} {
  const listeners = new Set<(event: TokenStorageEventLike) => void>();
  return {
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    emit: (event) => {
      for (const listener of [...listeners]) {
        listener(event);
      }
    },
    listenerCount: () => listeners.size,
  };
}

describe("token-storage (US2: cross-tab storage event synchronization)", () => {
  it("should notify listeners with a trimmed token on localStorage updates and empty string on removals or clear", () => {
    const local = createMemoryStorage();
    const mockWindow = createMockWindow();
    const onChange = vi.fn();

    const unsubscribe = subscribeToTokenChanges(onChange, { targetWindow: mockWindow, local });
    expect(mockWindow.listenerCount()).toBe(1);

    mockWindow.emit({ key: TOKEN_STORAGE_KEY, newValue: "  rotated-token  ", storageArea: local });
    mockWindow.emit({ key: TOKEN_STORAGE_KEY, newValue: null, storageArea: local });
    mockWindow.emit({ key: null, newValue: null, storageArea: local });

    expect(onChange.mock.calls).toEqual([["rotated-token"], [""], [""]]);

    unsubscribe();
    unsubscribe();
    expect(mockWindow.listenerCount()).toBe(0);

    mockWindow.emit({ key: TOKEN_STORAGE_KEY, newValue: "after-unsubscribe", storageArea: local });
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("should ignore unrelated localStorage keys and sessionStorage events", () => {
    const local = createMemoryStorage();
    const session = createMemoryStorage();
    const mockWindow = createMockWindow();
    const onChange = vi.fn();

    subscribeToTokenChanges(onChange, { targetWindow: mockWindow, local });

    mockWindow.emit({ key: "speckit_studio_url", newValue: "http://127.0.0.1:8765", storageArea: local });
    mockWindow.emit({ key: TOKEN_STORAGE_KEY, newValue: "session-only", storageArea: session });

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("token-storage (US3: clearing saved credentials)", () => {
  it("should remove the saved token from both localStorage and sessionStorage", () => {
    const local = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "browser-wide-token" });
    const session = createMemoryStorage({ [TOKEN_STORAGE_KEY]: "legacy-tab-token" });

    clearSavedToken({ local, session });

    expect(local.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(session.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(loadSavedToken({ local, session })).toBe("");
  });

  it("should not throw when clearing while storage APIs fail", () => {
    const local = createThrowingStorage("SecurityError");
    const session = createThrowingStorage("SecurityError");

    expect(() => clearSavedToken({ local, session })).not.toThrow();
  });
});

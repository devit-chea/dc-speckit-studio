import { describe, expect, it } from "vitest";
import {
  PANEL_VISIBILITY_PREFIX,
  readPanelVisibility,
  writePanelVisibility,
} from "../panel-visibility-storage";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("panel-visibility-storage", () => {
  it("should persist and restore open and collapsed states using prefixed keys", () => {
    const store = createMemoryStorage();
    expect(readPanelVisibility("erd-catalog", true, store)).toBe(true);
    expect(readPanelVisibility("erd-catalog", false, store)).toBe(false);

    writePanelVisibility("erd-catalog", false, store);
    expect(store.getItem(`${PANEL_VISIBILITY_PREFIX}erd-catalog`)).toBe("0");
    expect(readPanelVisibility("erd-catalog", true, store)).toBe(false);

    writePanelVisibility("erd-catalog", true, store);
    expect(store.getItem(`${PANEL_VISIBILITY_PREFIX}erd-catalog`)).toBe("1");
    expect(readPanelVisibility("erd-catalog", false, store)).toBe(true);
  });

  it("should fall back to defaultOpen for unrecognized stored values or missing storage", () => {
    const store = createMemoryStorage();
    store.setItem(`${PANEL_VISIBILITY_PREFIX}bad`, "corrupted");
    expect(readPanelVisibility("bad", true, store)).toBe(true);
    expect(readPanelVisibility("bad", false, store)).toBe(false);
    expect(readPanelVisibility("bad", true, null)).toBe(true);
  });

  it("should survive throwing storage implementations without crashing", () => {
    const throwingStore: Storage = {
      length: 0,
      clear: () => {
        throw new Error("denied");
      },
      getItem: () => {
        throw new Error("denied");
      },
      key: () => null,
      removeItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };

    expect(readPanelVisibility("agent-spec-canvas", true, throwingStore)).toBe(true);
    expect(() => writePanelVisibility("agent-spec-canvas", false, throwingStore)).not.toThrow();
  });
});

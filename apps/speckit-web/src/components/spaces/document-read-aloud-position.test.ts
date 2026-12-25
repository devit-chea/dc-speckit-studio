import { describe, expect, it } from "vitest";
import {
  READ_ALOUD_POSITION_STORAGE_KEY,
  clampFloatingControlPosition,
  clearFloatingControlPosition,
  readFloatingControlPosition,
  writeFloatingControlPosition,
  type FloatingControlStorage,
} from "./document-read-aloud-position.js";

function memoryStorage(): FloatingControlStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe("Spaces read-aloud floating control position", () => {
  it("clamps positions inside the viewport with a margin", () => {
    const size = { width: 240, height: 80 };
    const viewport = { width: 1_000, height: 700 };
    expect(clampFloatingControlPosition({ x: -50, y: -20 }, size, viewport)).toEqual({ x: 12, y: 12 });
    expect(clampFloatingControlPosition({ x: 950, y: 680 }, size, viewport)).toEqual({ x: 748, y: 608 });
    expect(clampFloatingControlPosition({ x: 200.4, y: 150.6 }, size, viewport)).toEqual({ x: 200, y: 151 });
  });

  it("handles a control larger than the viewport without throwing", () => {
    expect(
      clampFloatingControlPosition(
        { x: 100, y: 100 },
        { width: 800, height: 600 },
        { width: 400, height: 300 },
      ),
    ).toEqual({ x: 12, y: 12 });
  });

  it("persists, reads, and clears the floating control position safely", () => {
    const storage = memoryStorage();
    expect(readFloatingControlPosition(storage)).toBeNull();
    writeFloatingControlPosition({ x: 120, y: 240 }, storage);
    expect(readFloatingControlPosition(storage)).toEqual({ x: 120, y: 240 });
    expect(storage.getItem(READ_ALOUD_POSITION_STORAGE_KEY)).toContain("120");

    clearFloatingControlPosition(storage);
    expect(readFloatingControlPosition(storage)).toBeNull();
  });

  it("ignores malformed stored positions", () => {
    const storage = memoryStorage();
    storage.setItem(READ_ALOUD_POSITION_STORAGE_KEY, "{not json");
    expect(readFloatingControlPosition(storage)).toBeNull();
    storage.setItem(READ_ALOUD_POSITION_STORAGE_KEY, JSON.stringify({ x: "10", y: 20 }));
    expect(readFloatingControlPosition(storage)).toBeNull();
  });
});

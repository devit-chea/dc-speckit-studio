import { describe, expect, it } from "vitest";
import {
  formatDictationShortcutLabel,
  isDictationShortcutEvent,
  type DictationShortcutEvent,
} from "./dictation-shortcut.js";

function key(overrides: Partial<DictationShortcutEvent> = {}): DictationShortcutEvent {
  return {
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    code: "Space",
    key: " ",
    ...overrides,
  };
}

describe("dictation keyboard shortcut", () => {
  it("matches Cmd+Shift+Space on macOS and Ctrl+Shift+Space elsewhere", () => {
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true }), "mac")).toBe(true);
    expect(isDictationShortcutEvent(key({ ctrlKey: true, shiftKey: true }), "other")).toBe(true);
    expect(isDictationShortcutEvent(key({ ctrlKey: true, shiftKey: true }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true }), "other")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, altKey: true }), "mac")).toBe(false);
  });

  it("matches by physical Space code or key fallback and ignores repeat/IME composition", () => {
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, code: "", key: " " }), "mac")).toBe(true);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, code: "", key: "" }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, repeat: true }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, isComposing: true }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, keyCode: 229 }), "mac")).toBe(false);
    expect(isDictationShortcutEvent(key({ metaKey: true, shiftKey: true, code: "KeyD", key: "d" }), "mac")).toBe(false);
  });

  it("formats platform shortcut labels", () => {
    expect(formatDictationShortcutLabel("mac")).toBe("⌘⇧Space");
    expect(formatDictationShortcutLabel("other")).toBe("Ctrl+Shift+Space");
  });
});

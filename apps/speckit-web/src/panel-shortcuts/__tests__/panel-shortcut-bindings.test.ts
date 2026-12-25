import { describe, expect, it } from "vitest";
import {
  detectShortcutPlatform,
  formatShortcutLabel,
  formatTooltipWithShortcut,
  isBlockingOverlayActive,
  matchPanelShortcutEvent,
} from "../panel-shortcut-bindings";

describe("panel-shortcut-bindings", () => {
  describe("detectShortcutPlatform", () => {
    it("should detect macOS from platform or userAgent", () => {
      expect(detectShortcutPlatform({ platform: "MacIntel", userAgent: "" })).toBe("mac");
      expect(detectShortcutPlatform({ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)" })).toBe("mac");
    });

    it("should detect non-macOS platforms as other", () => {
      expect(detectShortcutPlatform({ platform: "Win32", userAgent: "Windows NT 10.0" })).toBe("other");
      expect(detectShortcutPlatform({ platform: "Linux x86_64", userAgent: "X11; Linux" })).toBe("other");
    });
  });

  describe("formatShortcutLabel & formatTooltipWithShortcut", () => {
    it("should format macOS shortcut labels with symbols", () => {
      expect(formatShortcutLabel("toggle-left-panel", "mac")).toBe("⌘B");
      expect(formatShortcutLabel("toggle-right-panel", "mac")).toBe("⌥⌘B");
      expect(formatShortcutLabel("toggle-zen-mode", "mac")).toBe("⌘.");
      expect(formatShortcutLabel("toggle-primary-nav", "mac")).toBe("⇧⌘\\");
      expect(formatTooltipWithShortcut("Hide inspector", "toggle-right-panel", "mac")).toBe("Hide inspector (⌥⌘B)");
    });

    it("should format Windows/Linux shortcut labels with Ctrl/Alt/Shift", () => {
      expect(formatShortcutLabel("toggle-left-panel", "other")).toBe("Ctrl+B");
      expect(formatShortcutLabel("toggle-right-panel", "other")).toBe("Ctrl+Alt+B");
      expect(formatShortcutLabel("toggle-zen-mode", "other")).toBe("Ctrl+.");
      expect(formatShortcutLabel("toggle-primary-nav", "other")).toBe("Ctrl+Shift+\\");
      expect(formatTooltipWithShortcut("Hide inspector", "toggle-right-panel", "other")).toBe(
        "Hide inspector (Ctrl+Alt+B)",
      );
    });
  });

  describe("matchPanelShortcutEvent", () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false };

    it("should match macOS shortcuts via physical key codes including Option+Cmd+B dead-key ∫", () => {
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, code: "KeyB", key: "b" }, "mac")).toBe(
        "toggle-left-panel",
      );
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, altKey: true, code: "KeyB", key: "∫" }, "mac")).toBe(
        "toggle-right-panel",
      );
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, code: "Period", key: "." }, "mac")).toBe(
        "toggle-zen-mode",
      );
      expect(
        matchPanelShortcutEvent({ ...base, metaKey: true, shiftKey: true, code: "Backslash", key: "|" }, "mac"),
      ).toBe("toggle-primary-nav");
    });

    it("should match Windows/Linux shortcuts using Ctrl modifier", () => {
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, code: "KeyB", key: "b" }, "other")).toBe(
        "toggle-left-panel",
      );
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, altKey: true, code: "KeyB", key: "b" }, "other")).toBe(
        "toggle-right-panel",
      );
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, code: "Period", key: "." }, "other")).toBe(
        "toggle-zen-mode",
      );
      expect(
        matchPanelShortcutEvent({ ...base, ctrlKey: true, shiftKey: true, code: "Backslash", key: "|" }, "other"),
      ).toBe("toggle-primary-nav");
    });

    it("should support fallback key matching when synthetic events omit code", () => {
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, altKey: true, key: "∫" }, "mac")).toBe(
        "toggle-right-panel",
      );
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, shiftKey: true, key: "\\" }, "other")).toBe(
        "toggle-primary-nav",
      );
    });

    it("should NEVER collide with Cmd+\\ (Markdown Split), Shift+Cmd+B (Bookmarks Bar), Cmd+K, or Emacs Ctrl+B on macOS", () => {
      // Cmd+\ without Shift belongs to MarkdownStudio split view
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, code: "Backslash", key: "\\" }, "mac")).toBeNull();
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, code: "Backslash", key: "\\" }, "other")).toBeNull();
      // Shift+Cmd+B belongs to browser Bookmarks Bar
      expect(
        matchPanelShortcutEvent({ ...base, metaKey: true, shiftKey: true, code: "KeyB", key: "B" }, "mac"),
      ).toBeNull();
      // Emacs Ctrl+B on macOS text fields must not be hijacked
      expect(matchPanelShortcutEvent({ ...base, ctrlKey: true, code: "KeyB", key: "b" }, "mac")).toBeNull();
      // Command Palette Cmd+K
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, code: "KeyK", key: "k" }, "mac")).toBeNull();
    });

    it("should suppress shortcuts during IME composition or key repeat", () => {
      expect(
        matchPanelShortcutEvent({ ...base, metaKey: true, code: "KeyB", key: "b", isComposing: true }, "mac"),
      ).toBeNull();
      expect(
        matchPanelShortcutEvent({ ...base, metaKey: true, code: "KeyB", key: "b", keyCode: 229 }, "mac"),
      ).toBeNull();
      expect(matchPanelShortcutEvent({ ...base, metaKey: true, code: "KeyB", key: "b", repeat: true }, "mac")).toBeNull();
    });
  });

  describe("isBlockingOverlayActive", () => {
    it("should return false when no fullscreen or modal overlay is present", () => {
      expect(isBlockingOverlayActive(null)).toBe(false);
      expect(
        isBlockingOverlayActive({
          fullscreenElement: null,
          querySelector: () => null,
        }),
      ).toBe(false);
    });

    it("should NOT block when only closed Astryx <dialog aria-modal='true'> elements exist in the DOM", () => {
      const queries: string[] = [];
      const active = isBlockingOverlayActive({
        fullscreenElement: null,
        querySelector: (selector: string) => {
          queries.push(selector);
          // Simulate a closed <dialog aria-modal="true"> (has aria-modal, does NOT have [open], IS a dialog)
          const matchesOpenDialog = selector.includes("dialog[open]") ? false : false;
          const matchesAnyAriaModalIncludingClosedDialog =
            selector.includes('[aria-modal="true"]') && !selector.includes(":not(dialog)");
          return matchesOpenDialog || matchesAnyAriaModalIncludingClosedDialog ? ({} as Element) : null;
        },
      });
      expect(active).toBe(false);
      expect(queries[0]).toContain("dialog[open]");
      expect(queries[0]).toContain('[aria-modal="true"]:not(dialog)');
    });

    it("should return true when fullscreenElement, an open <dialog open>, or a non-dialog aria-modal overlay is present", () => {
      expect(
        isBlockingOverlayActive({
          fullscreenElement: {} as Element,
          querySelector: () => null,
        }),
      ).toBe(true);
      expect(
        isBlockingOverlayActive({
          fullscreenElement: null,
          querySelector: (selector: string) => (selector.includes("dialog[open]") ? ({} as Element) : null),
        }),
      ).toBe(true);
      expect(
        isBlockingOverlayActive({
          fullscreenElement: null,
          querySelector: (selector: string) =>
            selector.includes('[aria-modal="true"]:not(dialog)') ? ({} as Element) : null,
        }),
      ).toBe(true);
    });
  });
});

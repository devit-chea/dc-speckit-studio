import { detectShortcutPlatform, type ShortcutPlatform } from "../../../panel-shortcuts/panel-shortcut-bindings.js";

export type DictationShortcutEvent = Pick<
  KeyboardEvent,
  "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
> & {
  code?: string;
  key?: string;
  isComposing?: boolean;
  keyCode?: number;
  repeat?: boolean;
};

export function formatDictationShortcutLabel(
  platform: ShortcutPlatform = detectDictationShortcutPlatform(),
): string {
  return platform === "mac" ? "⌘⇧Space" : "Ctrl+Shift+Space";
}

function detectDictationShortcutPlatform(): ShortcutPlatform {
  if (typeof navigator === "undefined") return "mac";
  return detectShortcutPlatform({
    platform: navigator.platform ?? "",
    userAgent: navigator.userAgent ?? "",
  });
}

/**
 * Matches the composer dictation chord: Cmd+Shift+Space on macOS, Ctrl+Shift+Space elsewhere.
 * Uses physical code so it survives macOS Option/Shifted key character variations, and
 * suppresses IME composition and key-repeat auto-fire.
 */
export function isDictationShortcutEvent(
  event: DictationShortcutEvent,
  platform: ShortcutPlatform = detectDictationShortcutPlatform(),
): boolean {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return false;
  const primary = platform === "mac"
    ? Boolean(event.metaKey) && !event.ctrlKey
    : Boolean(event.ctrlKey) && !event.metaKey;
  if (!primary || !event.shiftKey || event.altKey) return false;
  const code = event.code ?? "";
  const key = (event.key ?? "").toLowerCase();
  return code === "Space" || key === " " || key === "spacebar" || key === "space";
}

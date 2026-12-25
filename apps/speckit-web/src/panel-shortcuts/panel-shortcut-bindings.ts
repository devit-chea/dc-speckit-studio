export type PanelSlot = "primary-nav" | "left-sub-panel" | "right-sub-panel" | "nested-outline";

export type PanelShortcutAction =
  | "toggle-left-panel"
  | "toggle-right-panel"
  | "toggle-zen-mode"
  | "toggle-primary-nav";

export type ShortcutPlatform = "mac" | "other";

export interface PanelShortcutBinding {
  readonly action: PanelShortcutAction;
  readonly code: "KeyB" | "Period" | "Backslash";
  readonly fallbackKeys: readonly string[];
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly macLabel: string;
  readonly otherLabel: string;
  readonly description: string;
}

export const PANEL_SHORTCUT_BINDINGS: readonly PanelShortcutBinding[] = [
  {
    action: "toggle-left-panel",
    code: "KeyB",
    fallbackKeys: ["b"],
    altKey: false,
    shiftKey: false,
    macLabel: "⌘B",
    otherLabel: "Ctrl+B",
    description: "Show or hide left sub-sidebar panel",
  },
  {
    action: "toggle-right-panel",
    code: "KeyB",
    fallbackKeys: ["b", "∫"],
    altKey: true,
    shiftKey: false,
    macLabel: "⌥⌘B",
    otherLabel: "Ctrl+Alt+B",
    description: "Show or hide right sub-sidebar panel",
  },
  {
    action: "toggle-zen-mode",
    code: "Period",
    fallbackKeys: ["."],
    altKey: false,
    shiftKey: false,
    macLabel: "⌘.",
    otherLabel: "Ctrl+.",
    description: "Zen mode (collapse or restore sub-sidebar panels)",
  },
  {
    action: "toggle-primary-nav",
    code: "Backslash",
    fallbackKeys: ["\\", "|"],
    altKey: false,
    shiftKey: true,
    macLabel: "⇧⌘\\",
    otherLabel: "Ctrl+Shift+\\",
    description: "Collapse or expand primary navigation sidebar",
  },
] as const;

const BINDING_BY_ACTION: Readonly<Record<PanelShortcutAction, PanelShortcutBinding>> = {
  "toggle-left-panel": PANEL_SHORTCUT_BINDINGS[0]!,
  "toggle-right-panel": PANEL_SHORTCUT_BINDINGS[1]!,
  "toggle-zen-mode": PANEL_SHORTCUT_BINDINGS[2]!,
  "toggle-primary-nav": PANEL_SHORTCUT_BINDINGS[3]!,
};

const MAC_PATTERN = /mac|iphone|ipad|ipod/i;

export function detectShortcutPlatform(
  nav: Pick<Navigator, "platform" | "userAgent"> | null | undefined = typeof navigator !== "undefined"
    ? navigator
    : undefined,
): ShortcutPlatform {
  if (!nav) return "mac";
  const hint = `${nav.platform ?? ""} ${nav.userAgent ?? ""}`;
  return MAC_PATTERN.test(hint) ? "mac" : "other";
}

export function getPanelShortcutBinding(action: PanelShortcutAction): PanelShortcutBinding {
  return BINDING_BY_ACTION[action];
}

export function formatShortcutLabel(
  action: PanelShortcutAction,
  platform: ShortcutPlatform = detectShortcutPlatform(),
): string {
  const binding = BINDING_BY_ACTION[action];
  return platform === "mac" ? binding.macLabel : binding.otherLabel;
}

export function formatTooltipWithShortcut(
  text: string,
  action: PanelShortcutAction,
  platform: ShortcutPlatform = detectShortcutPlatform(),
): string {
  return `${text} (${formatShortcutLabel(action, platform)})`;
}

export type PanelShortcutKeyEvent = Pick<
  KeyboardEvent,
  "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
> & {
  code?: string;
  key?: string;
  isComposing?: boolean;
  keyCode?: number;
  repeat?: boolean;
};

/**
 * Matches a keyboard event against Studio's canonical panel shortcut chords.
 * Uses physical key codes so macOS Option+key dead-key characters (e.g. Option+B -> "∫")
 * match reliably across keyboard layouts, while suppressing IME composition and key repeats.
 */
export function matchPanelShortcutEvent(
  event: PanelShortcutKeyEvent,
  platform: ShortcutPlatform = detectShortcutPlatform(),
): PanelShortcutAction | null {
  if (event.isComposing || event.keyCode === 229 || event.repeat) {
    return null;
  }

  const hasPrimaryModifier =
    platform === "mac"
      ? Boolean(event.metaKey) && !event.ctrlKey
      : Boolean(event.ctrlKey) && !event.metaKey;
  if (!hasPrimaryModifier) {
    return null;
  }

  const eventCode = event.code ?? "";
  const eventKey = (event.key ?? "").toLowerCase();

  for (const binding of PANEL_SHORTCUT_BINDINGS) {
    if (Boolean(event.altKey) !== binding.altKey) continue;
    if (Boolean(event.shiftKey) !== binding.shiftKey) continue;

    if (eventCode) {
      if (eventCode === binding.code) return binding.action;
    } else if (binding.fallbackKeys.includes(eventKey)) {
      return binding.action;
    }
  }

  return null;
}

/**
 * Returns true when an OPEN modal dialog, Command Palette, Settings dialog, or fullscreen canvas
 * overlay is active so workspace panel shortcuts do not toggle obscured background panels.
 *
 * Note: Astryx `<Dialog isOpen={false}>` keeps a closed `<dialog aria-modal="true">` mounted in
 * the DOM (toggling the native `open` attribute via `showModal()`/`close()`), so `<dialog>`
 * elements must only block when `dialog[open]` is present.
 */
export function isBlockingOverlayActive(
  doc: Pick<Document, "fullscreenElement" | "querySelector"> | null | undefined = typeof document !== "undefined"
    ? document
    : undefined,
): boolean {
  if (!doc) return false;
  if (doc.fullscreenElement) return true;
  return Boolean(
    doc.querySelector(
      'dialog[open], [aria-modal="true"]:not(dialog):not([hidden]):not([aria-hidden="true"])',
    ),
  );
}

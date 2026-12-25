import { Kbd } from "@astryxdesign/core/Kbd";
import {
  CornerDownLeft,
  Focus,
  type LucideIcon,
  Maximize2,
  Mic,
  PanelLeft,
  PanelRight,
  Save,
  Search,
  Sidebar,
  Slash,
  Square,
} from "lucide-react";
import { formatDictationShortcutLabel } from "../agent/dictation/dictation-shortcut";
import {
  detectShortcutPlatform,
  formatShortcutLabel,
  getPanelShortcutBinding,
  type ShortcutPlatform,
} from "../../panel-shortcuts/panel-shortcut-bindings";
import { SettingsCard, SettingsRow } from "./settings-primitives";

export interface ShortcutEntry {
  readonly keys: string;
  readonly action: string;
  readonly icon: LucideIcon;
}

export function buildShortcutsList(
  platform: ShortcutPlatform = detectShortcutPlatform(),
): readonly ShortcutEntry[] {
  const mod = platform === "mac" ? "⌘" : "Ctrl+";
  return [
    { keys: `${mod}K`, action: "Search, jump to a page, or run a Spec Kit phase", icon: Search },
    { keys: "Enter", action: "Send a message to the agent", icon: CornerDownLeft },
    { keys: "Esc", action: "Stop the agent while it's working", icon: Square },
    { keys: "/", action: "Spec Kit commands in the message box", icon: Slash },
    {
      keys: formatDictationShortcutLabel(platform),
      action: "Start or stop dictation in the agent composer",
      icon: Mic,
    },
    { keys: "S", action: "Open Spaces for this project", icon: Maximize2 },
    {
      keys: formatShortcutLabel("toggle-left-panel", platform),
      action: getPanelShortcutBinding("toggle-left-panel").description,
      icon: PanelLeft,
    },
    {
      keys: formatShortcutLabel("toggle-right-panel", platform),
      action: getPanelShortcutBinding("toggle-right-panel").description,
      icon: PanelRight,
    },
    {
      keys: formatShortcutLabel("toggle-zen-mode", platform),
      action: getPanelShortcutBinding("toggle-zen-mode").description,
      icon: Focus,
    },
    {
      keys: formatShortcutLabel("toggle-primary-nav", platform),
      action: getPanelShortcutBinding("toggle-primary-nav").description,
      icon: Sidebar,
    },
    { keys: `${mod}S`, action: "Save the open document", icon: Save },
  ];
}

export function ShortcutsPanel({ platform }: { platform?: ShortcutPlatform } = {}) {
  const shortcuts = buildShortcutsList(platform);
  return (
    <SettingsCard title="Shortcuts">
      {shortcuts.map((shortcut) => (
        <SettingsRow
          key={shortcut.keys}
          title={shortcut.action}
          icon={shortcut.icon}
          control={<Kbd keys={shortcut.keys} />}
        />
      ))}
    </SettingsCard>
  );
}

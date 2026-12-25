import {
  Bot,
  Columns3,
  Gauge,
  Keyboard,
  KeyRound,
  ListTree,
  type LucideIcon,
  MessageSquare,
  Mic,
  Palette,
  Plug,
  Server,
  Sparkles,
  Terminal,
  Volume2,
} from "lucide-react";

export type SettingsSectionId =
  | "appearance"
  | "chat"
  | "dictation"
  | "read-aloud"
  | "harnesses"
  | "usage"
  | "connection"
  | "shortcuts";

export interface PanelConfig {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
}

export interface SearchableSetting {
  title: string;
  description: string;
  panel: SettingsSectionId;
  icon: LucideIcon;
}

export const PANEL_GROUPS: readonly { label: string; panels: readonly PanelConfig[] }[] = [
  {
    label: "Preferences",
    panels: [
      {
        id: "appearance",
        label: "Appearance",
        description: "Theme and visual preferences for this browser.",
        icon: Palette,
      },
      {
        id: "chat",
        label: "Chat",
        description: "Conversation layout, agent activity previews, and automatic session naming.",
        icon: MessageSquare,
      },
      {
        id: "dictation",
        label: "Voice dictation",
        description: "Choose the local Hex speech model used for agent composer dictation.",
        icon: Mic,
      },
      {
        id: "read-aloud",
        label: "Read aloud",
        description: "Enable local Kokoro read-aloud for agent responses and Spaces documents, and choose voice and speed.",
        icon: Volume2,
      },
    ],
  },
  {
    label: "Workspace",
    panels: [
      {
        id: "harnesses",
        label: "ACP Harnesses",
        description: "Enable built-in agents, install harnesses from the ACP Registry, or register local ACP commands.",
        icon: Bot,
      },
      {
        id: "usage",
        label: "Harness usage",
        description: "Quota windows, reset timers, and local token usage across connected harnesses.",
        icon: Gauge,
      },
      {
        id: "connection",
        label: "Connection",
        description: "Active endpoints and credentials for Spec Kit Studio services.",
        icon: Plug,
      },
      {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        description: "Navigate workspaces and control the agent from the keyboard.",
        icon: Keyboard,
      },
    ],
  },
];

export const PANELS: readonly PanelConfig[] = PANEL_GROUPS.flatMap((group) => group.panels);

export const PANEL_BY_ID: Record<SettingsSectionId, PanelConfig> = Object.fromEntries(
  PANELS.map((panel) => [panel.id, panel]),
) as Record<SettingsSectionId, PanelConfig>;

export const SEARCHABLE_SETTINGS: readonly SearchableSetting[] = [
  {
    title: "Color theme",
    description: "Switch between light and dark interface",
    panel: "appearance",
    icon: Palette,
  },
  {
    title: "Conversation width",
    description: "Default, wide, or full width agent chat layout",
    panel: "chat",
    icon: Columns3,
  },
  {
    title: "Agent activity preview",
    description: "Always expanded, always collapsed, or auto-collapse when a turn ends",
    panel: "chat",
    icon: ListTree,
  },
  {
    title: "Automatic session titles",
    description: "Generate short sidebar titles in the background",
    panel: "chat",
    icon: Sparkles,
  },
  {
    title: "Voice dictation",
    description: "Enable or disable agent composer voice dictation, saved in this browser",
    panel: "dictation",
    icon: Mic,
  },
  {
    title: "Voice dictation model",
    description: "Choose the local Hex speech model used for agent composer dictation",
    panel: "dictation",
    icon: Mic,
  },
  {
    title: "Read aloud",
    description: "Enable or disable local Kokoro read-aloud, voice, and speed",
    panel: "read-aloud",
    icon: Volume2,
  },
  {
    title: "Dictation shortcut",
    description: "Start or stop dictation in the agent composer with the keyboard",
    panel: "shortcuts",
    icon: Mic,
  },
  {
    title: "ACP Harnesses",
    description: "Enable, disable, or uninstall built-in, registry, and local ACP agents",
    panel: "harnesses",
    icon: Bot,
  },
  {
    title: "ACP Registry",
    description: "Search and install agents from the official ACP Registry",
    panel: "harnesses",
    icon: Bot,
  },
  {
    title: "Local ACP command",
    description: "Add a custom local ACP executable, arguments, and environment variables",
    panel: "harnesses",
    icon: Terminal,
  },
  {
    title: "Harness usage & quotas",
    description: "5-hour and weekly limits, reset timers, and local token spend across harnesses",
    panel: "usage",
    icon: Gauge,
  },
  {
    title: "Service endpoints",
    description: "speckit-rest, agent gateway, and sandbox URLs",
    panel: "connection",
    icon: Server,
  },
  {
    title: "Bearer token",
    description: "Browser-wide authentication token for Spec Kit Studio services",
    panel: "connection",
    icon: KeyRound,
  },
  {
    title: "Keyboard shortcuts",
    description: "Command palette, agent controls, and Spaces keys",
    panel: "shortcuts",
    icon: Keyboard,
  },
];

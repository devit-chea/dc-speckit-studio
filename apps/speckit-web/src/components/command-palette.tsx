import { CommandPalette as AstryxCommandPalette } from "@astryxdesign/core/CommandPalette";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StackItem } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { createStaticSource, type SearchableItem } from "@astryxdesign/core/Typeahead";
import type { GroupInfo, ProjectInfo } from "@speckit-studio/client/browser";
import {
  ArrowLeft,
  Box,
  Bot,
  Code2,
  FileText,
  Focus,
  FolderGit2,
  FolderKanban,
  Lock,
  Maximize2,
  Moon,
  PanelLeft,
  PanelRight,
  Shield,
  Sidebar,
  SlidersHorizontal,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";
import {
  useStudioPanelRegistry,
  type StudioPanelRegistryApi,
} from "../panel-shortcuts/panel-registry-context";
import { formatShortcutLabel, type ShortcutPlatform } from "../panel-shortcuts/panel-shortcut-bindings";
import { docPathLabel, type ProjectSection, type SandboxSection, type WorkspaceDoc } from "../routes";
import type { SddStatusData } from "../utils/sdd-status";

interface PaletteAux {
  group: "Files" | "Panels" | "Navigation" | "Sandbox" | "Groups" | "Projects";
  hint?: string;
  icon: ReactNode;
  onSelect: () => void;
}

type PaletteEntry = SearchableItem<PaletteAux>;

/** Mirrors the project sections in the side nav so the palette and nav read the same. */
const SECTIONS: { id: ProjectSection; label: string; hint: string; icon: LucideIcon }[] = [
  { id: "agent", label: "Agent", hint: "Chat with a coding agent over ACP", icon: Bot },
];

const SANDBOX_ITEMS: { id: SandboxSection; label: string; hint: string; icon: LucideIcon }[] = [
  { id: "sandboxes", label: "Sandboxes", hint: "Create, inspect, exec, and manage Docker sandboxes", icon: Box },
  { id: "policy", label: "Network Policy", hint: "Global preset and outbound allow/deny rules", icon: Shield },
  { id: "secrets", label: "Sandbox Secrets", hint: "Manage service secret metadata", icon: Lock },
  { id: "settings", label: "Sandbox Settings", hint: "Inspect and override sbx runtime settings", icon: SlidersHorizontal },
];

export interface PanelPaletteActionDescriptor {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly iconKind: "left" | "right" | "zen" | "primary-nav";
  readonly onSelect: () => void;
}

/** Builds contextual Command Palette panel toggle actions for currently registered slots only. */
export function buildPanelPaletteActions(
  panelRegistry: StudioPanelRegistryApi,
  platform?: ShortcutPlatform,
): PanelPaletteActionDescriptor[] {
  const actions: PanelPaletteActionDescriptor[] = [];

  const leftPanel = panelRegistry.panels["left-sub-panel"];
  if (leftPanel) {
    actions.push({
      id: "panel:toggle-left",
      label: `${leftPanel.isOpen ? "Hide" : "Show"} ${leftPanel.label}`,
      hint: formatShortcutLabel("toggle-left-panel", platform),
      iconKind: "left",
      onSelect: () => panelRegistry.executeAction("toggle-left-panel"),
    });
  }

  const rightPanel = panelRegistry.panels["right-sub-panel"];
  if (rightPanel) {
    actions.push({
      id: "panel:toggle-right",
      label: `${rightPanel.isOpen ? "Hide" : "Show"} ${rightPanel.label}`,
      hint: formatShortcutLabel("toggle-right-panel", platform),
      iconKind: "right",
      onSelect: () => panelRegistry.executeAction("toggle-right-panel"),
    });
  }

  if (panelRegistry.hasZenPanels) {
    actions.push({
      id: "panel:toggle-zen",
      label: panelRegistry.isZen ? "Exit Zen Mode" : "Enter Zen Mode",
      hint: formatShortcutLabel("toggle-zen-mode", platform),
      iconKind: "zen",
      onSelect: () => panelRegistry.executeAction("toggle-zen-mode"),
    });
  }

  const primaryNav = panelRegistry.panels["primary-nav"];
  if (primaryNav) {
    actions.push({
      id: "panel:toggle-primary-nav",
      label: `${primaryNav.isOpen ? "Collapse" : "Expand"} ${primaryNav.label}`,
      hint: formatShortcutLabel("toggle-primary-nav", platform),
      iconKind: "primary-nav",
      onSelect: () => panelRegistry.executeAction("toggle-primary-nav"),
    });
  }

  return actions;
}

const PANEL_ACTION_ICON: Record<PanelPaletteActionDescriptor["iconKind"], LucideIcon> = {
  left: PanelLeft,
  right: PanelRight,
  zen: Focus,
  "primary-nav": Sidebar,
};

interface CommandPaletteProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectInfo[];
  groups?: GroupInfo[];
  selectedProjectId: string | null;
  sddStatus: SddStatusData | null;
  page: "detail" | "spaces" | "sandbox" | "project-code";
  colorMode: "light" | "dark";
  onSelectProject: (id: string) => void;
  onSelectGroup?: (id: string) => void;
  onOpenSpaces: (projectId: string, doc?: WorkspaceDoc) => void;
  onOpenCode?: (projectId: string) => void;
  onOpenDetail: (projectId: string, tab?: string) => void;
  onOpenSandbox: (section: SandboxSection) => void;
  onToggleColorMode: () => void;
}

export function CommandPalette({
  isOpen,
  onOpenChange,
  projects,
  groups = [],
  selectedProjectId,
  sddStatus,
  page,
  colorMode,
  onSelectProject,
  onSelectGroup,
  onOpenSpaces,
  onOpenCode,
  onOpenDetail,
  onOpenSandbox,
  onToggleColorMode,
}: CommandPaletteProps) {
  const panelRegistry = useStudioPanelRegistry();

  const items = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];

    for (const action of buildPanelPaletteActions(panelRegistry)) {
      const ActionIcon = PANEL_ACTION_ICON[action.iconKind];
      list.push({
        id: action.id,
        label: action.label,
        auxiliaryData: {
          group: "Panels",
          hint: action.hint,
          icon: <Icon icon={ActionIcon} size="xsm" color="secondary" />,
          onSelect: action.onSelect,
        },
      });
    }

    if (selectedProjectId) {
      list.push({
        id: "file:constitution",
        label: "constitution.md",
        auxiliaryData: {
          group: "Files",
          hint: docPathLabel({ kind: "constitution" }),
          icon: <Icon icon={FileText} size="xsm" color="secondary" />,
          onSelect: () => onOpenSpaces(selectedProjectId, { kind: "constitution" }),
        },
      });

      for (const feat of sddStatus?.features ?? []) {
        for (const file of feat.files) {
          const doc: WorkspaceDoc = { kind: "feature", feature: feat.id, file };
          list.push({
            id: `file:${feat.id}:${file}`,
            label: `${feat.id}/${file}`,
            auxiliaryData: {
              group: "Files",
              hint: feat.active ? "active feature" : "specs",
              icon: <Icon icon={FileText} size="xsm" color="secondary" />,
              onSelect: () => onOpenSpaces(selectedProjectId, doc),
            },
          });
        }
      }

      list.push({
        id: "file:hooks",
        label: "extensions.yml",
        auxiliaryData: {
          group: "Files",
          hint: ".specify/extensions.yml",
          icon: <Icon icon={FileText} size="xsm" color="secondary" />,
          onSelect: () => onOpenSpaces(selectedProjectId, { kind: "hooks" }),
        },
      });

      if (page !== "project-code" && onOpenCode) {
        list.push({
          id: "nav:code-ide",
          label: "Open Read-Only IDE",
          auxiliaryData: {
            group: "Navigation",
            hint: "Browse full source tree, search, and review Git diffs",
            icon: <Icon icon={Code2} size="xsm" color="secondary" />,
            onSelect: () => onOpenCode(selectedProjectId),
          },
        });
      }

      if (page === "detail") {
        list.push({
          id: "nav:spaces",
          label: "Open Spaces",
          auxiliaryData: {
            group: "Navigation",
            hint: "Full-viewport Markdown & SDD editor",
            icon: <Icon icon={Maximize2} size="xsm" color="secondary" />,
            onSelect: () => onOpenSpaces(selectedProjectId),
          },
        });
      } else {
        list.push({
          id: "nav:detail",
          label: "Back to Project Dashboard",
          auxiliaryData: {
            group: "Navigation",
            hint: "Agent chat",
            icon: <Icon icon={ArrowLeft} size="xsm" color="secondary" />,
            onSelect: () => onOpenDetail(selectedProjectId, "agent"),
          },
        });
      }

      for (const section of SECTIONS) {
        list.push({
          id: `nav:section:${section.id}`,
          label: `Go to ${section.label}`,
          auxiliaryData: {
            group: "Navigation",
            hint: section.hint,
            icon: <Icon icon={section.icon} size="xsm" color="secondary" />,
            onSelect: () => onOpenDetail(selectedProjectId, section.id),
          },
        });
      }

    }

    for (const item of SANDBOX_ITEMS) {
      list.push({
        id: `nav:sandbox:${item.id}`,
        label: `Go to ${item.label}`,
        auxiliaryData: {
          group: "Sandbox",
          hint: item.hint,
          icon: <Icon icon={item.icon} size="xsm" color="secondary" />,
          onSelect: () => onOpenSandbox(item.id),
        },
      });
    }

    list.push({
      id: "nav:theme",
      label: colorMode === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
      auxiliaryData: {
        group: "Navigation",
        hint: "Astryx theme",
        icon: <Icon icon={colorMode === "dark" ? Sun : Moon} size="xsm" color="secondary" />,
        onSelect: onToggleColorMode,
      },
    });

    if (onSelectGroup) {
      for (const g of groups) {
        list.push({
          id: `group:${g.id}`,
          label: g.name,
          auxiliaryData: {
            group: "Groups",
            hint: `${g.members.length} linked ${g.members.length === 1 ? "project" : "projects"}`,
            icon: <Icon icon={FolderKanban} size="xsm" color="secondary" />,
            onSelect: () => onSelectGroup(g.id),
          },
        });
      }
    }

    for (const p of projects) {
      list.push({
        id: `proj:${p.id}`,
        label: p.id,
        auxiliaryData: {
          group: "Projects",
          hint: p.path,
          icon: <Icon icon={FolderGit2} size="xsm" color="secondary" />,
          onSelect: () => onSelectProject(p.id),
        },
      });
    }

    return list;
  }, [
    colorMode,
    groups,
    onOpenDetail,
    onOpenSpaces,
    onOpenSandbox,
    onSelectGroup,
    onSelectProject,
    onToggleColorMode,
    page,
    panelRegistry,
    projects,
    sddStatus,
    selectedProjectId,
  ]);

  const searchSource = useMemo(
    () =>
      createStaticSource(items, {
        keywords: (item) => [item.auxiliaryData?.group ?? "", item.auxiliaryData?.hint ?? ""],
      }),
    [items],
  );

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  return (
    <AstryxCommandPalette
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      searchSource={searchSource}
      label="Spec Kit Command Palette"
      emptySearchText="No matching files, phases, or commands"
      onValueChange={(id) => {
        const match = itemMap.get(id);
        if (match) {
          onOpenChange(false);
          match.auxiliaryData?.onSelect();
        }
      }}
      renderItem={(item) => (
        <HStack gap={2} align="center">
          {item.auxiliaryData?.icon}
          <StackItem size="fill">
            <HStack gap={2} align="center">
              <Text size="sm" weight="medium" maxLines={1}>
                {item.label}
              </Text>
              {item.auxiliaryData?.hint && (
                <Text type="supporting" size="xsm" color="secondary" maxLines={1}>
                  {item.auxiliaryData.hint}
                </Text>
              )}
            </HStack>
          </StackItem>
          {item.auxiliaryData?.group && (
            <Text type="supporting" size="xsm" color="secondary">
              {item.auxiliaryData.group}
            </Text>
          )}
        </HStack>
      )}
    />
  );
}

import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { LayoutHeader } from "@astryxdesign/core/Layout";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { Eye, Maximize, Minimize, Moon, PanelLeft, PanelRight, RefreshCw, Sun } from "lucide-react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";

const SHARED_SLOTS = ["spec.md", "plan.md", "tasks.md"] as const;
export type SharedArtifactSlot = (typeof SHARED_SLOTS)[number];

const SHARED_SLOT_LABELS: Record<SharedArtifactSlot, string> = {
  "spec.md": "Spec",
  "plan.md": "Plan",
  "tasks.md": "Tasks",
};

interface SharedSpacesTopBarProps {
  projectName: string;
  feature: string;
  files: string[];
  activeFile: string | null;
  onSelectFile: (file: string) => void;
  canReload: boolean;
  onReload: () => void;
  isZen: boolean;
  onToggleZen: () => void;
  isNavigatorOpen: boolean;
  onToggleNavigator: () => void;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  colorMode: "light" | "dark";
  onToggleColorMode: () => void;
}

export function SharedSpacesTopBar(props: SharedSpacesTopBarProps) {
  const activeSlot = SHARED_SLOTS.includes(props.activeFile as SharedArtifactSlot)
    ? (props.activeFile as SharedArtifactSlot)
    : "";

  return (
    <LayoutHeader hasDivider padding={0} label="Shared spaces toolbar">
      <Toolbar
        label="Shared spaces workspace"
        size="md"
        gap={2}
        startContent={
          <HStack gap={2} align="center">
            <Text weight="semibold" maxLines={1}>
              {props.projectName}
            </Text>
            <Text color="secondary">/</Text>
            <Text maxLines={1}>{props.feature}</Text>
            <Badge
              label="Read-only shared view"
              variant="info"
              icon={<Icon icon={Eye} size="xsm" />}
            />
          </HStack>
        }
        centerContent={
          <TabList
            value={activeSlot}
            onChange={(v) => {
              const target = v as SharedArtifactSlot;
              if (props.files.includes(target)) props.onSelectFile(target);
            }}
            size="sm"
          >
            {SHARED_SLOTS.map((slot) => {
              const exists = props.files.includes(slot);
              return (
                <Tab
                  key={slot}
                  value={slot}
                  label={SHARED_SLOT_LABELS[slot]}
                  endContent={
                    exists ? undefined : (
                      <StatusDot variant="neutral" label="Not created yet" tooltip="Not created yet" />
                    )
                  }
                />
              );
            })}
          </TabList>
        }
        endContent={
          <HStack gap={1} align="center">
            <IconButton
              label="Reload shared feature"
              tooltip="Reload"
              variant="ghost"
              isDisabled={!props.canReload}
              icon={<Icon icon={RefreshCw} size="sm" />}
              onClick={props.onReload}
            />
            <Divider orientation="vertical" />
            <IconButton
              label={formatTooltipWithShortcut(
                props.isNavigatorOpen ? "Hide documents panel" : "Show documents panel",
                "toggle-left-panel",
              )}
              tooltip={formatTooltipWithShortcut("Documents", "toggle-left-panel")}
              variant={props.isNavigatorOpen ? "secondary" : "ghost"}
              icon={<Icon icon={PanelLeft} size="sm" />}
              onClick={props.onToggleNavigator}
            />
            <IconButton
              label={formatTooltipWithShortcut(
                props.isSidebarOpen ? "Hide outline and tasks panel" : "Show outline and tasks panel",
                "toggle-right-panel",
              )}
              tooltip={formatTooltipWithShortcut("Outline & Tasks", "toggle-right-panel")}
              variant={props.isSidebarOpen ? "secondary" : "ghost"}
              icon={<Icon icon={PanelRight} size="sm" />}
              onClick={props.onToggleSidebar}
            />
            <IconButton
              label={formatTooltipWithShortcut(props.isZen ? "Exit zen mode" : "Zen mode", "toggle-zen-mode")}
              tooltip={formatTooltipWithShortcut(props.isZen ? "Exit zen" : "Zen", "toggle-zen-mode")}
              variant={props.isZen ? "secondary" : "ghost"}
              icon={<Icon icon={props.isZen ? Minimize : Maximize} size="sm" />}
              onClick={props.onToggleZen}
            />
            <IconButton
              label={props.colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              tooltip={props.colorMode === "dark" ? "Light mode" : "Dark mode"}
              variant="ghost"
              icon={<Icon icon={props.colorMode === "dark" ? Sun : Moon} size="sm" />}
              onClick={props.onToggleColorMode}
            />
          </HStack>
        }
      />
    </LayoutHeader>
  );
}

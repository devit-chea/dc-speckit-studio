import { ChatComposerDrawer } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector, type SelectorOptionData, type SelectorOptionType } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { GroupInfo, ProjectInfo } from "@speckit-studio/client/browser";
import { FolderGit2, FolderKanban } from "lucide-react";
import { useMemo } from "react";

import { formatWorkspaceTargetKey, type StagedWorkspaceTarget } from "./landing-transition";

const PROJECT_PREFIX = "project:";
const GROUP_PREFIX = "group:";
/** Structural width of each option row in the project picker menu so long paths truncate cleanly. */
const PROJECT_OPTION_WIDTH = 300;
const SEARCH_THRESHOLD = 5;

export type ProjectPickerTarget = StagedWorkspaceTarget;

export interface ComposerProjectDrawerProps {
  projects: readonly ProjectInfo[];
  groups?: readonly GroupInfo[];
  /** Currently staged workspace on `#/`, or null when none is selected yet. */
  selectedTarget?: ProjectPickerTarget | null;
  /** Locks workspace selection while the agent is spinning up the first session. */
  isDisabled?: boolean;
  /** Contextual helper/status text shown beside the selector. */
  statusText?: string;
  /** True while agent spin-up is active (announces status politely and shows trigger spinner). */
  isSpinningUp?: boolean;
  onSelectProject: (projectId: string) => void;
  onSelectGroup?: (groupId: string) => void;
}

export function parseProjectPickerValue(value: string | null | undefined): ProjectPickerTarget | null {
  if (!value) return null;
  if (value.startsWith(PROJECT_PREFIX)) {
    const id = value.slice(PROJECT_PREFIX.length);
    return id ? { kind: "project", id } : null;
  }
  if (value.startsWith(GROUP_PREFIX)) {
    const id = value.slice(GROUP_PREFIX.length);
    return id ? { kind: "group", id } : null;
  }
  return null;
}

export function buildProjectPickerOptions(
  projects: readonly ProjectInfo[],
  groups: readonly GroupInfo[] = [],
): SelectorOptionType[] {
  const sections: SelectorOptionType[] = [];
  if (projects.length > 0) {
    sections.push({
      type: "section",
      title: "Projects",
      options: projects.map((project) => ({
        value: `${PROJECT_PREFIX}${project.id}`,
        label: project.id,
        description: project.path,
      })),
    });
  }
  if (groups.length > 0) {
    sections.push({
      type: "section",
      title: "Groups",
      options: groups.map((group) => ({
        value: `${GROUP_PREFIX}${group.id}`,
        label: group.name,
        description: `${group.members.length} ${group.members.length === 1 ? "linked project" : "linked projects"}`,
      })),
    });
  }
  return sections;
}

function renderProjectOption(option: SelectorOptionData) {
  const isGroup = option.value.startsWith(GROUP_PREFIX);
  return (
    <HStack gap={2} align="start" width={PROJECT_OPTION_WIDTH}>
      <Icon icon={isGroup ? FolderKanban : FolderGit2} size="sm" color="secondary" />
      <VStack gap={0.5}>
        <Text maxLines={1}>{option.label ?? option.value}</Text>
        {option.description ? (
          <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip={false}>
            {option.description}
          </Text>
        ) : null}
      </VStack>
    </HStack>
  );
}

/**
 * Shown in ChatComposer's drawer slot on the initial Agent landing page (`#/`)
 * when no project has been selected yet, letting the user pick a project or group
 * directly from the composer before sending.
 */
export function ComposerProjectDrawer({
  projects,
  groups = [],
  selectedTarget = null,
  isDisabled = false,
  statusText = "Choose a project to start chatting",
  isSpinningUp = false,
  onSelectProject,
  onSelectGroup,
}: ComposerProjectDrawerProps) {
  const options = useMemo(() => buildProjectPickerOptions(projects, groups), [projects, groups]);
  const totalCount = projects.length + groups.length;

  if (totalCount === 0) return null;

  const selectedValue = selectedTarget ? formatWorkspaceTargetKey(selectedTarget) : undefined;
  const triggerIcon = selectedTarget?.kind === "group" ? FolderKanban : FolderGit2;

  const handleSelect = (raw: string | null) => {
    const target = parseProjectPickerValue(raw);
    if (!target) return;
    if (target.kind === "group") onSelectGroup?.(target.id);
    else onSelectProject(target.id);
  };

  return (
    <ChatComposerDrawer label="Workspace project">
      <HStack justify="between" align="center" gap={2} wrap="wrap" width="100%">
        <Selector
          label="Project"
          isLabelHidden
          size="sm"
          variant="secondary"
          placement="above"
          hasSearch={totalCount > SEARCH_THRESHOLD}
          searchPlaceholder="Search projects…"
          startIcon={<Icon icon={triggerIcon} size="xsm" />}
          placeholder="Select a project…"
          options={options}
          renderOption={renderProjectOption}
          value={selectedValue}
          isDisabled={isDisabled}
          isLoading={isSpinningUp}
          onChange={handleSelect}
        />
        <span role={isSpinningUp ? "status" : undefined} aria-live={isSpinningUp ? "polite" : undefined}>
          <Text type="supporting" color="secondary">
            {statusText}
          </Text>
        </span>
      </HStack>
    </ChatComposerDrawer>
  );
}

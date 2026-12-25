import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient, SddPhase } from "@speckit-studio/client/browser";
import { Compass, FolderKanban, GitFork, PanelRightClose, SlidersHorizontal, Sparkles } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { formatError } from "../../api";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { phaseCommand } from "../../acp/phase-commands";
import type { AvailableCommand, SessionSummary } from "../../acp/types";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import type { FeatureSummary, SddStatusData } from "../../utils/sdd-status";
import { computeNextRecommendation, stageCompleted } from "../../utils/stages";
import { CanvasSkeleton } from "./canvas/canvas-skeleton";
import {
  loadMockProjectAgentConfig,
  type ProjectAgentConfig,
  saveMockProjectAgentConfig,
} from "./canvas/mock-agent-config";
import {
  loadMockProjectSkillsConfig,
  type ProjectSkillsConfig,
  saveMockProjectSkillsConfig,
} from "./canvas/mock-skills-config";
import { PhaseTrack } from "./canvas/phase-track";
import { ProjectAgentPanel } from "./canvas/project-agent-panel";
import { ProjectSkillsPanel } from "./canvas/project-skills-panel";
import { NextStepCard, SpecSwitcher } from "./canvas/spec-switcher";
import { DelegatedChildPane, type DelegatedChildPaneProps } from "./delegated-child-pane";
import { DelegatedTasksPanel, type DelegatedTasksPanelProps } from "./delegated-tasks-panel";
import { HarnessLogo } from "./harness-logo";
import { NativeSubagentPane, type NativeSubagentPaneProps } from "./native-subagent-pane";
import { GroupMembersCanvasTab, type GroupCanvasContext } from "../groups/group-members-canvas-tab";

export type CanvasTab = "spec" | "members" | "delegated" | "agent" | "skills";

export interface SpecCanvasDelegationProps extends Omit<DelegatedTasksPanelProps, "isReadonly"> {
  activeCount: number;
  /** When set, shows this delegated child session inside the right panel (T3 Code `SideThreadPane` layout). */
  inspectedChild?: Omit<DelegatedChildPaneProps, "gateway" | "isReadonly"> | null;
  /** When set, shows this read-only provider-native subagent inside the right panel. */
  inspectedNative?: NativeSubagentPaneProps | null;
}

interface SpecCanvasProps {
  client: BrowserSpecKitRestClient;
  gateway?: AcpGatewayClient | null;
  projectId: string;
  /** When set, exposes a right-panel Members tab for managing linked folders in this Project Group. */
  groupWorkspace?: GroupCanvasContext;
  /** Optional cross-harness delegation panel state for the active session. */
  delegation?: SpecCanvasDelegationProps;
  status: SddStatusData | null;
  /** The project's first status hasn't arrived yet: show the skeleton, not an empty panel. */
  isStatusLoading: boolean;
  session: SessionSummary | null;
  commands: AvailableCommand[];
  isReadonly: boolean;
  initialTab?: CanvasTab;
  onCollapse?: () => void;
  onUseCommand: (command: string) => void;
  onRefreshStatus: () => void;
}

/**
 * The workspace panel beside the chat with three tabs:
 * - Spec: pick any spec, see what to do next, and jump across the 9 SDD phases.
 * - Agent: per-project MCP server registration, catalog install, tool config, and behavior rules (mock UI).
 * - Skills: per-project Agent Skills Standard registry, SKILL.md config, and usage/invocation (mock UI).
 */
export const SpecCanvas = memo(function SpecCanvas(props: SpecCanvasProps) {
  const [activeTab, setActiveTab] = useState<CanvasTab>(props.initialTab ?? "spec");

  useEffect(() => {
    if (props.initialTab) {
      setActiveTab(props.initialTab);
    }
  }, [props.initialTab]);

  useEffect(() => {
    if (!props.groupWorkspace && activeTab === "members") {
      setActiveTab("spec");
    }
  }, [props.groupWorkspace, activeTab]);
  const [agentConfig, setAgentConfig] = useState<ProjectAgentConfig>(() =>
    loadMockProjectAgentConfig(props.projectId, props.session?.hasSpeckitTools ?? true),
  );
  const [skillsConfig, setSkillsConfig] = useState<ProjectSkillsConfig>(() =>
    loadMockProjectSkillsConfig(props.projectId),
  );

  useEffect(() => {
    setAgentConfig(loadMockProjectAgentConfig(props.projectId, props.session?.hasSpeckitTools ?? true));
  }, [props.projectId, props.session?.hasSpeckitTools]);

  useEffect(() => {
    setSkillsConfig(loadMockProjectSkillsConfig(props.projectId));
  }, [props.projectId]);

  const updateAgentConfig = (next: ProjectAgentConfig) => {
    setAgentConfig(next);
    saveMockProjectAgentConfig(props.projectId, next);
  };

  const updateSkillsConfig = (next: ProjectSkillsConfig) => {
    setSkillsConfig(next);
    saveMockProjectSkillsConfig(props.projectId, next);
  };

  const activeMcpCount = agentConfig.mcpServers.filter((s) => s.isEnabled && s.status === "connected").length;
  const activeSkillsCount = skillsConfig.skills.filter((s) => s.isEnabled).length;
  const groupMemberCount = props.groupWorkspace?.group.members.length ?? 0;
  const hasUnhealthyMembers = Boolean(
    props.groupWorkspace?.group.members.some((m) => m.health !== "healthy"),
  );

  const totalSubagents =
    (props.delegation?.tasks.length ?? 0) + (props.delegation?.nativeSubagents?.length ?? 0);
  const hasDelegatedTab = Boolean(
    props.delegation &&
      (totalSubagents > 0 ||
        Boolean(props.delegation.inspectedChild) ||
        Boolean(props.delegation.inspectedNative) ||
        activeTab === "delegated"),
  );
  const needsScrollableTabs = Boolean(props.groupWorkspace || hasDelegatedTab);
  const isDelegatedView = activeTab === "delegated" && Boolean(props.delegation);

  return (
    <VStack height="100%">
      <HStack paddingInline={3} paddingBlockStart={2} gap={1} align="center">
        <StackItem size="fill" isScrollable={needsScrollableTabs}>
          <TabList
            value={activeTab}
            onChange={(v) => setActiveTab(v as CanvasTab)}
            size="sm"
            layout={needsScrollableTabs ? "hug" : "fill"}
            hasDivider
          >
            <Tab value="spec" label="Spec" icon={<Icon icon={Compass} size="xsm" />} />
            {props.groupWorkspace && (
              <Tab
                value="members"
                label="Members"
                icon={<Icon icon={FolderKanban} size="xsm" />}
                endContent={
                  <Badge
                    label={String(groupMemberCount)}
                    variant={hasUnhealthyMembers ? "warning" : "neutral"}
                  />
                }
              />
            )}
            {hasDelegatedTab && props.delegation && (
              <Tab
                value="delegated"
                label="Subagents"
                icon={<Icon icon={GitFork} size="xsm" />}
                endContent={
                  totalSubagents > 0 ? (
                    <Badge
                      label={
                        props.delegation.activeCount > 0
                          ? String(props.delegation.activeCount)
                          : String(totalSubagents)
                      }
                      variant={props.delegation.activeCount > 0 ? "warning" : "neutral"}
                    />
                  ) : undefined
                }
              />
            )}
            <Tab
              value="agent"
              label="Agent"
              icon={<Icon icon={SlidersHorizontal} size="xsm" />}
              endContent={activeMcpCount > 0 ? <Badge label={String(activeMcpCount)} variant="neutral" /> : undefined}
            />
            <Tab
              value="skills"
              label="Skills"
              icon={<Icon icon={Sparkles} size="xsm" />}
              endContent={activeSkillsCount > 0 ? <Badge label={String(activeSkillsCount)} variant="neutral" /> : undefined}
            />
          </TabList>
        </StackItem>
        {props.onCollapse && (
          <IconButton
            label={formatTooltipWithShortcut("Collapse workspace panel", "toggle-right-panel")}
            tooltip={formatTooltipWithShortcut("Collapse panel", "toggle-right-panel")}
            size="sm"
            variant="ghost"
            icon={<Icon icon={PanelRightClose} size="sm" />}
            onClick={props.onCollapse}
          />
        )}
      </HStack>

      <StackItem size="fill" isScrollable={!isDelegatedView}>
        {isDelegatedView && props.delegation ? (
          props.delegation.inspectedChild ? (
            <DelegatedChildPane
              {...props.delegation.inspectedChild}
              gateway={props.gateway ?? null}
              isReadonly={props.isReadonly}
            />
          ) : props.delegation.inspectedNative ? (
            <NativeSubagentPane {...props.delegation.inspectedNative} />
          ) : (
            <DelegatedTasksPanel {...props.delegation} isReadonly={props.isReadonly} />
          )
        ) : (
          <VStack padding={5} gap={5}>
            {activeTab === "spec" &&
              (props.groupWorkspace && !props.groupWorkspace.group.initialized ? (
                <UninitializedGroupSpecTab
                  client={props.client}
                  groupWorkspace={props.groupWorkspace}
                  isReadonly={props.isReadonly}
                />
              ) : props.isStatusLoading ? (
                <CanvasSkeleton />
              ) : (
                <LoadedSpecTab key={props.projectId} {...props} />
              ))}
            {activeTab === "members" && props.groupWorkspace && (
              <GroupMembersCanvasTab
                {...props.groupWorkspace}
                client={props.client}
                isReadonly={props.isReadonly}
              />
            )}
            {activeTab === "agent" && (
              <ProjectAgentPanel
                projectId={props.projectId}
                session={props.session}
                gateway={props.gateway}
                isReadonly={props.isReadonly}
                config={agentConfig}
                onConfigChange={updateAgentConfig}
              />
            )}
            {activeTab === "skills" && (
              <ProjectSkillsPanel
                projectId={props.projectId}
                isReadonly={props.isReadonly}
                config={skillsConfig}
                onConfigChange={updateSkillsConfig}
                onUseCommand={props.onUseCommand}
              />
            )}
          </VStack>
        )}
      </StackItem>
    </VStack>
  );
});

function UninitializedGroupSpecTab({
  client,
  groupWorkspace,
  isReadonly,
}: {
  client: BrowserSpecKitRestClient;
  groupWorkspace: GroupCanvasContext;
  isReadonly: boolean;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const init = async () => {
    setError(null);
    setIsBusy(true);
    try {
      await client.initGroupSpecify(groupWorkspace.group.id);
      groupWorkspace.onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <VStack gap={3}>
      <EmptyState
        isCompact
        icon={<Icon icon={Sparkles} size="md" />}
        title="Group .specify not initialized"
        description="Initialize .specify in this group root whenever you want shared cross-project specs."
        actions={
          <Button
            label="Initialize .specify"
            size="sm"
            variant="primary"
            icon={<Icon icon={Sparkles} size="xsm" />}
            isLoading={isBusy}
            isDisabled={isReadonly}
            onClick={() => void init()}
          />
        }
      />
      {error && <Text type="supporting" color="secondary">{error}</Text>}
    </VStack>
  );
}

export type SpecViewSelection =
  | { kind: "follow-active" }
  | { kind: "none" }
  | { kind: "feature"; id: string };

export function resolveActiveFeatureId(status: SddStatusData | null): string | null {
  const active = status?.activeFeature ?? null;
  if (!active) return null;
  return status?.features.some((f) => f.id === active) ? active : null;
}

export function resolveViewedSpecId(
  selection: SpecViewSelection,
  features: FeatureSummary[],
  activeFeatureId: string | null,
): string | null {
  if (selection.kind === "none") return null;
  if (selection.kind === "feature") {
    return features.some((f) => f.id === selection.id) ? selection.id : activeFeatureId;
  }
  return activeFeatureId;
}

function LoadedSpecTab(props: SpecCanvasProps) {
  const { status } = props;
  const features = status?.features ?? [];
  const activeFeatureId = resolveActiveFeatureId(status);
  const [selection, setSelection] = useState<SpecViewSelection>({ kind: "follow-active" });
  const [actionError, setActionError] = useState<string | null>(null);
  const prevActiveRef = useRef<string | null>(activeFeatureId);

  // Follow newly created/activated specs while preserving an explicit "None" or custom view across routine refreshes.
  useEffect(() => {
    if (prevActiveRef.current !== activeFeatureId) {
      prevActiveRef.current = activeFeatureId;
      setSelection({ kind: "follow-active" });
    }
  }, [activeFeatureId]);

  const viewedId = resolveViewedSpecId(selection, features, activeFeatureId);
  const viewed = features.find((f) => f.id === viewedId) ?? null;
  const next = computeNextRecommendation(status, viewed);
  const commandFor = (phase: string) => phaseCommand(phase, props.commands);

  const handleView = (featureId: string | null) => {
    setSelection(featureId === null ? { kind: "none" } : { kind: "feature", id: featureId });
  };

  const makeActive = async (featureId: string) => {
    setActionError(null);
    try {
      await props.client.setActiveFeature(props.projectId, featureId);
      props.onRefreshStatus();
    } catch (error) {
      setActionError(formatError(error));
    }
  };

  return (
    <VStack gap={5}>
      <SpecSwitcher
        features={features}
        activeFeatureId={activeFeatureId}
        viewedFeature={viewed}
        isReadonly={props.isReadonly}
        onView={handleView}
        onMakeActive={(id) => void makeActive(id)}
        onNewSpec={() => props.onUseCommand(`${commandFor("specify")} `)}
      />
      {actionError && <Text color="secondary">Couldn't switch spec: {actionError}</Text>}

      <NextStepCard
        title={next.title}
        detail={next.detail}
        command={commandFor(next.phase)}
        isEnabled={!props.isReadonly}
        onUseCommand={props.onUseCommand}
      />

      <PhaseTrack
        isDone={(phase: SddPhase) => stageCompleted(phase, status, viewed)}
        nextPhase={next.phase}
        commandFor={commandFor}
        onUseCommand={props.onUseCommand}
      />

      {props.session && <SessionDetails session={props.session} />}
    </VStack>
  );
}

/** Which agent this chat runs, with tools and folder on one quiet line; the full path is in the tooltip. */
function SessionDetails({ session }: { session: SessionSummary }) {
  const agentName = session.agentInfo
    ? `${session.agentInfo.name} ${session.agentInfo.version ?? ""}`.trim()
    : session.agentLabel;
  const folderName = session.cwd.split(/[\\/]/).filter(Boolean).pop() ?? session.cwd;
  return (
    <Card variant="muted" padding={3}>
      <HStack gap={3} align="center">
        <HarnessLogo harness={session.agentId} size="sm" fallbackColor="secondary" />
        <VStack gap={0.5}>
          <Text type="label" maxLines={1}>
            {agentName}
          </Text>
          <HStack gap={1} align="center">
            <Text type="supporting" color="secondary">
              {session.hasSpeckitTools ? "Spec Kit tools on" : "Spec Kit tools off"} ·
            </Text>
            <Tooltip content={session.cwd}>
              <Text type="supporting" color="secondary" maxLines={1}>
                {folderName}
              </Text>
            </Tooltip>
          </HStack>
        </VStack>
      </HStack>
    </Card>
  );
}

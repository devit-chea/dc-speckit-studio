import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Kbd } from "@astryxdesign/core/Kbd";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { ChangeSummaryStats, ProjectCodeSnapshot } from "@speckit-studio/client/browser";
import {
  ArrowLeft,
  Bot,
  Columns2,
  GitBranch,
  GitCommitHorizontal,
  Lock,
  Moon,
  PanelLeft,
  RefreshCw,
  Rows2,
  Search,
  Sun,
} from "lucide-react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import type { IdeDiffScopeKind, IdeWorkingStage } from "../../routes";
import type { DiffLayoutMode } from "./use-ide-workspace";

interface IdeTopBarProps {
  projectId: string;
  snapshot: ProjectCodeSnapshot | null;
  scope: IdeDiffScopeKind;
  stage: IdeWorkingStage;
  baseRef?: string;
  commitSha?: string;
  summary: ChangeSummaryStats;
  viewedCount: number;
  diffLayout: DiffLayoutMode;
  isSidebarOpen: boolean;
  isAgentPanelOpen: boolean;
  isAgentBusy?: boolean;
  colorMode: "light" | "dark";
  onBack: () => void;
  onToggleSidebar: () => void;
  onToggleAgentPanel: () => void;
  onOpenQuickOpen: () => void;
  onChangeScope: (next: { scope: IdeDiffScopeKind; stage?: IdeWorkingStage; base?: string; commit?: string }) => void;
  onChangeDiffLayout: (layout: DiffLayoutMode) => void;
  onRefresh: () => void;
  onToggleColorMode: () => void;
}

export function IdeTopBar({
  projectId,
  snapshot,
  scope,
  stage,
  baseRef,
  commitSha,
  summary,
  viewedCount,
  diffLayout,
  isSidebarOpen,
  isAgentPanelOpen,
  isAgentBusy = false,
  colorMode,
  onBack,
  onToggleSidebar,
  onToggleAgentPanel,
  onOpenQuickOpen,
  onChangeScope,
  onChangeDiffLayout,
  onRefresh,
  onToggleColorMode,
}: IdeTopBarProps) {
  const isGitRepo = snapshot?.isGitRepo ?? true;
  const refs = snapshot?.refs ?? [];
  const commits = snapshot?.recentCommits ?? [];
  const activeCommit = commits.find((c) => c.sha === commitSha) ?? commits[0];

  const selectStyle = {
    fontSize: 12,
    padding: "4px 8px",
    borderRadius: 6,
    border: "1px solid var(--ax-border-default, rgba(120,120,120,0.35))",
    background: "transparent",
    color: "inherit",
    maxWidth: 220,
  } as const;

  return (
    <HStack
      paddingInline={3}
      paddingBlock={2}
      gap={2}
      align="center"
      justify="between"
      style={{
        borderBottom: "1px solid var(--ax-border-subtle, #3333)",
        flexShrink: 0,
        flexWrap: "wrap",
      }}
    >
      <HStack gap={2} align="center">
        <IconButton
          label="Back to project"
          tooltip="Back to project Agent"
          size="sm"
          variant="ghost"
          icon={<Icon icon={ArrowLeft} size="sm" />}
          onClick={onBack}
        />
        <IconButton
          label={isSidebarOpen ? "Collapse explorer sidebar" : "Expand explorer sidebar"}
          tooltip={formatTooltipWithShortcut("Toggle explorer sidebar", "toggle-left-panel")}
          size="sm"
          variant="ghost"
          icon={<Icon icon={PanelLeft} size="sm" />}
          onClick={onToggleSidebar}
        />
        <Heading level={4}>{projectId}</Heading>
        <Badge label="Read-Only" variant="neutral" />
        {snapshot?.isGitRepo && (
          <HStack gap={1} align="center">
            <Icon icon={GitBranch} size="xsm" />
            <Text type="supporting" color="secondary">
              {snapshot.branch ?? (snapshot.headShortSha ? `detached@${snapshot.headShortSha}` : "no commits")}
            </Text>
          </HStack>
        )}
      </HStack>

      <HStack gap={2} align="center" style={{ flexWrap: "wrap" }}>
        {isGitRepo && (
          <>
            <SegmentedControl
              size="sm"
              label="Comparison scope"
              value={scope}
              onChange={(nextVal) => {
                const nextScope = nextVal as IdeDiffScopeKind;
                if (nextScope === "branch") {
                  onChangeScope({
                    scope: "branch",
                    base: baseRef ?? snapshot?.defaultBaseRef ?? refs[0]?.name,
                  });
                } else if (nextScope === "commit") {
                  onChangeScope({
                    scope: "commit",
                    commit: commitSha ?? commits[0]?.sha,
                  });
                } else {
                  onChangeScope({ scope: "working", stage });
                }
              }}
            >
              <SegmentedControlItem value="working" label="Working" />
              <SegmentedControlItem value="branch" label="Branch" />
              <SegmentedControlItem value="commit" label="Commit" />
            </SegmentedControl>

            {scope === "working" && (
              <select
                aria-label="Working tree stage filter"
                value={stage}
                onChange={(e) => onChangeScope({ scope: "working", stage: e.target.value as IdeWorkingStage })}
                style={selectStyle}
              >
                <option value="all">All changes</option>
                <option value="staged">Staged only</option>
                <option value="unstaged">Unstaged &amp; untracked</option>
              </select>
            )}

            {scope === "branch" && refs.length > 0 && (
              <select
                aria-label="Base branch reference"
                value={baseRef ?? snapshot?.defaultBaseRef ?? refs[0]?.name ?? ""}
                onChange={(e) => onChangeScope({ scope: "branch", base: e.target.value })}
                style={selectStyle}
              >
                {refs.map((r) => (
                  <option key={r.name} value={r.name}>
                    vs {r.name}
                  </option>
                ))}
              </select>
            )}

            {scope === "commit" && commits.length > 0 && (
              <HStack gap={1} align="center">
                <Icon icon={GitCommitHorizontal} size="xsm" />
                <select
                  aria-label="Select commit"
                  value={activeCommit?.sha ?? ""}
                  onChange={(e) => onChangeScope({ scope: "commit", commit: e.target.value })}
                  style={selectStyle}
                >
                  {commits.map((c) => (
                    <option key={c.sha} value={c.sha}>
                      {c.shortSha} · {c.subject.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </HStack>
            )}

            {summary.changedFileCount > 0 && (
              <HStack gap={1} align="center">
                <Text type="supporting" style={{ color: "#22c55e" }}>
                  +{summary.additions}
                </Text>
                <Text type="supporting" style={{ color: "#ef4444" }}>
                  -{summary.deletions}
                </Text>
                <Badge label={`${viewedCount}/${summary.changedFileCount} viewed`} variant="neutral" />
              </HStack>
            )}
          </>
        )}

        <Button
          label="Quick Open"
          size="sm"
          variant="secondary"
          icon={<Icon icon={Search} size="xsm" />}
          endContent={<Kbd keys="⌘P" />}
          onClick={onOpenQuickOpen}
        />

        <HStack gap={0.5}>
          <IconButton
            label="Split diff layout"
            tooltip="Split (side-by-side) diff"
            size="sm"
            variant={diffLayout === "split" ? "secondary" : "ghost"}
            icon={<Icon icon={Columns2} size="xsm" />}
            onClick={() => onChangeDiffLayout("split")}
          />
          <IconButton
            label="Unified diff layout"
            tooltip="Unified (stacked) diff"
            size="sm"
            variant={diffLayout === "unified" ? "secondary" : "ghost"}
            icon={<Icon icon={Rows2} size="xsm" />}
            onClick={() => onChangeDiffLayout("unified")}
          />
        </HStack>

        <IconButton
          label="Refresh repository"
          tooltip="Refresh (R)"
          size="sm"
          variant="ghost"
          icon={<Icon icon={RefreshCw} size="xsm" />}
          onClick={onRefresh}
        />
        <IconButton
          label={colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          tooltip={colorMode === "dark" ? "Light mode" : "Dark mode"}
          size="sm"
          variant="ghost"
          icon={<Icon icon={colorMode === "dark" ? Sun : Moon} size="xsm" />}
          onClick={onToggleColorMode}
        />
        <Button
          label="Agent"
          size="sm"
          variant={isAgentPanelOpen ? "primary" : "secondary"}
          icon={<Icon icon={Bot} size="xsm" />}
          endContent={isAgentBusy ? <Badge label="running" variant="info" /> : undefined}
          onClick={onToggleAgentPanel}
        />
        <Icon icon={Lock} size="xsm" />
      </HStack>
    </HStack>
  );
}

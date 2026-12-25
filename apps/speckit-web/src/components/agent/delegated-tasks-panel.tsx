import { Badge } from "@astryxdesign/core/Badge";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { DelegatedTaskResult, DelegatedTaskStatus } from "@speckit-studio/contracts/acp";
import { ArrowUpRight, GitFork, RefreshCw, Square } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import type { NativeSubagentRecord, NativeSubagentStatus } from "../../acp/native-subagents";
import { isActiveDelegatedTask } from "../../acp/use-delegated-tasks";
import { HarnessLogo } from "./harness-logo";

/** Strip basic markdown syntax for single-line summary previews. */
export function stripMarkdownPreview(raw: string | null | undefined, maxChars = 140): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

export function formatDurationMs(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return "0s";
  const totalSeconds = Math.floor(durationMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours}h ${remMinutes}m`;
}

export function formatElapsedDuration(
  createdAt: string,
  completedAt: string | null,
  nowMs: number = Date.now(),
): string {
  const start = Date.parse(createdAt);
  const end = completedAt ? Date.parse(completedAt) : nowMs;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "0s";
  return formatDurationMs(end - start);
}

export function formatNativeElapsed(subagent: NativeSubagentRecord, nowMs: number = Date.now()): string | null {
  if (typeof subagent.durationMs === "number" && subagent.durationMs >= 0) {
    return formatDurationMs(subagent.durationMs);
  }
  const start = Date.parse(subagent.createdAt);
  if (!Number.isFinite(start) || start <= 0) return null;
  return formatElapsedDuration(subagent.createdAt, subagent.completedAt, nowMs);
}

function statusBadgeProps(status: DelegatedTaskStatus | NativeSubagentStatus): {
  label: string;
  variant: "neutral" | "success" | "error" | "warning";
} {
  switch (status) {
    case "completed":
      return { label: "Completed", variant: "success" };
    case "failed":
      return { label: "Failed", variant: "error" };
    case "cancelled":
      return { label: "Cancelled", variant: "warning" };
    case "queued":
      return { label: "Queued", variant: "neutral" };
    case "starting":
      return { label: "Starting", variant: "neutral" };
    case "running":
      return { label: "Running", variant: "neutral" };
  }
}

const EMPTY_NATIVE_SUBAGENTS: readonly NativeSubagentRecord[] = [];

type SubagentListEntry =
  | { kind: "delegated"; active: boolean; createdAt: string; task: DelegatedTaskResult }
  | { kind: "native"; active: boolean; createdAt: string; subagent: NativeSubagentRecord };

export interface DelegatedTasksPanelProps {
  tasks: readonly DelegatedTaskResult[];
  nativeSubagents?: readonly NativeSubagentRecord[];
  isLoading?: boolean;
  error?: string | null;
  selectedChildSessionId?: string | null;
  selectedNativeSubagentId?: string | null;
  cancellingTaskIds?: ReadonlySet<string>;
  isReadonly?: boolean;
  onInspectChild: (childSessionId: string) => void;
  onInspectNative?: (subagentId: string) => void;
  onOpenInMain: (childSessionId: string) => void;
  onCancelTask: (taskId: string) => void;
  onRefresh?: () => void;
}

export const DelegatedTasksPanel = memo(function DelegatedTasksPanel({
  tasks,
  nativeSubagents = EMPTY_NATIVE_SUBAGENTS,
  isLoading = false,
  error = null,
  selectedChildSessionId = null,
  selectedNativeSubagentId = null,
  cancellingTaskIds,
  isReadonly = false,
  onInspectChild,
  onInspectNative,
  onOpenInMain,
  onCancelTask,
  onRefresh,
}: DelegatedTasksPanelProps) {
  const hasActive = useMemo(
    () =>
      tasks.some((t) => isActiveDelegatedTask(t)) ||
      nativeSubagents.some((s) => s.status === "running"),
    [tasks, nativeSubagents],
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!hasActive) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [hasActive]);

  const sortedEntries = useMemo<SubagentListEntry[]>(() => {
    const entries: SubagentListEntry[] = [
      ...tasks.map((task) => ({
        kind: "delegated" as const,
        active: isActiveDelegatedTask(task),
        createdAt: task.createdAt,
        task,
      })),
      ...nativeSubagents.map((subagent) => ({
        kind: "native" as const,
        active: subagent.status === "running",
        createdAt: subagent.createdAt,
        subagent,
      })),
    ];
    return entries.sort((a, b) => {
      const aActive = a.active ? 0 : 1;
      const bActive = b.active ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [tasks, nativeSubagents]);

  const totalCount = tasks.length + nativeSubagents.length;

  const activeCount = useMemo(
    () =>
      tasks.reduce((count, t) => count + (isActiveDelegatedTask(t) ? 1 : 0), 0) +
      nativeSubagents.reduce((count, s) => count + (s.status === "running" ? 1 : 0), 0),
    [tasks, nativeSubagents],
  );
  const completedCount = useMemo(
    () =>
      tasks.reduce((count, t) => count + (t.status === "completed" ? 1 : 0), 0) +
      nativeSubagents.reduce((count, s) => count + (s.status === "completed" ? 1 : 0), 0),
    [tasks, nativeSubagents],
  );
  const failedCount = useMemo(
    () =>
      tasks.reduce((count, t) => count + (t.status === "failed" ? 1 : 0), 0) +
      nativeSubagents.reduce((count, s) => count + (s.status === "failed" ? 1 : 0), 0),
    [tasks, nativeSubagents],
  );

  const footerSummary = useMemo(() => {
    const parts: string[] = [];
    if (activeCount > 0) parts.push(`${activeCount} running`);
    if (completedCount > 0) parts.push(`${completedCount} completed`);
    if (failedCount > 0) parts.push(`${failedCount} failed`);
    const totalLabel = totalCount === 1 ? "1 subagent" : `${totalCount} subagents`;
    parts.push(totalLabel);
    return parts.join(" · ");
  }, [activeCount, completedCount, failedCount, totalCount]);

  return (
    <div className="sk-delegated-panel-root" data-testid="delegated-tasks-panel">
      {error && (
        <HStack paddingInline={3} paddingBlockStart={2}>
          <Text type="supporting" color="secondary" className="sk-delegated-task-status-failed">
            {error}
          </Text>
        </HStack>
      )}

      {isLoading && totalCount === 0 ? (
        <HStack justify="center" align="center" padding={6} style={{ flex: 1 }}>
          <Spinner size="sm" label="Loading subagents…" />
        </HStack>
      ) : sortedEntries.length === 0 ? (
        <HStack justify="center" align="center" padding={6} style={{ flex: 1 }}>
          <EmptyState
            isCompact
            headingLevel={3}
            icon={<Icon icon={GitFork} size="md" color="secondary" />}
            title="No subagents yet"
            description="Subagents spawned natively or via delegate_task appear here so you can inspect or stop them."
          />
        </HStack>
      ) : (
        <VStack gap={0.5} className="sk-delegated-panel-list">
          {sortedEntries.map((entry) => {
            if (entry.kind === "native") {
              const { subagent } = entry;
              const isActive = subagent.status === "running";
              const isSelected = Boolean(selectedNativeSubagentId && subagent.id === selectedNativeSubagentId);
              const badge = statusBadgeProps(subagent.status);
              const elapsed = formatNativeElapsed(subagent, nowMs);
              const trailingLabel = elapsed ? `${badge.label} · ${elapsed}` : badge.label;
              const preview = subagent.error
                ? stripMarkdownPreview(subagent.error)
                : stripMarkdownPreview(subagent.output ?? subagent.prompt);
              const metaLine = [subagent.agentLabel, subagent.model, preview].filter(Boolean).join(" · ");

              return (
                <div
                  key={subagent.id}
                  className="sk-delegated-task-row"
                  role={onInspectNative ? "button" : undefined}
                  tabIndex={onInspectNative ? 0 : undefined}
                  data-testid={`native-subagent-row-${subagent.id}`}
                  data-selected={isSelected ? "true" : undefined}
                  onClick={() => onInspectNative?.(subagent.id)}
                  onKeyDown={(e) => {
                    if (!onInspectNative) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onInspectNative(subagent.id);
                    }
                  }}
                >
                  <span className="sk-delegated-task-avatar">
                    {isActive ? (
                      <Spinner size="sm" aria-label={`${subagent.agentLabel} running`} />
                    ) : (
                      <HarnessLogo harness={subagent.agentId} size="xsm" />
                    )}
                  </span>

                  <VStack gap={0.5} className="sk-delegated-task-body">
                    <HStack align="center" gap={1.5}>
                      <Text type="label" weight="medium" className="sk-delegated-task-title">
                        {subagent.title}
                      </Text>
                      {subagent.role && subagent.role !== "general" && (
                        <Badge label={subagent.role} variant="neutral" />
                      )}
                      <span
                        className={
                          isActive
                            ? "sk-delegated-task-trailing sk-delegated-task-status-active"
                            : subagent.status === "failed"
                              ? "sk-delegated-task-trailing sk-delegated-task-status-failed"
                              : "sk-delegated-task-trailing"
                        }
                      >
                        <Text type="supporting" color="secondary">
                          {trailingLabel}
                        </Text>
                      </span>
                    </HStack>

                    <Text
                      type="supporting"
                      color="secondary"
                      className={
                        subagent.error
                          ? "sk-delegated-task-meta sk-delegated-task-status-failed"
                          : "sk-delegated-task-meta"
                      }
                    >
                      {metaLine}
                    </Text>
                  </VStack>
                </div>
              );
            }

            const { task } = entry;
            const isActive = entry.active;
            const isCancelling = cancellingTaskIds?.has(task.taskId) ?? false;
            const isSelected = Boolean(task.childSessionId && task.childSessionId === selectedChildSessionId);
            const badge = statusBadgeProps(task.status);
            const preview = task.error
              ? stripMarkdownPreview(task.error)
              : stripMarkdownPreview(task.summary);
            const elapsed = formatElapsedDuration(task.createdAt, task.completedAt, nowMs);
            const canStop = task.workState === "working" && !isReadonly;
            const hasActions = canStop || Boolean(task.childSessionId);
            const metaLine = [task.agentLabel, preview].filter(Boolean).join(" · ");

            return (
              <div
                key={task.taskId}
                className="sk-delegated-task-row"
                role={task.childSessionId ? "button" : undefined}
                tabIndex={task.childSessionId ? 0 : undefined}
                data-testid={`delegated-task-row-${task.taskId}`}
                data-selected={isSelected ? "true" : undefined}
                data-has-actions={hasActions ? "true" : undefined}
                onClick={() => {
                  if (task.childSessionId) onInspectChild(task.childSessionId);
                }}
                onKeyDown={(e) => {
                  if (!task.childSessionId) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspectChild(task.childSessionId);
                  }
                }}
              >
                <span className="sk-delegated-task-avatar">
                  {isActive ? (
                    <Spinner size="sm" aria-label={`${task.agentLabel} running`} />
                  ) : (
                    <HarnessLogo harness={task.agentId} size="xsm" />
                  )}
                </span>

                <VStack gap={0.5} className="sk-delegated-task-body">
                  <HStack align="center" gap={1.5}>
                    <Text type="label" weight="medium" className="sk-delegated-task-title">
                      {task.title}
                    </Text>
                    {task.role !== "general" && <Badge label={task.role} variant="neutral" />}
                    <span
                      className={
                        isActive
                          ? "sk-delegated-task-trailing sk-delegated-task-status-active"
                          : task.status === "failed"
                            ? "sk-delegated-task-trailing sk-delegated-task-status-failed"
                            : "sk-delegated-task-trailing"
                      }
                    >
                      <Text type="supporting" color="secondary">
                        {`${badge.label} · ${elapsed}`}
                      </Text>
                    </span>
                  </HStack>

                  <Text
                    type="supporting"
                    color="secondary"
                    className={
                      task.error
                        ? "sk-delegated-task-meta sk-delegated-task-status-failed"
                        : "sk-delegated-task-meta"
                    }
                  >
                    {metaLine}
                  </Text>
                </VStack>

                {hasActions && (
                  <div className="sk-delegated-task-actions-overlay">
                    {canStop && (
                      <IconButton
                        label={`Stop ${task.title}`}
                        tooltip="Stop task"
                        size="sm"
                        variant="ghost"
                        isDisabled={isCancelling}
                        icon={<Icon icon={Square} size="xsm" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCancelTask(task.taskId);
                        }}
                      />
                    )}
                    {task.childSessionId && (
                      <IconButton
                        label={`Open ${task.title} in main chat`}
                        tooltip="Open in main"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={ArrowUpRight} size="xsm" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInMain(task.childSessionId!);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </VStack>
      )}

      {totalCount > 0 && (
        <footer className="sk-delegated-panel-footer">
          <Text type="supporting" color="secondary" className="sk-delegated-task-meta">
            {footerSummary}
          </Text>
          {onRefresh && (
            <IconButton
              label="Refresh delegated tasks"
              tooltip="Refresh"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              onClick={onRefresh}
            />
          )}
        </footer>
      )}
    </div>
  );
});

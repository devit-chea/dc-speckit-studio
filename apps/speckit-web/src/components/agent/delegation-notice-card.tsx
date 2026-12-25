import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { CheckCircle2, ChevronDown, ChevronUp, CircleSlash, PanelRight, XCircle } from "lucide-react";
import { memo, useState } from "react";
import { formatHarnessDisplayName } from "../../acp/tool-call-presenter";
import { stripMarkdownPreview } from "./delegated-tasks-panel";
import { HarnessLogo } from "./harness-logo";

export interface ParsedDelegatedTaskNotice {
  title: string;
  agentLabel: string;
  taskId: string;
  status: "completed" | "failed" | "cancelled";
  detail: string;
}

const DELEGATED_NOTICE_RE =
  /^Delegated task "([^"]+)" \(([^,()]+),\s*([^()]+)\)\s+(completed|failed|cancelled)(?::\s*([\s\S]*))?$/i;

/**
 * Parses gateway `postNotice` lines emitted by `DelegationManager.settleTask`:
 * `Delegated task "<title>" (<agentLabel>, <taskId>) <status>: <preview>`.
 */
export function parseDelegatedTaskNotice(text: string): ParsedDelegatedTaskNotice | null {
  const match = DELEGATED_NOTICE_RE.exec(text.trim());
  if (!match) return null;
  const [, rawTitle, rawAgent, rawTaskId, rawStatus, rawDetail] = match;
  if (!rawTitle || !rawAgent || !rawTaskId || !rawStatus) return null;
  const status = rawStatus.toLowerCase() as ParsedDelegatedTaskNotice["status"];
  return {
    title: rawTitle.trim(),
    agentLabel: rawAgent.trim(),
    taskId: rawTaskId.trim(),
    status,
    detail: (rawDetail ?? "").trim(),
  };
}

export interface DelegationNoticeCardProps {
  notice: ParsedDelegatedTaskNotice;
  /** Live delegated task matched by `taskId` when available (supplies `childSessionId`, `role`, and full text). */
  task?: DelegatedTaskResult | null;
  onInspectChildSession?: (childSessionId: string) => void;
}

const LONG_DETAIL_THRESHOLD = 140;

/**
 * Crisp, left-aligned inline timeline card for delegated subagent completion/failure notices
 * in the main chat window (replacing centered plain-text `ChatSystemMessage` walls).
 */
export const DelegationNoticeCard = memo(function DelegationNoticeCard({
  notice,
  task = null,
  onInspectChildSession,
}: DelegationNoticeCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const agentId = task?.agentId ?? notice.agentLabel;
  const agentDisplay = formatHarnessDisplayName(task?.agentLabel ?? notice.agentLabel);
  const role = task?.role && task.role !== "general" ? task.role : null;
  const childSessionId = task?.childSessionId ?? null;
  const canInspect = Boolean(childSessionId && onInspectChildSession);

  const fullDetail =
    (notice.status === "failed"
      ? (task?.summary?.trim() || task?.error?.trim() || notice.detail)
      : (task?.summary?.trim() || notice.detail)) || "";
  const isFailed = notice.status === "failed";
  const isCompleted = notice.status === "completed";
  const compactDetail = isFailed
    ? fullDetail.replace(/\s+/g, " ").trim()
    : stripMarkdownPreview(fullDetail, 180);
  const isExpandable = fullDetail.length > LONG_DETAIL_THRESHOLD;

  const statusLabel = isFailed ? "Failed" : isCompleted ? "Completed" : "Stopped";
  const StatusIcon = isFailed ? XCircle : isCompleted ? CheckCircle2 : CircleSlash;

  return (
    <div
      className="sk-chat-subagent-notice"
      data-testid="delegation-notice-card"
      data-status={notice.status}
      data-clickable={canInspect ? "true" : undefined}
      role={canInspect ? "button" : undefined}
      tabIndex={canInspect ? 0 : undefined}
      onClick={() => {
        if (childSessionId && onInspectChildSession) {
          onInspectChildSession(childSessionId);
        }
      }}
      onKeyDown={(e) => {
        if (!childSessionId || !onInspectChildSession) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onInspectChildSession(childSessionId);
        }
      }}
    >
      <HStack align="center" gap={2} className="sk-chat-subagent-notice-header">
        <span className="sk-delegated-task-avatar">
          <HarnessLogo harness={agentId} size="xsm" />
        </span>

        <HStack align="center" gap={1.5} className="sk-chat-subagent-notice-title-wrap">
          <Text type="label" weight="medium" className="sk-delegated-task-title">
            {notice.title}
          </Text>
          <Text type="supporting" color="secondary" className="sk-chat-subagent-notice-harness">
            {agentDisplay}
          </Text>
          {role && <Badge label={role} variant="neutral" />}
        </HStack>

        <HStack align="center" gap={1.5} className="sk-chat-subagent-notice-trailing">
          <span
            className={
              isFailed
                ? "sk-chat-subagent-status sk-delegated-task-status-failed"
                : isCompleted
                  ? "sk-chat-subagent-status sk-chat-subagent-status-completed"
                  : "sk-chat-subagent-status"
            }
          >
            <Icon icon={StatusIcon} size="xsm" />
            <Text type="supporting" color="secondary">
              {statusLabel}
            </Text>
          </span>

          {canInspect && (
            <Button
              label="Inspect"
              size="sm"
              variant="ghost"
              icon={<Icon icon={PanelRight} size="xsm" />}
              onClick={(e) => {
                e.stopPropagation();
                onInspectChildSession!(childSessionId!);
              }}
            />
          )}
        </HStack>
      </HStack>

      {fullDetail && (
        <VStack gap={1} className="sk-chat-subagent-notice-detail">
          <Text
            type="supporting"
            color="secondary"
            className={
              isFailed
                ? isExpanded
                  ? "sk-chat-subagent-notice-detail-full sk-delegated-task-status-failed"
                  : "sk-chat-subagent-notice-detail-clamped sk-delegated-task-status-failed"
                : isExpanded
                  ? "sk-chat-subagent-notice-detail-full"
                  : "sk-chat-subagent-notice-detail-clamped"
            }
          >
            {isExpanded ? fullDetail : compactDetail}
          </Text>
          {isExpandable && (
            <div>
              <Button
                label={isExpanded ? "Show less" : "Show details"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={isExpanded ? ChevronUp : ChevronDown} size="xsm" />}
                onClick={(e) => {
                  e.stopPropagation();
                  setIsExpanded((prev) => !prev);
                }}
              />
            </div>
          )}
        </VStack>
      )}
    </div>
  );
});

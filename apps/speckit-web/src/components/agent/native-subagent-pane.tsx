import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { ArrowLeft, X } from "lucide-react";
import { memo, useEffect, useState } from "react";
import type { NativeSubagentRecord } from "../../acp/native-subagents";
import { AgentMarkdown } from "./agent-markdown";
import { formatNativeElapsed } from "./delegated-tasks-panel";
import { HarnessLogo } from "./harness-logo";

export interface NativeSubagentPaneProps {
  subagent: NativeSubagentRecord;
  onBackToSubagents?: () => void;
  onClose: () => void;
}

function nativeStatusLabel(status: NativeSubagentRecord["status"]): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
  }
}

/**
 * Read-only right-panel inspection view for a provider-native subagent
 * (mirroring T3 Code's `SubagentPaneHeader` + read-only `ProviderSubagentBar`).
 */
export const NativeSubagentPane = memo(function NativeSubagentPane({
  subagent,
  onBackToSubagents,
  onClose,
}: NativeSubagentPaneProps) {
  const isRunning = subagent.status === "running";
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const elapsed = formatNativeElapsed(subagent, nowMs);
  const statusText = elapsed ? `${nativeStatusLabel(subagent.status)} · ${elapsed}` : nativeStatusLabel(subagent.status);

  return (
    <div
      data-testid="native-subagent-pane"
      data-native-subagent-pane={subagent.id}
      className="sk-delegated-child-pane"
    >
      <div className="sk-delegated-child-pane-header">
        {onBackToSubagents && (
          <IconButton
            label="Back to subagents"
            tooltip="Back to subagents"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowLeft} size="xsm" />}
            onClick={onBackToSubagents}
          />
        )}
        <HarnessLogo harness={subagent.agentId} size="xsm" />
        <Text type="label" weight="medium" className="sk-delegated-child-pane-title">
          {subagent.title}
        </Text>
        <Text
          type="supporting"
          color="secondary"
          className={
            isRunning
              ? "sk-delegated-task-trailing sk-delegated-task-status-active"
              : subagent.status === "failed"
                ? "sk-delegated-task-trailing sk-delegated-task-status-failed"
                : "sk-delegated-task-trailing"
          }
        >
          {statusText}
        </Text>
        <HStack align="center" gap={0.5} style={{ flexShrink: 0 }}>
          <IconButton
            label="Close subagent inspection pane"
            tooltip="Close"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="xsm" />}
            onClick={onClose}
          />
        </HStack>
      </div>

      <div className="sk-delegated-child-pane-body">
        <VStack gap={3}>
          {(subagent.role || subagent.model) && (
            <HStack gap={1.5} wrap="wrap" align="center">
              {subagent.role && <Badge label={subagent.role} variant="neutral" />}
              {subagent.model && <Badge label={subagent.model} variant="neutral" />}
            </HStack>
          )}

          {subagent.prompt && (
            <Card variant="muted" padding={3}>
              <VStack gap={1}>
                <Text type="supporting" color="secondary" weight="medium">
                  Prompt
                </Text>
                <AgentMarkdown density="compact">{subagent.prompt}</AgentMarkdown>
              </VStack>
            </Card>
          )}

          {subagent.error && (
            <Banner status="error" title="Subagent failed" description={subagent.error} />
          )}

          {subagent.output ? (
            <VStack gap={1.5}>
              <Text type="supporting" color="secondary" weight="medium">
                Output
              </Text>
              <AgentMarkdown density="compact">{subagent.output}</AgentMarkdown>
            </VStack>
          ) : isRunning ? (
            <Center padding={5}>
              <HStack gap={2} align="center">
                <Spinner size="sm" aria-label={`${subagent.agentLabel} subagent running`} />
                <Text type="supporting" color="secondary">
                  {`Running inside ${subagent.agentLabel}…`}
                </Text>
              </HStack>
            </Center>
          ) : !subagent.error ? (
            <Text type="supporting" color="secondary">
              No transcript output captured for this provider-native subagent.
            </Text>
          ) : null}
        </VStack>
      </div>

      <footer className="sk-delegated-panel-footer">
        <Text type="supporting" color="secondary" className="sk-delegated-task-meta">
          {`Runs inside ${subagent.agentLabel} · Read-only`}
        </Text>
      </footer>
    </div>
  );
});

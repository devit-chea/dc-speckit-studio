import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { VStack } from "@astryxdesign/core/VStack";
import { Columns3, ListTree, Sparkles } from "lucide-react";
import type { AgentActivityPreviewMode, ChatWidth } from "../../api";
import { SettingsCard, SettingsRow } from "./settings-primitives";

export function ChatPanel({
  chatWidth,
  onChatWidthChange,
  agentActivityPreviewMode,
  onAgentActivityPreviewModeChange,
  isAutoTitleEnabled,
  onAutoTitleEnabledChange,
}: {
  chatWidth: ChatWidth;
  onChatWidthChange: (width: ChatWidth) => void;
  agentActivityPreviewMode: AgentActivityPreviewMode;
  onAgentActivityPreviewModeChange: (mode: AgentActivityPreviewMode) => void;
  isAutoTitleEnabled: boolean;
  onAutoTitleEnabledChange: (enabled: boolean) => void;
}) {
  return (
    <VStack gap={5}>
      <SettingsCard title="Conversation">
        <SettingsRow
          title="Conversation width"
          icon={Columns3}
          description="Maximum width of the agent conversation and message box."
          control={
            <SegmentedControl
              label="Conversation width"
              size="sm"
              value={chatWidth}
              onChange={(width) => onChatWidthChange(width as ChatWidth)}
            >
              <SegmentedControlItem value="default" label="Default" />
              <SegmentedControlItem value="wide" label="Wide" />
              <SegmentedControlItem value="fill" label="Fill" />
            </SegmentedControl>
          }
        />
        <SettingsRow
          title="Agent activity preview"
          icon={ListTree}
          description="Choose whether agent thinking and tool activity stay expanded, stay collapsed, or expand during a turn and collapse when it ends."
          control={
            <SegmentedControl
              label="Agent activity preview"
              size="sm"
              value={agentActivityPreviewMode}
              onChange={(mode) => onAgentActivityPreviewModeChange(mode as AgentActivityPreviewMode)}
            >
              <SegmentedControlItem value="expanded" label="Always expanded" />
              <SegmentedControlItem value="collapsed" label="Always collapsed" />
              <SegmentedControlItem value="auto" label="Auto" />
            </SegmentedControl>
          }
        />
        <SettingsRow
          title="Automatic session titles"
          icon={Sparkles}
          description="Generate short, meaningful sidebar titles in the background without interrupting your agent."
          control={
            <Switch
              label="Automatic session titles"
              isLabelHidden
              value={isAutoTitleEnabled}
              onChange={onAutoTitleEnabledChange}
            />
          }
        />
      </SettingsCard>
    </VStack>
  );
}

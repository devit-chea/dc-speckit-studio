import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { AnimatedLayout } from "@astryxdesign/core/hooks";
import { Brain } from "lucide-react";
import { memo } from "react";
import type { AgentActivityPreviewMode } from "../../api";
import { AgentMarkdown } from "./agent-markdown";
import { useActivityDisclosureState } from "./use-activity-disclosure";
import { useLazyDisclosureMount } from "./use-lazy-disclosure";

const THOUGHT_PREVIEW_MAX_CHARS = 200;
const TRIGGER_ROW_STYLE = { minWidth: 0, maxWidth: "100%", width: "100%", overflow: "hidden" } as const;
const BODY_STYLE = { minWidth: 0, maxWidth: "100%" } as const;

/** First meaningful line of a thinking block, stripped of basic Markdown syntax for compact disclosure scannability. */
export function thoughtPreview(text: string): string | null {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[#>*+-]+|\d+\.)\s*/, "").replace(/[`*_]/g, "").trim())
    .find((line) => line.length > 0);
  if (!firstLine) return null;
  if (firstLine.length <= THOUGHT_PREVIEW_MAX_CHARS) return firstLine;
  return `${firstLine.slice(0, THOUGHT_PREVIEW_MAX_CHARS - 1).trimEnd()}…`;
}

export interface ThinkingDisclosureProps {
  id: string;
  text: string;
  isLive: boolean;
  /** True when this thinking block is the trailing step of an actively streaming turn. */
  isTrailing: boolean;
  animatedLayout?: AnimatedLayout;
  /** Optional override for the user's agent activity preview preference. */
  previewMode?: AgentActivityPreviewMode;
  /** Uncontrolled initial expansion state (overrides previewMode when specified). */
  defaultIsOpen?: boolean;
}

/**
 * Lightweight collapsible disclosure for agent thinking/reasoning text that sits in chronological
 * order alongside dedicated `ToolCallGroup` segments and prose replies.
 */
export const ThinkingDisclosure = memo(function ThinkingDisclosure({
  text,
  isLive,
  isTrailing,
  animatedLayout,
  previewMode,
  defaultIsOpen,
}: ThinkingDisclosureProps) {
  const [isOpen, setIsOpen] = useActivityDisclosureState({ isLive, previewMode, defaultIsOpen });
  const shouldRenderBody = useLazyDisclosureMount(isOpen, animatedLayout !== undefined);

  if (text.trim().length === 0) return null;

  const isActive = isLive && isTrailing;
  const preview = thoughtPreview(text);
  const label = isActive
    ? preview
      ? `Thinking… — ${preview}`
      : "Thinking…"
    : preview
      ? `Thinking — ${preview}`
      : "Thinking";

  return (
    <Collapsible
      className="sk-thinking-disclosure"
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      chevronPosition="start"
      animatedLayout={animatedLayout}
      trigger={
        <HStack gap={1.5} align="center" style={TRIGGER_ROW_STYLE}>
          {isActive ? (
            <Spinner size="sm" aria-label="Thinking" />
          ) : (
            <Icon icon={Brain} size="xsm" color="secondary" />
          )}
          <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip>
            {label}
          </Text>
        </HStack>
      }
    >
      {shouldRenderBody && (
        <VStack paddingBlockStart={1} style={BODY_STYLE}>
          <AgentMarkdown density="compact">{text}</AgentMarkdown>
        </VStack>
      )}
    </Collapsible>
  );
});

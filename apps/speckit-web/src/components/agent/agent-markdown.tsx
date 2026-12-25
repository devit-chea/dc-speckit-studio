import { Markdown } from "@astryxdesign/core/Markdown";
import { memo } from "react";
import { EMBEDDED_HEADING_LEVEL_START } from "../../utils/heading-scale";
import {
  CHAT_CODE_MAX_HEIGHT,
  MARKDOWN_CODE_LANGUAGES,
  MARKDOWN_COMPONENTS,
  MarkdownCodeMaxHeightContext,
  MarkdownStreamingContext,
} from "../markdown/markdown-code-block";

interface AgentMarkdownProps {
  children: string;
  isStreaming?: boolean;
  density?: "default" | "compact";
}

/**
 * Markdown tuned for chat: an agent's "# Title" renders as a section heading, not a
 * page title, and prose shares one right edge with code inside the message column.
 * Code blocks and links behave exactly as in rendered documents (MarkdownPreview).
 */
export const AgentMarkdown = memo(function AgentMarkdown({
  children,
  isStreaming = false,
  density = "default",
}: AgentMarkdownProps) {
  return (
    <MarkdownStreamingContext.Provider value={isStreaming}>
      <MarkdownCodeMaxHeightContext.Provider value={CHAT_CODE_MAX_HEIGHT}>
        <Markdown
          autolink="gfm"
          isStreaming={isStreaming}
          density={density}
          headingLevelStart={EMBEDDED_HEADING_LEVEL_START}
          contentWidth="100%"
          components={MARKDOWN_COMPONENTS}
          codeLanguages={MARKDOWN_CODE_LANGUAGES}
        >
          {children}
        </Markdown>
      </MarkdownCodeMaxHeightContext.Provider>
    </MarkdownStreamingContext.Provider>
  );
});

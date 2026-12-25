import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { dockerfile } from "@astryxdesign/core/CodeBlock/languages/dockerfile";
import { graphql } from "@astryxdesign/core/CodeBlock/languages/graphql";
import { java } from "@astryxdesign/core/CodeBlock/languages/java";
import { toml } from "@astryxdesign/core/CodeBlock/languages/toml";
import { createContext, useContext } from "react";
import { MermaidDiagram } from "../mermaid-diagram";

/** Languages beyond CodeBlock's built-ins that show up in specs, plans and agent replies. */
export const MARKDOWN_CODE_LANGUAGES = [dockerfile, graphql, java, toml] as const;

/** Snippets this long get a line-number gutter (the Astryx guidance: not for short ones). */
const LINE_NUMBER_MIN_LINES = 8;
/**
 * In chat, taller blocks scroll inside themselves instead of pushing the conversation.
 * Documents (Focus, spec panel) leave blocks at full height: the page already scrolls,
 * and a box scrolling inside it hides lines.
 */
export const CHAT_CODE_MAX_HEIGHT = 440;

/** Max height for code blocks below this provider; undefined means full height. */
export const MarkdownCodeMaxHeightContext = createContext<number | undefined>(undefined);

/** Blocks this long can be folded down to their header. */
const COLLAPSIBLE_MIN_LINES = 30;

const DIFF_LANGUAGES = new Set(["diff", "patch"]);

/** True while an agent reply is still streaming in, so diagrams wait for complete source. */
export const MarkdownStreamingContext = createContext(false);

/**
 * Fenced code in every rendered document and agent reply, on the Astryx CodeBlock: language
 * label, copy button, line numbers for longer snippets, diff rendering, horizontal scroll
 * rather than wrapping (so code keeps its shape), collapsible when long, and a capped height
 * where MarkdownCodeMaxHeightContext sets one (chat).
 * Fenced `mermaid` blocks render as live SVG diagrams with Diagram/Code toggle and expand.
 */
export function MarkdownCodeBlock({ code, language }: { code: string; language?: string }) {
  const isStreaming = useContext(MarkdownStreamingContext);
  const maxHeight = useContext(MarkdownCodeMaxHeightContext);
  const trimmed = code.replace(/\n+$/, "");
  const languageName = (language ?? "").toLowerCase();
  if (languageName === "mermaid") {
    return <MermaidDiagram code={trimmed} isStreaming={isStreaming} />;
  }
  const lineCount = trimmed.split("\n").length;
  const isDiff = DIFF_LANGUAGES.has(languageName);
  return (
    <CodeBlock
      className="sk-markdown-block"
      code={trimmed}
      language={isDiff ? "plaintext" : languageName || "plaintext"}
      isDiff={isDiff}
      hasLanguageLabel={Boolean(languageName)}
      hasLineNumbers={lineCount >= LINE_NUMBER_MIN_LINES}
      maxHeight={maxHeight}
      isCollapsible={lineCount >= COLLAPSIBLE_MIN_LINES}
      collapsibleThreshold={COLLAPSIBLE_MIN_LINES}
      size="sm"
      width="100%"
    />
  );
}

/** Pass as `components` to Astryx `Markdown`. */
export const MARKDOWN_COMPONENTS = { code: MarkdownCodeBlock };

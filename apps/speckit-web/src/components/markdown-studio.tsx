import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutHeader } from "@astryxdesign/core/Layout";
import { Markdown } from "@astryxdesign/core/Markdown";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import {
  Bold,
  Code as CodeIcon,
  Columns2,
  Eye,
  FileText,
  Heading2,
  Italic,
  Link2,
  ListChecks,
  Pencil,
  Quote,
  Save,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MARKDOWN_CODE_LANGUAGES, MARKDOWN_COMPONENTS } from "./markdown/markdown-code-block";

/** Reading column for the full-width render mode; keeps long-form specs at a comfortable line length. */
const CENTERED_CONTENT_WIDTH = 760;
/** Preview height when the studio is embedded in a card rather than filling its container. */
const EMBEDDED_PREVIEW_HEIGHT = 460;
/** Below this width the split view stacks editor above preview. */
const SPLIT_MIN_COLUMN_WIDTH = 320;

const MODE_LABELS: Record<"render" | "split" | "edit", string> = {
  render: "Preview",
  split: "Split",
  edit: "Source",
};

interface FormatAction {
  label: string;
  icon: LucideIcon;
  before: string;
  after: string;
  fallback: string;
}

const INLINE_FORMATS: FormatAction[] = [
  { label: "Heading", icon: Heading2, before: "## ", after: "", fallback: "Heading" },
  { label: "Bold", icon: Bold, before: "**", after: "**", fallback: "bold" },
  { label: "Italic", icon: Italic, before: "_", after: "_", fallback: "italic" },
  { label: "Inline code", icon: CodeIcon, before: "`", after: "`", fallback: "code" },
];

const BLOCK_FORMATS: FormatAction[] = [
  { label: "Task checkbox", icon: ListChecks, before: "- [ ] ", after: "", fallback: "Task item" },
  { label: "Quote", icon: Quote, before: "> ", after: "", fallback: "Note" },
  { label: "Link", icon: Link2, before: "[", after: "](https://)", fallback: "label" },
  {
    label: "Table",
    icon: Table2,
    before: "| Column A | Column B |\n| --- | --- |\n| ",
    after: " | Value |\n",
    fallback: "Value",
  },
];

export type EditorViewMode = "render" | "split" | "edit";

/** Toggle the Nth GFM task list checkbox (`- [ ]` / `- [x]`) outside fenced code blocks. */
export function toggleMarkdownCheckbox(markdown: string, targetIndex: number): string {
  const lines = markdown.split(/\r?\n/);
  let inFence = false;
  let idx = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s+.*)$/.exec(line);
    if (m) {
      if (idx === targetIndex) {
        const nextMark = m[2] === " " ? "x" : " ";
        lines[i] = `${m[1]}${nextMark}${m[3]}`;
        return lines.join("\n");
      }
      idx++;
    }
  }
  return markdown;
}

interface MarkdownPreviewProps {
  content: string;
  isMarkdown?: boolean;
  languageHint?: string;
  compact?: boolean;
  centered?: boolean;
  /** When true, renders the source in syntax-highlighted CodeBlock with line numbers even for Markdown files. */
  renderAsCode?: boolean;
  /** Line numbers (1-indexed) to highlight in CodeBlock mode. */
  highlightLines?: number[];
  /** Wrap long lines in CodeBlock mode. */
  isWrapped?: boolean;
  /** HTML heading level for markdown `#`; narrow panels start lower so titles stay in scale. */
  headingLevelStart?: 1 | 2 | 3 | 4 | 5 | 6;
}

export function MarkdownPreview({
  content,
  isMarkdown = true,
  languageHint = "yaml",
  compact = false,
  centered = false,
  renderAsCode = false,
  highlightLines,
  isWrapped = false,
  headingLevelStart = 1,
}: MarkdownPreviewProps) {
  if (!content.trim()) {
    return (
      <EmptyState
        isCompact
        headingLevel={4}
        title="Empty document"
        description="Switch to Write or Split mode (⌘E) to start writing."
        icon={<Icon icon={FileText} size="md" color="secondary" />}
      />
    );
  }

  if (!isMarkdown || renderAsCode) {
    return (
      <CodeBlock
        code={content}
        language={renderAsCode && isMarkdown ? "markdown" : languageHint}
        width="100%"
        size="sm"
        hasLineNumbers
        highlightLines={highlightLines}
        isWrapped={isWrapped}
        hasCopyButton={false}
        hasLanguageLabel={false}
        container="section"
      />
    );
  }

  const markdown = (
    <Markdown
      autolink="gfm"
      density={compact ? "compact" : "default"}
      headingLevelStart={headingLevelStart}
      contentWidth="100%"
      components={MARKDOWN_COMPONENTS}
      codeLanguages={MARKDOWN_CODE_LANGUAGES}
    >
      {content}
    </Markdown>
  );
  if (!centered) return markdown;
  // Center the whole document, not just its prose: Markdown's contentWidth narrows text only,
  // which leaves code blocks and tables full width and out of line with the headings.
  return (
    <VStack align="center" width="100%">
      <VStack width="100%" maxWidth={CENTERED_CONTENT_WIDTH}>
        {markdown}
      </VStack>
    </VStack>
  );
}

interface MarkdownStudioProps {
  title?: string;
  content: string;
  onChange: (next: string) => void;
  onSave?: () => void;
  dirty?: boolean;
  saving?: boolean;
  readonly?: boolean;
  isMarkdown?: boolean;
  languageHint?: string;
  mode?: EditorViewMode;
  onModeChange?: (mode: EditorViewMode) => void;
  showHeader?: boolean;
  fullHeight?: boolean;
  placeholder?: string;
  extraActions?: ReactNode;
  /** Render the source textarea with a synchronized IDE line-number gutter. */
  showLineNumbers?: boolean;
  /** Render Markdown documents as syntax-highlighted source code in Read mode. */
  renderAsCode?: boolean;
  /** Expand Markdown viewer reading width to full container width instead of centered 760px prose column. */
  isWideReader?: boolean;
  /** Wrap long lines in CodeBlock and source editor modes. */
  isWrapped?: boolean;
  /** 1-indexed line numbers to highlight in CodeBlock view. */
  highlightLines?: number[];
  /** Ref attached to the CodeBlock scroll container for line scrolling. */
  codeViewportRef?: RefObject<HTMLElement | null>;
  /** Ref attached to the rendered Markdown scroll viewport for synchronized reading highlights. */
  previewViewportRef?: RefObject<HTMLDivElement | null>;
}

export function MarkdownStudio({
  title,
  content,
  onChange,
  onSave,
  dirty = false,
  saving = false,
  readonly = false,
  isMarkdown = true,
  languageHint = "yaml",
  mode: controlledMode,
  onModeChange,
  showHeader = true,
  fullHeight = false,
  placeholder = "Write Markdown here…",
  extraActions,
  showLineNumbers = false,
  renderAsCode = false,
  isWideReader = false,
  isWrapped = false,
  highlightLines,
  codeViewportRef,
  previewViewportRef,
}: MarkdownStudioProps) {
  const [internalMode, setInternalMode] = useState<EditorViewMode>("render");
  const mode = controlledMode ?? internalMode;
  const setMode = useCallback(
    (next: EditorViewMode) => {
      if (onModeChange) onModeChange(next);
      else setInternalMode(next);
    },
    [onModeChange],
  );

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s" && onSave && dirty && !readonly) {
        e.preventDefault();
        onSave();
      } else if (k === "e") {
        e.preventDefault();
        setMode(mode === "render" ? "edit" : "render");
      } else if (e.key === "\\" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        setMode(mode === "split" ? "render" : "split");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dirty, mode, onSave, readonly, setMode]);

  const insertSnippet = (before: string, after = "", fallback = "text") => {
    const el = textareaRef.current;
    if (!el || readonly) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end) || fallback;
    const next = content.slice(0, start) + before + selected + after + content.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab" && !readonly) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = content.slice(0, start) + "  " + content.slice(end);
      onChange(next);
      requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
    }
  };

  const showEditor = mode === "edit" || mode === "split";
  const showPreview = mode === "render" || mode === "split";
  const lineCount = content ? content.split(/\r?\n/).length : 1;
  const isCodeSurface = !isMarkdown || renderAsCode;

  const editorPane = showLineNumbers ? (
    <Section variant="section" padding={0} dividers={mode === "split" ? ["end"] : []} height="100%">
      <HStack gap={0} className="sk-erd-code-editor-wrap" width="100%" height="100%">
        {!isWrapped && (
          <VStack ref={gutterRef} gap={0} className="sk-erd-code-gutter" aria-hidden="true">
            {Array.from({ length: Math.max(1, lineCount) }, (_, idx) => (
              <Text key={idx + 1} as="div" type="inherit" color="secondary" hasTabularNumbers>
                {idx + 1}
              </Text>
            ))}
          </VStack>
        )}
        <textarea
          ref={textareaRef}
          className="sk-erd-code-textarea"
          value={content}
          readOnly={readonly}
          spellCheck={false}
          wrap={isWrapped ? "soft" : "off"}
          onKeyDown={handleKeyDown}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => {
            if (gutterRef.current) {
              gutterRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          placeholder={placeholder}
        />
      </HStack>
    </Section>
  ) : (
    <Section variant="section" padding={0} dividers={mode === "split" ? ["end"] : []} height="100%">
      <textarea
        ref={textareaRef}
        className={fullHeight ? "sk-raw-editor sk-raw-editor--fill" : "sk-raw-editor"}
        value={content}
        readOnly={readonly}
        spellCheck={false}
        onKeyDown={handleKeyDown}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </Section>
  );

  const previewPane = isCodeSurface ? (
    <VStack
      ref={codeViewportRef}
      gap={0}
      className="sk-erd-code-surface"
      width="100%"
      height={fullHeight ? "100%" : EMBEDDED_PREVIEW_HEIGHT}
    >
      <MarkdownPreview
        content={content}
        isMarkdown={isMarkdown}
        languageHint={languageHint}
        renderAsCode={renderAsCode}
        highlightLines={highlightLines}
        isWrapped={isWrapped}
      />
    </VStack>
  ) : (
    <ScrollableArea
      ref={previewViewportRef}
      label="Rendered document"
      padding={fullHeight ? 6 : 5}
      height={fullHeight ? "100%" : EMBEDDED_PREVIEW_HEIGHT}
    >
      <MarkdownPreview
        content={content}
        isMarkdown={isMarkdown}
        languageHint={languageHint}
        centered={mode === "render" && !isWideReader}
      />
    </ScrollableArea>
  );

  const renderFormatButton = (action: FormatAction) => (
    <IconButton
      key={action.label}
      label={action.label}
      tooltip={action.label}
      size="sm"
      variant="ghost"
      icon={<Icon icon={action.icon} size="sm" />}
      onClick={() => insertSnippet(action.before, action.after, action.fallback)}
    />
  );

  const hasFormatBar = showEditor && isMarkdown && !readonly;

  const documentToolbar = showHeader ? (
    <Toolbar
      label="Document actions"
      size="sm"
      startContent={
        <HStack gap={2} align="center">
          <Icon icon={FileText} size="sm" color="secondary" />
          {title && (
            <Text type="code" size="sm" maxLines={1}>
              {title}
            </Text>
          )}
          {dirty && <StatusDot variant="warning" label="Unsaved changes" tooltip="Unsaved changes" />}
          {readonly && (
            <Text type="supporting" size="xsm" color="secondary">
              Read-only
            </Text>
          )}
        </HStack>
      }
      endContent={
        <HStack gap={2} align="center">
          <SegmentedControl
            label="Document view mode"
            size="sm"
            value={mode}
            onChange={(v) => setMode(v as EditorViewMode)}
          >
            <SegmentedControlItem value="render" label={MODE_LABELS.render} icon={<Icon icon={Eye} size="xsm" />} />
            <SegmentedControlItem value="split" label={MODE_LABELS.split} icon={<Icon icon={Columns2} size="xsm" />} />
            <SegmentedControlItem value="edit" label={MODE_LABELS.edit} icon={<Icon icon={Pencil} size="xsm" />} />
          </SegmentedControl>

          {extraActions}

          {onSave && (
            <Button
              label="Save"
              size="sm"
              variant="primary"
              icon={<Icon icon={Save} size="xsm" />}
              isLoading={saving}
              isDisabled={readonly || !dirty}
              onClick={onSave}
            />
          )}
        </HStack>
      }
    />
  ) : null;

  const formatToolbar = hasFormatBar ? (
    <Toolbar
      label="Markdown formatting"
      size="sm"
      variant="muted"
      dividers={showHeader ? ["top"] : []}
      startContent={
        <HStack gap={0.5} align="center">
          {INLINE_FORMATS.map(renderFormatButton)}
          <Divider orientation="vertical" />
          {BLOCK_FORMATS.map(renderFormatButton)}
        </HStack>
      }
    />
  ) : null;

  const headerNode =
    documentToolbar || formatToolbar ? (
      <LayoutHeader hasDivider padding={0}>
        {documentToolbar}
        {formatToolbar}
      </LayoutHeader>
    ) : undefined;

  return (
    <Layout
      height={fullHeight ? "fill" : "auto"}
      header={headerNode}
      content={
        <LayoutContent padding={0} isScrollable={false}>
          {mode === "split" ? (
            <Grid
              columns={{ minWidth: SPLIT_MIN_COLUMN_WIDTH, max: 2 }}
              gap={0}
              height={fullHeight ? "100%" : undefined}
              className={fullHeight ? "sk-split-grid" : undefined}
            >
              {editorPane}
              {previewPane}
            </Grid>
          ) : showEditor ? (
            editorPane
          ) : (
            previewPane
          )}
        </LayoutContent>
      }
    />
  );
}

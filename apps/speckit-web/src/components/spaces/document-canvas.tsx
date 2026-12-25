import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Item } from "@astryxdesign/core/Item";
import {
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
} from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Spinner } from "@astryxdesign/core/Spinner";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import {
  BookOpenText,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FileText,
  ListChecks,
  Maximize2,
  Minimize2,
  WrapText,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { docShortTitle, isMarkdownDoc } from "../../routes";
import { MarkdownStudio, type EditorViewMode } from "../markdown-studio";
import { triggerTextDownload } from "../system-design/sd-svg-export";
import { DocumentReadAloudFloatingControl, useDocumentReadAloud } from "./document-read-aloud";
import { DocumentSpeechHighlight } from "./document-speech-highlight";
import {
  computeDocumentStats,
  docIcon,
  docLeafFilename,
  inferDocLanguage,
  isDirty,
  SPACES_PANE_HEADER_HEIGHT,
  type OpenDocument,
} from "./spaces-docs";

interface DocumentCanvasProps {
  document: OpenDocument | null;
  projectName?: string;
  openDocuments?: readonly OpenDocument[];
  onSelectDocument?: (key: string) => void;
  onCloseDocument?: (key: string) => void;
  viewMode: EditorViewMode;
  onViewModeChange: (mode: EditorViewMode) => void;
  isReadonly: boolean;
  isSaving: boolean;
  error: string | null;
  onDismissError: () => void;
  onChange: (content: string) => void;
  onSave: () => void;
  onOpenPalette: () => void;
  tasksSummary?: { done: number; total: number } | null;
  onOpenTasksTab?: () => void;
}

const AUTO_SCROLL_IDLE_RESUME_MS = 2_000;

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const TAB_ITEM_STYLE: CSSProperties = {
  flexShrink: 0,
  minWidth: "var(--spacing-10)",
  maxWidth: "13rem",
};

export function DocumentCanvas(props: DocumentCanvasProps) {
  const { document, openDocuments = [] } = props;
  const [readerFormat, setReaderFormat] = useState<"markdown" | "code">("markdown");
  const [isWideReader, setIsWideReader] = useState(false);
  const [isWrapped, setIsWrapped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isAutoScrollSuspended, setIsAutoScrollSuspended] = useState(false);
  const autoScrollResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);

  const activeDocKey = document?.key ?? "";
  const isMd = Boolean(document && isMarkdownDoc(document.doc));
  const langInfo = useMemo(
    () => (document ? inferDocLanguage(document.doc) : { codeLanguage: "plaintext", label: "Text" }),
    [document],
  );
  const content = document?.content ?? "";
  const stats = useMemo(() => computeDocumentStats(content), [content]);

  // Default to Markdown Viewer when switching documents
  useEffect(() => {
    setReaderFormat("markdown");
  }, [activeDocKey]);

  const readAloud = useDocumentReadAloud({
    documentKey: document?.key ?? "",
    content,
    enabled: Boolean(document && isMd && !document.isLoading && content.trim().length > 0),
  });
  const showReadAloud = readAloud.enabled && readAloud.available && readAloud.speech.isEnabled;
  const activeDocumentPlaybackKey = readAloud.speech.active?.replyKey ?? null;
  const clearAutoScrollResumeTimer = () => {
    if (autoScrollResumeTimerRef.current !== null) {
      clearTimeout(autoScrollResumeTimerRef.current);
      autoScrollResumeTimerRef.current = null;
    }
  };
  const handleUserScroll = () => {
    setIsAutoScrollSuspended(true);
    clearAutoScrollResumeTimer();
    autoScrollResumeTimerRef.current = setTimeout(() => {
      autoScrollResumeTimerRef.current = null;
      setIsAutoScrollSuspended(false);
    }, AUTO_SCROLL_IDLE_RESUME_MS);
  };
  const resumeAutoScroll = () => {
    clearAutoScrollResumeTimer();
    setIsAutoScrollSuspended(false);
  };
  useEffect(() => {
    clearAutoScrollResumeTimer();
    setIsAutoScrollSuspended(false);
  }, [activeDocumentPlaybackKey, activeDocKey]);
  useEffect(() => clearAutoScrollResumeTimer, []);

  if (!document) {
    return (
      <Center height="100%" padding={6}>
        <EmptyState
          headingLevel={2}
          icon={<Icon icon={FileText} size="lg" color="secondary" />}
          title="Nothing open"
          description="Pick a document in the explorer on the left, a stage in the top bar, or press ⌘K."
          actions={
            <Button
              label="Quick open"
              variant="secondary"
              onClick={props.onOpenPalette}
            />
          }
        />
      </Center>
    );
  }

  const isNew = !document.isLoading && document.isMissing;
  const dirty = isDirty(document);
  const leafName = docLeafFilename(document.doc);

  const handleCopy = async () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(document.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    triggerTextDownload(document.content, leafName);
  };

  const modeDisplayLabel =
    props.viewMode === "edit"
      ? "Source Editor"
      : props.viewMode === "split"
        ? "Split View"
        : isMd && readerFormat === "markdown"
          ? "Markdown Viewer"
          : "Code Viewer";

  const showOpenTabs = openDocuments.length > 0 && Boolean(props.onSelectDocument);
  const hasHeader = showOpenTabs || Boolean(props.error);

  return (
    <>
    <Layout
      height="fill"
      header={
        hasHeader ? (
          <LayoutHeader padding={0} label="Document IDE header">
            <VStack gap={0} width="100%">
              {showOpenTabs && (
                <Section
                  variant="transparent"
                  height={SPACES_PANE_HEADER_HEIGHT}
                  paddingInline={2}
                  paddingBlock={0}
                  dividers={["bottom"]}
                >
                  <HStack
                    justify="between"
                    align="center"
                    gap={2}
                    width="100%"
                    height="100%"
                  >
                    <HStack
                      role="group"
                      aria-label="Open documents"
                      align="center"
                      gap={0.5}
                      isScrollable
                      style={{ flex: 1, minWidth: 0, scrollbarWidth: "none" }}
                    >
                      {openDocuments.map((tabDoc, index) => {
                        const isActive = tabDoc.key === document.key;
                        const tabDirty = isDirty(tabDoc);
                        const tabName = docLeafFilename(tabDoc.doc);
                        const prevActive = index > 0 && openDocuments[index - 1]?.key === document.key;
                        return (
                          <Fragment key={tabDoc.key}>
                            {index > 0 && !isActive && !prevActive && (
                              <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                            )}
                            <Item
                              label={
                                <Text
                                  size="sm"
                                  weight={isActive ? "semibold" : "normal"}
                                  maxLines={1}
                                >
                                  {tabName}
                                </Text>
                              }
                              density="compact"
                              isSelected={isActive}
                              aria-current={isActive ? "true" : undefined}
                              style={TAB_ITEM_STYLE}
                              startContent={
                                <Icon
                                  icon={docIcon(tabDoc.doc)}
                                  size="xsm"
                                  color={isActive ? "accent" : "secondary"}
                                />
                              }
                              endContent={
                                <HStack gap={0.5} align="center">
                                  {tabDirty && (
                                    <StatusDot
                                      variant="warning"
                                      label="Unsaved changes"
                                    />
                                  )}
                                  {props.onCloseDocument && (
                                    <IconButton
                                      label={`Close ${tabName}`}
                                      size="sm"
                                      variant="ghost"
                                      icon={<Icon icon={X} size="xsm" />}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        props.onCloseDocument?.(tabDoc.key);
                                      }}
                                    />
                                  )}
                                </HStack>
                              }
                              onClick={() => props.onSelectDocument?.(tabDoc.key)}
                            />
                          </Fragment>
                        );
                      })}
                    </HStack>

                    <HStack gap={1} align="center" style={{ flexShrink: 0 }}>
                      {isMd && props.viewMode === "render" && (
                        <SegmentedControl
                          label="Markdown viewer format"
                          size="sm"
                          value={readerFormat}
                          onChange={(v) => setReaderFormat(v as "markdown" | "code")}
                        >
                          <SegmentedControlItem
                            value="markdown"
                            label="Markdown"
                            icon={<Icon icon={BookOpenText} size="xsm" />}
                          />
                          <SegmentedControlItem
                            value="code"
                            label="Code"
                            icon={<Icon icon={Code2} size="xsm" />}
                          />
                        </SegmentedControl>
                      )}

                      {isMd && props.viewMode === "render" && readerFormat === "markdown" ? (
                        <IconButton
                          label={isWideReader ? "Center reading column" : "Expand reading width"}
                          tooltip={isWideReader ? "Centered reading width" : "Full reading width"}
                          size="sm"
                          variant={isWideReader ? "secondary" : "ghost"}
                          icon={<Icon icon={isWideReader ? Minimize2 : Maximize2} size="xsm" />}
                          onClick={() => setIsWideReader((w) => !w)}
                        />
                      ) : (
                        <IconButton
                          label={isWrapped ? "Disable line wrap" : "Wrap lines"}
                          tooltip={isWrapped ? "Disable line wrap" : "Wrap lines"}
                          size="sm"
                          variant={isWrapped ? "secondary" : "ghost"}
                          icon={<Icon icon={WrapText} size="xsm" />}
                          onClick={() => setIsWrapped((w) => !w)}
                        />
                      )}

                      <IconButton
                        label={copied ? "Copied to clipboard" : `Copy ${leafName}`}
                        tooltip={copied ? "Copied!" : `Copy ${leafName}`}
                        size="sm"
                        variant="ghost"
                        icon={
                          <Icon
                            icon={copied ? Check : Copy}
                            size="xsm"
                            color={copied ? "success" : undefined}
                          />
                        }
                        onClick={() => void handleCopy()}
                      />
                      <IconButton
                        label={`Download ${leafName}`}
                        tooltip={`Download ${leafName}`}
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Download} size="xsm" />}
                        onClick={handleDownload}
                      />
                    </HStack>
                  </HStack>
                </Section>
              )}

              {props.error && (
                <Section
                  variant="transparent"
                  padding={3}
                  dividers={["bottom"]}
                >
                  <Banner
                    status="error"
                    title="Couldn't save"
                    description={props.error}
                    isDismissable
                    onDismiss={props.onDismissError}
                  />
                </Section>
              )}
            </VStack>
          </LayoutHeader>
        ) : undefined
      }
      content={
        <LayoutContent padding={0} isScrollable={false} label="Document">
          {document.isLoading ? (
            <Center height="100%">
              <VStack gap={2} align="center">
                <Spinner label="Loading document" />
                <Text color="secondary">Loading {docShortTitle(document.doc)}…</Text>
              </VStack>
            </Center>
          ) : (
            <MarkdownStudio
              content={document.content}
              onChange={props.onChange}
              onSave={props.onSave}
              dirty={dirty}
              saving={props.isSaving}
              readonly={props.isReadonly}
              isMarkdown={isMd}
              languageHint={langInfo.codeLanguage}
              mode={props.viewMode}
              onModeChange={props.onViewModeChange}
              showHeader={false}
              fullHeight
              showLineNumbers
              renderAsCode={isMd && props.viewMode === "render" && readerFormat === "code"}
              isWideReader={isWideReader}
              isWrapped={isWrapped}
              previewViewportRef={previewViewportRef}
              placeholder={
                isNew
                  ? "This file doesn't exist yet. Start writing, then save to create it."
                  : undefined
              }
            />
          )}
        </LayoutContent>
      }
      footer={
        <LayoutFooter padding={0} hasDivider label="Document IDE status bar">
          <Section variant="transparent" paddingInline={3} paddingBlock={1}>
            <HStack justify="between" align="center" gap={2} wrap="wrap">
              <HStack gap={2} align="center">
                <HStack gap={1} align="center">
                  <StatusDot
                    variant={
                      dirty
                        ? "warning"
                        : props.isReadonly
                          ? "neutral"
                          : "success"
                    }
                    label={
                      dirty
                        ? "Unsaved changes"
                        : props.isReadonly
                          ? "Read-only"
                          : "Saved"
                    }
                  />
                  <Text type="supporting" size="xsm" color="secondary">
                    {dirty ? "Modified" : props.isReadonly ? "Read-only" : "Saved"}
                  </Text>
                </HStack>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Text type="supporting" size="xsm" color="secondary">
                  {langInfo.label}
                </Text>
                <Text type="supporting" size="xsm" color="secondary">
                  {`· ${modeDisplayLabel}`}
                </Text>
                {props.tasksSummary && props.tasksSummary.total > 0 && (
                  <>
                    <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                    <Button
                      size="sm"
                      variant="ghost"
                      label={`${props.tasksSummary.done}/${props.tasksSummary.total} tasks`}
                      icon={
                        <Icon
                          icon={
                            props.tasksSummary.done === props.tasksSummary.total
                              ? CheckCircle2
                              : ListChecks
                          }
                          size="xsm"
                          color={
                            props.tasksSummary.done === props.tasksSummary.total
                              ? "success"
                              : "secondary"
                          }
                        />
                      }
                      onClick={props.onOpenTasksTab}
                    />
                  </>
                )}
              </HStack>

              <HStack gap={2} align="center">
                <Text
                  type="supporting"
                  size="xsm"
                  color="secondary"
                  hasTabularNumbers
                >
                  {isMd
                    ? `${stats.lines} lines · ${stats.words} words${stats.readingMinutes > 0 ? ` · ${stats.readingMinutes} min read` : ""} · ${stats.byteSize}`
                    : `${stats.lines} lines · ${stats.byteSize}`}
                </Text>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Text type="supporting" size="xsm" color="secondary">
                  UTF-8 · LF · Spaces: 2
                </Text>
              </HStack>
            </HStack>
          </Section>
        </LayoutFooter>
      }
    />
    {showReadAloud && (
      <DocumentReadAloudFloatingControl
        leafName={leafName}
        readAloud={readAloud}
        autoScrollSuspended={isAutoScrollSuspended}
        onResumeAutoScroll={resumeAutoScroll}
      />
    )}
    <DocumentSpeechHighlight
      viewportRef={previewViewportRef}
      replyKey={`document:${document.key}`}
      active={readAloud.speech.active}
      plan={readAloud.speech.plan}
      enabled={
        showReadAloud &&
        props.viewMode !== "edit" &&
        !(isMd && props.viewMode === "render" && readerFormat === "code")
      }
      resetKey={`${activeDocKey}:${props.viewMode}:${readerFormat}:${isWideReader}`}
      autoScrollEnabled={!isAutoScrollSuspended}
      onUserScroll={handleUserScroll}
    />
    </>
  );
}

import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import {
  Layout,
  LayoutContent,
  LayoutFooter,
  LayoutHeader,
  LayoutPanel,
  StackItem,
} from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureViewDocument,
  BrowserSystemDesignClient,
  CanonicalSystemDesignDocument,
  SdDiagnostic,
  SdExportFormat,
  SdExportResult,
  SdImportFormat,
  SdImportPreview,
} from "@speckit-studio/client/browser";
import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  ListTree,
  PanelBottom,
  PanelRight,
  Pencil,
  RotateCcw,
  Search,
  Workflow,
  WrapText,
} from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatError } from "../../api";
import { useStudioPanel } from "../../panel-shortcuts/use-studio-panel";
import { resolveViewElementIds } from "./sd-canvas-state";
import {
  type SdCodeActivityEntry,
  SdCodeBottomPanel,
  type SdCodeBottomTab,
  SdCodeOutlinePanel,
  SdCodePropertiesPanel,
} from "./sd-code-inspector-panels";
import {
  SD_CODE_FILES,
  type SdCodeOutlineSymbol,
  buildCodeOutline,
  buildScopedDownloadFilename,
  expandCodeLineRange,
  findCodeMatchingLines,
  formatCodeByteSize,
} from "./sd-code-utils";
import { triggerTextDownload } from "./sd-svg-export";

export interface SdCodeViewProps {
  client: BrowserSystemDesignClient;
  projectId: string;
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  isReadonly: boolean;
  diagnostics?: readonly SdDiagnostic[];
  selectedElementId?: string | null;
  onSelectElement: (elementId: string) => void;
  onOpenDiagnostics?: () => void;
  onModelUpdated: () => Promise<void>;
}

const FILE_ICON: Record<SdExportFormat, typeof FileCode2> = {
  sdsl: FileCode2,
  mermaid: Workflow,
  markdown: FileText,
  json: Braces,
  drawio: FileCode2,
};

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const PROPERTIES_MIN_WIDTH_PX = 1040;

function formatTimestamp(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

export function SdCodeView(props: SdCodeViewProps) {
  const {
    client,
    projectId,
    model,
    activeView,
    isReadonly,
    diagnostics = [],
  } = props;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isWideContainer, setIsWideContainer] = useState(true);

  const [format, setFormat] = useState<SdExportFormat>("sdsl");
  const [scopeOverride, setScopeOverride] = useState<"view" | "full">("view");
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [isWrapped, setIsWrapped] = useState(false);

  const [exportResult, setExportResult] = useState<SdExportResult | null>(null);
  const [isLoadingCode, setIsLoadingCode] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Outline & find state
  const [outlineFilter, setOutlineFilter] = useState("");
  const [focusedSymbolId, setFocusedSymbolId] = useState<string | null>(null);
  const [findQuery, setFindQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  // Edit / Diff preview state
  const [editDraft, setEditDraft] = useState("");
  const [applyMode, setApplyMode] = useState<"merge" | "replace">("merge");
  const [importPreview, setImportPreview] = useState<SdImportPreview | null>(
    null,
  );
  const [editError, setEditError] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  // IDE console & properties panel state
  const [bottomTab, setBottomTab] = useState<SdCodeBottomTab>("problems");
  const [propertiesTab, setPropertiesTab] = useState<"properties" | "activity">(
    "properties",
  );
  const [outputLines, setOutputLines] = useState<string[]>([
    `[${formatTimestamp()}] System Design Code IDE initialized · rev ${model.revision}`,
  ]);
  const [activity, setActivity] = useState<SdCodeActivityEntry[]>([
    {
      id: "init",
      label: `Opened ${model.name || projectId}`,
      time: formatTimestamp(),
      variant: "neutral",
    },
  ]);

  const outlinePanel = useStudioPanel({
    slot: "nested-outline",
    label: "Symbol Outline",
    storageKey: "sd-code-outline",
    defaultOpen: true,
  });
  const outlineResize = useResizable({
    defaultSize: 248,
    minSize: 180,
    maxSize: 380,
    collapsible: true,
    isCollapsed: !outlinePanel.isOpen,
    onCollapseChange: (isCollapsed) => outlinePanel.setOpen(!isCollapsed),
    autoSaveId: "sd-code-outline",
  });
  const propertiesResize = useResizable({
    defaultSize: 264,
    minSize: 200,
    maxSize: 380,
    collapsible: true,
    defaultIsCollapsed: false,
    autoSaveId: "sd-code-properties",
  });
  const bottomResize = useResizable({
    defaultSize: 172,
    minSize: 96,
    maxSize: 420,
    direction: "vertical",
    collapsible: true,
    defaultIsCollapsed: diagnostics.length === 0,
    autoSaveId: "sd-code-console",
  });

  const reqGenRef = useRef(0);
  const prevViewIdRef = useRef<string | null>(activeView?.id ?? null);
  const codeViewportRef = useRef<HTMLElement | null>(null);
  const editorGutterRef = useRef<HTMLElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const appendLog = (
    message: string,
    variant: SdCodeActivityEntry["variant"] = "neutral",
  ) => {
    const ts = formatTimestamp();
    setOutputLines((prev) => [...prev.slice(-49), `[${ts}] ${message}`]);
    setActivity((prev) => [
      { id: `${Date.now()}_${Math.random()}`, label: message, time: ts, variant },
      ...prev.slice(0, 24),
    ]);
  };

  // Observe container width so the right Properties panel yields cleanly on compact panes
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) {
        setIsWideContainer(width >= PROPERTIES_MIN_WIDTH_PX);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const activeFile =
    SD_CODE_FILES.find((f) => f.format === format) ?? SD_CODE_FILES[0]!;
  const effectiveScope: "view" | "full" =
    activeView && scopeOverride === "view" ? "view" : "full";
  const isEditing = mode === "edit";

  // Reset temporary Full Project override when Header-Top View changes; warn on unsaved draft
  useEffect(() => {
    const nextViewId = activeView?.id ?? null;
    if (prevViewIdRef.current !== nextViewId) {
      if (isEditing && editDraft !== (exportResult?.content ?? "")) {
        const discard =
          typeof window === "undefined"
            ? true
            : window.confirm("Discard unsaved Code Edit draft?");
        if (!discard) return;
      }
      prevViewIdRef.current = nextViewId;
      setScopeOverride("view");
      setMode("view");
      setImportPreview(null);
      setEditError(null);
      setFocusedSymbolId(null);
    }
  }, [activeView?.id, isEditing, editDraft, exportResult?.content]);

  // Keep edit mode off for readonly or non-editable formats
  useEffect(() => {
    if ((!activeFile.isEditable || isReadonly) && mode === "edit") {
      setMode("view");
    }
  }, [activeFile.isEditable, isReadonly, mode]);

  // Fetch authoritative server export whenever project, format, scope, view, or revision changes
  useEffect(() => {
    const gen = ++reqGenRef.current;
    setIsLoadingCode(true);
    setLoadError(null);
    void client
      .exportSystemDesign(projectId, {
        format,
        viewId: effectiveScope === "view" ? activeView?.id : undefined,
      })
      .then((res) => {
        if (gen !== reqGenRef.current) return;
        setExportResult(res.export);
        setEditDraft(res.export.content);
        const lines = res.export.content.split("\n").length;
        const size = formatCodeByteSize(res.export.content);
        appendLog(
          `Loaded ${res.export.filename} (${lines} lines, ${size})`,
          "success",
        );
      })
      .catch((err) => {
        if (gen !== reqGenRef.current) return;
        const msg = formatError(err);
        setLoadError(msg);
        appendLog(`Export failed: ${msg}`, "error");
      })
      .finally(() => {
        if (gen === reqGenRef.current) setIsLoadingCode(false);
      });
  }, [client, projectId, format, effectiveScope, activeView?.id, model.revision]);

  const canonicalContent = exportResult?.content ?? "";
  const displayedCode = isEditing ? editDraft : canonicalContent;
  const isDirty = isEditing && editDraft !== canonicalContent;

  const scopedElementIds = useMemo(
    () =>
      effectiveScope === "view"
        ? resolveViewElementIds(model, activeView)
        : undefined,
    [effectiveScope, model, activeView],
  );
  const scopedElementCount =
    exportResult?.scope?.elementCount ??
    (scopedElementIds ? scopedElementIds.size : (model.elements ?? []).length);

  const outline = useMemo(
    () => buildCodeOutline(displayedCode, model, scopedElementIds),
    [displayedCode, model, scopedElementIds],
  );

  const activeSymbol: SdCodeOutlineSymbol | null = useMemo(() => {
    if (focusedSymbolId) {
      const explicit = outline.find((s) => s.id === focusedSymbolId);
      if (explicit) return explicit;
    }
    if (props.selectedElementId) {
      return (
        outline.find(
          (s) => s.kind === "element" && s.id === props.selectedElementId,
        ) ?? null
      );
    }
    return null;
  }, [focusedSymbolId, props.selectedElementId, outline]);

  const matchingLines = useMemo(
    () => findCodeMatchingLines(canonicalContent, findQuery),
    [canonicalContent, findQuery],
  );

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [findQuery, format, effectiveScope, activeView?.id]);

  const safeMatchIdx =
    matchingLines.length > 0 ? activeMatchIdx % matchingLines.length : 0;
  const activeMatchLine =
    matchingLines.length > 0 ? matchingLines[safeMatchIdx]! : null;

  const highlightLines = useMemo(() => {
    if (matchingLines.length > 0) return matchingLines;
    if (activeSymbol) {
      return expandCodeLineRange(activeSymbol.lineNumber, activeSymbol.endLine);
    }
    return undefined;
  }, [matchingLines, activeSymbol]);

  const scrollToLine = (lineNumber: number) => {
    const root = codeViewportRef.current;
    if (!root) return;
    const el = root.querySelector(`[data-line="${lineNumber}"]`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  };

  useEffect(() => {
    if (!isEditing && activeMatchLine !== null) {
      scrollToLine(activeMatchLine);
    }
  }, [activeMatchLine, isEditing]);

  const handleSelectSymbol = (sym: SdCodeOutlineSymbol) => {
    setFocusedSymbolId(sym.id);
    if (!isEditing) {
      scrollToLine(sym.lineNumber);
    } else if (editorTextareaRef.current) {
      const lines = editDraft.split("\n");
      let offset = 0;
      for (let i = 0; i < Math.min(sym.lineNumber - 1, lines.length); i++) {
        offset += lines[i]!.length + 1;
      }
      editorTextareaRef.current.focus();
      editorTextareaRef.current.setSelectionRange(offset, offset);
    }
  };

  const handleJumpToDiagnostic = (diag: SdDiagnostic) => {
    const matched = outline.find((s) => s.id === diag.entityId);
    if (matched) {
      handleSelectSymbol(matched);
    } else if (diag.entityType === "element") {
      props.onSelectElement(diag.entityId);
    }
  };

  const filename =
    exportResult?.filename ??
    buildScopedDownloadFilename(projectId, format, effectiveScope, activeView);
  const scopeLabel =
    effectiveScope === "view" && activeView ? activeView.name : "Full Project";
  const effectiveApplyMode: "merge" | "replace" =
    effectiveScope === "view" ? "merge" : applyMode;

  const handleCopy = async () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      appendLog(`Copied ${filename} to clipboard`, "success");
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    triggerTextDownload(displayedCode, filename);
    appendLog(`Downloaded ${filename}`, "success");
  };

  const handlePreviewDiff = async () => {
    if (isReadonly || !activeFile.isEditable || !editDraft.trim()) return;
    setIsApplying(true);
    setEditError(null);
    try {
      const res = await client.previewSystemDesignImport(projectId, {
        format: format as SdImportFormat,
        content: editDraft,
      });
      setImportPreview(res.preview);
      setBottomTab("preview");
      if (bottomResize.isCollapsed) bottomResize.expand();
      appendLog(
        `Previewed ${res.preview.operations.length} import operations (${res.preview.warnings.length} warnings)`,
        res.preview.warnings.length > 0 ? "warning" : "success",
      );
    } catch (err) {
      const msg = formatError(err);
      setEditError(msg);
      setImportPreview(null);
      appendLog(`Preview failed: ${msg}`, "error");
    } finally {
      setIsApplying(false);
    }
  };

  const handleApplyEdit = async (requestedMode: "merge" | "replace") => {
    if (isReadonly || !activeFile.isEditable) return;
    const finalMode = effectiveScope === "view" ? "merge" : requestedMode;
    setIsApplying(true);
    setEditError(null);
    try {
      await client.applySystemDesignImport(projectId, {
        format: format as SdImportFormat,
        content: editDraft,
        mode: finalMode,
        scopedViewId: effectiveScope === "view" ? activeView?.id : null,
        expectedRevision: model.revision,
        confirmDestructive: finalMode === "replace",
      });
      setMode("view");
      setImportPreview(null);
      appendLog(
        finalMode === "replace"
          ? `Replaced full project from ${filename}`
          : `Merged edits from ${filename}`,
        "success",
      );
      await props.onModelUpdated();
    } catch (err) {
      const msg = formatError(err);
      setEditError(msg);
      appendLog(`Apply failed: ${msg}`, "error");
    } finally {
      setIsApplying(false);
    }
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${editDraft.slice(0, start)}  ${editDraft.slice(end)}`;
      setEditDraft(next);
      setImportPreview(null);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (importPreview) {
        void handleApplyEdit(effectiveApplyMode);
      } else {
        void handlePreviewDiff();
      }
    }
  };

  const lineCount = displayedCode ? displayedCode.split("\n").length : 0;
  const byteSize = formatCodeByteSize(displayedCode);
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter(
    (d) => d.severity === "warning",
  ).length;
  const showPropertiesSlot = isWideContainer;

  return (
    <Layout
      ref={rootRef}
      height="fill"
      header={
        <LayoutHeader padding={0} hasDivider label="System Design Code IDE header">
          <VStack gap={0} width="100%">
            {/* Row 1: IDE File Tabs + Mode / Scope / Panel Toggles */}
            <Section
              variant="transparent"
              paddingInline={3}
              paddingBlockStart={1}
              paddingBlockEnd={0}
              dividers={["bottom"]}
            >
              <HStack justify="between" align="center" gap={2} wrap="wrap">
                <TabList
                  value={format}
                  onChange={(v) => {
                    setFormat(v as SdExportFormat);
                    setMode("view");
                    setFocusedSymbolId(null);
                    setImportPreview(null);
                    setEditError(null);
                  }}
                  size="sm"
                >
                  {SD_CODE_FILES.map((file) => (
                    <Tab
                      key={file.format}
                      value={file.format}
                      label={file.filename}
                      icon={<Icon icon={FILE_ICON[file.format]} size="xsm" />}
                    />
                  ))}
                </TabList>

                <HStack gap={1.5} align="center" wrap="wrap">
                  {!isReadonly && activeFile.isEditable && (
                    <SegmentedControl
                      label="Code editor mode"
                      size="sm"
                      value={mode}
                      onChange={(v) => {
                        const next = v as "view" | "edit";
                        if (next === "edit") {
                          setEditDraft(canonicalContent);
                          setImportPreview(null);
                          setEditError(null);
                        }
                        setMode(next);
                      }}
                    >
                      <SegmentedControlItem
                        value="view"
                        label="View"
                        icon={<Icon icon={Eye} size="xsm" />}
                      />
                      <SegmentedControlItem
                        value="edit"
                        label="Edit"
                        icon={<Icon icon={Pencil} size="xsm" />}
                      />
                    </SegmentedControl>
                  )}

                  {activeView && !isEditing && (
                    <Selector
                      label="Export scope"
                      isLabelHidden
                      size="sm"
                      variant="ghost"
                      value={effectiveScope}
                      onChange={(v) => {
                        if (v === "view" || v === "full") setScopeOverride(v);
                      }}
                      options={[
                        {
                          value: "view",
                          label: `${activeView.name} (${scopedElementCount})`,
                        },
                        {
                          value: "full",
                          label: `Full Project (${(model.elements ?? []).length})`,
                        },
                      ]}
                    />
                  )}

                  <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />

                  <IconButton
                    label={isWrapped ? "Disable line wrap" : "Wrap lines"}
                    tooltip={isWrapped ? "Disable line wrap" : "Wrap lines"}
                    size="sm"
                    variant={isWrapped ? "secondary" : "ghost"}
                    icon={<Icon icon={WrapText} size="sm" />}
                    onClick={() => setIsWrapped((w) => !w)}
                  />
                  <IconButton
                    label={
                      outlinePanel.isOpen
                        ? "Hide symbol outline"
                        : "Show symbol outline"
                    }
                    tooltip={
                      outlinePanel.isOpen
                        ? "Hide symbol outline"
                        : "Show symbol outline"
                    }
                    size="sm"
                    variant={outlinePanel.isOpen ? "secondary" : "ghost"}
                    icon={<Icon icon={ListTree} size="sm" />}
                    onClick={outlinePanel.toggle}
                  />
                  <IconButton
                    label={
                      bottomResize.isCollapsed
                        ? "Show console panel"
                        : "Hide console panel"
                    }
                    tooltip={
                      bottomResize.isCollapsed
                        ? "Show Problems & Output"
                        : "Hide Problems & Output"
                    }
                    size="sm"
                    variant={!bottomResize.isCollapsed ? "secondary" : "ghost"}
                    icon={<Icon icon={PanelBottom} size="sm" />}
                    onClick={() =>
                      bottomResize.isCollapsed
                        ? bottomResize.expand()
                        : bottomResize.collapse()
                    }
                  />
                  {showPropertiesSlot && (
                    <IconButton
                      label={
                        propertiesResize.isCollapsed
                          ? "Show properties panel"
                          : "Hide properties panel"
                      }
                      tooltip={
                        propertiesResize.isCollapsed
                          ? "Show file properties"
                          : "Hide file properties"
                      }
                      size="sm"
                      variant={
                        !propertiesResize.isCollapsed ? "secondary" : "ghost"
                      }
                      icon={<Icon icon={PanelRight} size="sm" />}
                      onClick={() =>
                        propertiesResize.isCollapsed
                          ? propertiesResize.expand()
                          : propertiesResize.collapse()
                      }
                    />
                  )}
                  <IconButton
                    label={copied ? "Copied to clipboard" : "Copy source"}
                    tooltip={copied ? "Copied!" : "Copy source"}
                    size="sm"
                    variant="ghost"
                    icon={
                      <Icon
                        icon={copied ? Check : Copy}
                        size="sm"
                        color={copied ? "success" : undefined}
                      />
                    }
                    onClick={() => void handleCopy()}
                  />
                  <IconButton
                    label={`Download ${filename}`}
                    tooltip={`Download ${filename}`}
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Download} size="sm" />}
                    onClick={handleDownload}
                  />
                </HStack>
              </HStack>
            </Section>

            {/* Row 2: IDE Breadcrumb + Find-in-File / Edit Actions */}
            <Section variant="transparent" paddingInline={3} paddingBlock={1.5}>
              <HStack justify="between" align="center" gap={2} wrap="wrap">
                <HStack gap={1} align="center" wrap="wrap">
                  <Icon icon={Code2} size="xsm" color="secondary" />
                  <Text type="supporting" size="xsm" color="secondary">
                    {projectId}
                  </Text>
                  <Icon icon={ChevronRight} size="xsm" color="secondary" />
                  <Text type="supporting" size="xsm" weight="medium">
                    {filename}
                  </Text>
                  <Badge
                    label={`${scopeLabel} · ${scopedElementCount}`}
                    variant={effectiveScope === "view" && activeView ? "info" : "neutral"}
                  />
                  {activeSymbol && (
                    <>
                      <Icon icon={ChevronRight} size="xsm" color="secondary" />
                      <Text type="supporting" size="xsm" color="secondary">
                        {`${activeSymbol.label} (L${activeSymbol.lineNumber}${activeSymbol.endLine > activeSymbol.lineNumber ? `–L${activeSymbol.endLine}` : ""})`}
                      </Text>
                    </>
                  )}
                  {isDirty && <Badge label="Modified" variant="warning" />}
                </HStack>

                {!isEditing ? (
                  <HStack gap={1} align="center">
                    <TextInput
                      type="search"
                      label="Find in file"
                      isLabelHidden
                      size="sm"
                      width={216}
                      startIcon={<Icon icon={Search} size="xsm" />}
                      hasClear
                      placeholder="Find in file…"
                      value={findQuery}
                      onChange={setFindQuery}
                      onEnter={() => {
                        if (matchingLines.length > 0) {
                          setActiveMatchIdx(
                            (i) => (i + 1) % matchingLines.length,
                          );
                        }
                      }}
                    />
                    {findQuery.trim().length > 0 && (
                      <>
                        <Text
                          type="supporting"
                          size="xsm"
                          color="secondary"
                          hasTabularNumbers
                          textWrap="nowrap"
                        >
                          {matchingLines.length > 0
                            ? `${safeMatchIdx + 1} / ${matchingLines.length}`
                            : "0 matches"}
                        </Text>
                        <IconButton
                          label="Previous match"
                          size="sm"
                          variant="ghost"
                          isDisabled={matchingLines.length === 0}
                          icon={<Icon icon={ChevronUp} size="sm" />}
                          onClick={() =>
                            setActiveMatchIdx(
                              (i) =>
                                (i - 1 + matchingLines.length) %
                                matchingLines.length,
                            )
                          }
                        />
                        <IconButton
                          label="Next match"
                          size="sm"
                          variant="ghost"
                          isDisabled={matchingLines.length === 0}
                          icon={<Icon icon={ChevronDown} size="sm" />}
                          onClick={() =>
                            setActiveMatchIdx(
                              (i) => (i + 1) % matchingLines.length,
                            )
                          }
                        />
                      </>
                    )}
                  </HStack>
                ) : (
                  <HStack gap={1.5} align="center" wrap="wrap">
                    {effectiveScope === "view" && activeView ? (
                      <>
                        <Badge label="Scoped Merge" variant="info" />
                        <Button
                          label="Switch to Full Project"
                          size="sm"
                          variant="ghost"
                          isDisabled={isApplying}
                          onClick={() => {
                            setScopeOverride("full");
                            setMode("view");
                            setImportPreview(null);
                            setEditError(null);
                          }}
                        />
                      </>
                    ) : (
                      <Selector
                        label="Apply mode"
                        isLabelHidden
                        size="sm"
                        value={effectiveApplyMode}
                        onChange={(v) => {
                          if (v === "merge" || v === "replace") {
                            setApplyMode(v);
                          }
                        }}
                        options={[
                          { value: "merge", label: "Non-Destructive Merge" },
                          { value: "replace", label: "Replace Full Project" },
                        ]}
                      />
                    )}
                    <Button
                      label="Discard"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={RotateCcw} size="xsm" />}
                      isDisabled={!isDirty || isApplying}
                      onClick={() => {
                        setEditDraft(canonicalContent);
                        setImportPreview(null);
                        setEditError(null);
                      }}
                    />
                    <Button
                      label={isApplying ? "Checking…" : "Preview Diff"}
                      size="sm"
                      variant="secondary"
                      isDisabled={!isDirty || isApplying}
                      onClick={() => void handlePreviewDiff()}
                    />
                    <Button
                      label={
                        effectiveApplyMode === "replace"
                          ? "Apply & Replace"
                          : "Apply Merge"
                      }
                      size="sm"
                      variant={
                        effectiveApplyMode === "replace"
                          ? "destructive"
                          : "primary"
                      }
                      isDisabled={!isDirty || isApplying}
                      onClick={() => void handleApplyEdit(effectiveApplyMode)}
                    />
                  </HStack>
                )}
              </HStack>
            </Section>
          </VStack>
        </LayoutHeader>
      }
      start={
        <>
          <LayoutPanel
            label="Symbol outline"
            padding={0}
            resizable={outlineResize}
          >
            <SdCodeOutlinePanel
              symbols={outline}
              activeSymbolId={activeSymbol?.id ?? null}
              filterQuery={outlineFilter}
              onChangeFilterQuery={setOutlineFilter}
              onSelectSymbol={handleSelectSymbol}
            />
          </LayoutPanel>
          <ResizeHandle
            direction="horizontal"
            hasDivider
            isAlwaysVisible={false}
            resizable={outlineResize.props}
            label="Resize symbol outline"
          />
        </>
      }
      content={
        <LayoutContent
          padding={0}
          isScrollable={false}
          label="View-scoped architecture code view"
        >
          <VStack gap={0} height="100%" width="100%">
            {loadError && (
              <Section variant="transparent" padding={3} dividers={["bottom"]}>
                <Banner
                  status="error"
                  title="Code export error"
                  description={loadError}
                />
              </Section>
            )}
            {editError && (
              <Section variant="transparent" padding={3} dividers={["bottom"]}>
                <Banner
                  status="error"
                  title="Code import error"
                  description={editError}
                  isDismissable
                  onDismiss={() => setEditError(null)}
                />
              </Section>
            )}

            {/* Primary Editor Surface */}
            <StackItem
              size="fill"
              style={{
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
              {!isEditing ? (
                <VStack
                  ref={codeViewportRef}
                  gap={0}
                  className="sk-erd-code-surface"
                  width="100%"
                  style={
                    showPropertiesSlot && !propertiesResize.isCollapsed
                      ? { paddingInlineEnd: "var(--spacing-2)" }
                      : undefined
                  }
                >
                  {isLoadingCode && !displayedCode ? (
                    <Section variant="transparent" padding={6}>
                      <HStack gap={2} align="center" justify="center">
                        <Spinner size="sm" label={`Generating ${filename}…`} />
                        <Text size="sm" color="secondary">
                          {`Generating ${filename}…`}
                        </Text>
                      </HStack>
                    </Section>
                  ) : !displayedCode.trim() ? (
                    <Section variant="transparent" padding={6}>
                      <EmptyState
                        isCompact
                        icon={<Icon icon={FileCode2} size="lg" color="secondary" />}
                        title="No architecture code yet"
                        description="Add elements on the Canvas or Catalog, or switch to Edit mode to author Architecture DSL directly."
                      />
                    </Section>
                  ) : (
                    <CodeBlock
                      code={displayedCode}
                      language={activeFile.language}
                      hasLineNumbers
                      highlightLines={highlightLines}
                      isWrapped={isWrapped}
                      hasCopyButton={false}
                      hasLanguageLabel={false}
                      size="sm"
                      width="100%"
                      container="section"
                    />
                  )}
                </VStack>
              ) : (
                <HStack gap={0} className="sk-erd-code-editor-wrap" width="100%">
                  {!isWrapped && (
                    <VStack
                      ref={editorGutterRef}
                      gap={0}
                      className="sk-erd-code-gutter"
                      aria-hidden="true"
                    >
                      {Array.from(
                        { length: Math.max(1, lineCount) },
                        (_, idx) => (
                          <Text
                            key={idx + 1}
                            as="div"
                            type="inherit"
                            color="secondary"
                            hasTabularNumbers
                          >
                            {idx + 1}
                          </Text>
                        ),
                      )}
                    </VStack>
                  )}
                  <textarea
                    ref={editorTextareaRef}
                    className="sk-erd-code-textarea"
                    aria-label={`Code output (${filename})`}
                    spellCheck={false}
                    wrap={isWrapped ? "soft" : "off"}
                    value={editDraft}
                    onChange={(e) => {
                      setEditDraft(e.target.value);
                      setImportPreview(null);
                    }}
                    onKeyDown={handleEditorKeyDown}
                    onScroll={(e) => {
                      if (editorGutterRef.current) {
                        editorGutterRef.current.scrollTop =
                          e.currentTarget.scrollTop;
                      }
                    }}
                  />
                </HStack>
              )}
            </StackItem>

            {/* Collapsible Bottom Console (Problems / Output / Import Preview) */}
            <ResizeHandle
              direction="vertical"
              hasDivider
              isReversed
              isAlwaysVisible={false}
              resizable={bottomResize.props}
              label="Resize console panel"
            />
            {!bottomResize.isCollapsed && (
              <SdCodeBottomPanel
                height={bottomResize.size}
                activeTab={bottomTab}
                onChangeTab={setBottomTab}
                onCollapse={bottomResize.collapse}
                diagnostics={diagnostics}
                outputLog={outputLines.join("\n")}
                importPreview={importPreview}
                onJumpToDiagnostic={handleJumpToDiagnostic}
              />
            )}
          </VStack>
        </LayoutContent>
      }
      end={
        showPropertiesSlot ? (
          <>
            <ResizeHandle
              direction="horizontal"
              hasDivider
              isReversed
              isAlwaysVisible={false}
              resizable={propertiesResize.props}
              label="Resize properties panel"
            />
            <LayoutPanel
              label="File properties"
              padding={0}
              resizable={propertiesResize}
            >
              <SdCodePropertiesPanel
                activeTab={propertiesTab}
                onChangeTab={setPropertiesTab}
                filename={filename}
                projectId={projectId}
                scopeLabel={scopeLabel}
                activeFile={activeFile}
                lineCount={lineCount}
                byteSize={byteSize}
                revision={model.revision}
                scopedElementCount={scopedElementCount}
                totalElementCount={(model.elements ?? []).length}
                relationshipCount={(model.relationships ?? []).length}
                flowCount={(model.runtimeFlows ?? []).length}
                adrCount={(model.adrs ?? []).length}
                activeSymbol={activeSymbol}
                isReadonly={isReadonly}
                isEditing={isEditing}
                activity={activity}
                onInspectSelectedElement={
                  activeSymbol?.kind === "element"
                    ? () => props.onSelectElement(activeSymbol.id)
                    : undefined
                }
                onToggleEdit={() => {
                  if (!isEditing) {
                    setEditDraft(canonicalContent);
                    setImportPreview(null);
                    setEditError(null);
                  }
                  setMode(isEditing ? "view" : "edit");
                }}
                onCopy={() => void handleCopy()}
                onDownload={handleDownload}
              />
            </LayoutPanel>
          </>
        ) : undefined
      }
      footer={
        <LayoutFooter padding={0} hasDivider label="Code IDE status bar">
          <Section variant="transparent" paddingInline={3} paddingBlock={1}>
            <HStack justify="between" align="center" gap={2} wrap="wrap">
              <HStack gap={2} align="center">
                <HStack gap={1} align="center">
                  <StatusDot
                    variant={
                      isDirty
                        ? "warning"
                        : isReadonly
                          ? "neutral"
                          : "success"
                    }
                    label={
                      isDirty
                        ? "Unsaved edits"
                        : isReadonly
                          ? "Read-only"
                          : "Synced"
                    }
                  />
                  <Text type="supporting" size="xsm" color="secondary">
                    {isDirty
                      ? "Modified"
                      : isReadonly
                        ? "Read-only"
                        : "Synced"}
                  </Text>
                </HStack>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Text type="supporting" size="xsm" color="secondary">
                  {activeFile.label}
                </Text>
                <Text
                  type="supporting"
                  size="xsm"
                  color="secondary"
                  hasTabularNumbers
                >
                  {`rev ${model.revision}`}
                </Text>
                <Divider orientation="vertical" style={TOOLBAR_DIVIDER_STYLE} />
                <Button
                  size="sm"
                  variant="ghost"
                  label={
                    errorCount > 0
                      ? `${errorCount} err${warningCount > 0 ? ` · ${warningCount} warn` : ""}`
                      : warningCount > 0
                        ? `${warningCount} warn`
                        : "0 issues"
                  }
                  icon={
                    <Icon
                      icon={
                        errorCount > 0
                          ? AlertCircle
                          : warningCount > 0
                            ? AlertTriangle
                            : CheckCircle2
                      }
                      size="xsm"
                      color={
                        errorCount > 0
                          ? "error"
                          : warningCount > 0
                            ? "warning"
                            : "success"
                      }
                    />
                  }
                  onClick={() => {
                    if (bottomResize.isCollapsed) {
                      setBottomTab("problems");
                      bottomResize.expand();
                    } else if (bottomTab !== "problems") {
                      setBottomTab("problems");
                    } else if (props.onOpenDiagnostics) {
                      props.onOpenDiagnostics();
                    } else {
                      bottomResize.collapse();
                    }
                  }}
                />
              </HStack>

              <HStack gap={2} align="center">
                <Text
                  type="supporting"
                  size="xsm"
                  color="secondary"
                  hasTabularNumbers
                >
                  {`${lineCount} lines · ${byteSize}`}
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
  );
}

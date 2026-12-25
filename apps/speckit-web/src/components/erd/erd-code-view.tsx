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
  BrowserErdClient,
  CanonicalSchemaDocument,
  ErdDiagnostic,
  ErdExportFormat,
  ErdImportFormat,
  ErdImportPreview,
  ErdProjectSummary,
  SubDiagramDocument,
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
import {
  type ErdCodeActivityEntry,
  ErdCodeBottomPanel,
  type ErdCodeBottomTab,
  ErdCodeOutlinePanel,
  ErdCodePropertiesPanel,
} from "./erd-code-inspector-panels";
import {
  ERD_CODE_FILES,
  type SchemaCodeSymbol,
  buildClientSchemaCode,
  describeCodeScope,
  expandLineRange,
  extractCodeSymbols,
  findMatchingLines,
  formatByteSize,
  formatScopedExportFilename,
  projectSchemaForDiagram,
} from "./erd-code-utils";

export interface CodeServerOutput {
  format: ErdExportFormat;
  scope: "project" | "diagram";
  diagramId: string | null;
  diagramUpdatedAt: string | null;
  revision: number;
  filename: string;
  mimeType: string;
  content: string;
}

/** Returns `"diagram"` when the header-top selection changes so any temporary Full Project override resets. */
export function resolveNextCodeScopeOnDiagramChange(
  prevDiagramId: string | null,
  nextDiagramId: string | null,
): "diagram" | null {
  return prevDiagramId !== nextDiagramId ? "diagram" : null;
}

/** Checks whether a cached server export matches the exact active format, scope, diagram, and revision. */
export function isMatchingCodeServerOutput(
  output: CodeServerOutput | null,
  expected: {
    format: ErdExportFormat;
    scope: "project" | "diagram";
    diagramId: string | null;
    diagramUpdatedAt: string | null;
    revision: number;
  },
): output is CodeServerOutput {
  return (
    output !== null &&
    output.format === expected.format &&
    output.scope === expected.scope &&
    output.diagramId === expected.diagramId &&
    output.diagramUpdatedAt === expected.diagramUpdatedAt &&
    output.revision === expected.revision
  );
}

/** Enforces non-destructive merge semantics while editing a partial domain/sub-diagram snippet. */
export function resolveCodeApplyMode(
  requestedMode: "replace" | "merge",
  isScopedToSubset: boolean,
): "replace" | "merge" {
  return isScopedToSubset ? "merge" : requestedMode;
}

export interface ErdCodeViewProps {
  client: BrowserErdClient;
  project: ErdProjectSummary;
  schema: CanonicalSchemaDocument;
  activeDiagram: SubDiagramDocument | null;
  diagnostics: ErdDiagnostic[];
  selectedTableId: string | null;
  isReadonly: boolean;
  onSelectTable: (tableId: string) => void;
  onOpenDiagnostics: () => void;
  onSchemaApplied: () => Promise<void> | void;
  onDirtyChange?: (isDirty: boolean) => void;
}

const FILE_ICON: Record<ErdExportFormat, typeof FileCode2> = {
  sql: FileCode2,
  dbml: FileCode2,
  json: Braces,
  markdown: FileText,
  drawio: Workflow,
};

const TOOLBAR_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

const PROPERTIES_MIN_WIDTH_PX = 1040;

function formatTimestamp(): string {
  return new Date().toTimeString().slice(0, 8);
}

export function ErdCodeView(props: ErdCodeViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [isWideContainer, setIsWideContainer] = useState(true);

  const [format, setFormat] = useState<ErdExportFormat>("sql");
  const [scope, setScope] = useState<"project" | "diagram">("diagram");
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [isWrapped, setIsWrapped] = useState(false);

  const [outlineFilter, setOutlineFilter] = useState("");
  const [findQuery, setFindQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const [serverOutput, setServerOutput] = useState<CodeServerOutput | null>(
    null,
  );
  const [isLoadingCode, setIsLoadingCode] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Edit mode state
  const [draft, setDraft] = useState("");
  const [applyMode, setApplyMode] = useState<"replace" | "merge">("replace");
  const [preview, setPreview] = useState<ErdImportPreview | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  // IDE console & properties panel state
  const [bottomTab, setBottomTab] = useState<ErdCodeBottomTab>("problems");
  const [propertiesTab, setPropertiesTab] = useState<"properties" | "activity">(
    "properties",
  );
  const [outputLines, setOutputLines] = useState<string[]>([
    `[${formatTimestamp()}] ERD Code IDE initialized · rev ${props.schema.revision}`,
  ]);
  const [activity, setActivity] = useState<ErdCodeActivityEntry[]>([
    {
      id: "init",
      label: `Opened ${props.project.name || props.project.id}`,
      time: formatTimestamp(),
      variant: "neutral",
    },
  ]);

  const outlinePanel = useStudioPanel({
    slot: "nested-outline",
    label: "Schema Outline",
    storageKey: "erd-code-outline",
    defaultOpen: true,
  });
  const outlineResize = useResizable({
    defaultSize: 248,
    minSize: 180,
    maxSize: 380,
    collapsible: true,
    isCollapsed: !outlinePanel.isOpen,
    onCollapseChange: (isCollapsed) => outlinePanel.setOpen(!isCollapsed),
    autoSaveId: "erd-code-outline",
  });
  const propertiesResize = useResizable({
    defaultSize: 264,
    minSize: 200,
    maxSize: 380,
    collapsible: true,
    defaultIsCollapsed: false,
    autoSaveId: "erd-code-properties",
  });
  const bottomResize = useResizable({
    defaultSize: 172,
    minSize: 96,
    maxSize: 420,
    direction: "vertical",
    collapsible: true,
    defaultIsCollapsed: props.diagnostics.length === 0,
    autoSaveId: "erd-code-console",
  });
  const isOutlineVisible = outlinePanel.isOpen;

  const [focusedSymbolId, setFocusedSymbolId] = useState<string | null>(null);
  const prevDiagramIdRef = useRef<string | null>(
    props.activeDiagram?.id ?? null,
  );
  const codeViewportRef = useRef<HTMLElement | null>(null);
  const editorGutterRef = useRef<HTMLElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const appendLog = (
    message: string,
    variant: ErdCodeActivityEntry["variant"] = "neutral",
  ) => {
    const ts = formatTimestamp();
    setOutputLines((prev) => [...prev.slice(-49), `[${ts}] ${message}`]);
    setActivity((prev) => [
      { id: `${Date.now()}_${Math.random()}`, label: message, time: ts, variant },
      ...prev.slice(0, 24),
    ]);
  };

  // Yield the right Properties panel automatically when container width narrows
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
    ERD_CODE_FILES.find((f) => f.format === format) ?? ERD_CODE_FILES[0]!;
  const effectiveScope: "project" | "diagram" =
    scope === "diagram" && props.activeDiagram ? "diagram" : "project";
  const isSubsetDiagram = Boolean(
    props.activeDiagram && props.activeDiagram.mode !== "all",
  );
  const isScopedToSubset = effectiveScope === "diagram" && isSubsetDiagram;
  const activeDiagramId =
    effectiveScope === "diagram" ? (props.activeDiagram?.id ?? null) : null;
  const activeDiagramUpdatedAt =
    effectiveScope === "diagram"
      ? (props.activeDiagram?.updatedAt ?? null)
      : null;

  // Reset temporary Full Project override, outline selection, and edit mode when header-top diagram changes
  useEffect(() => {
    const nextDiagramId = props.activeDiagram?.id ?? null;
    const nextScope = resolveNextCodeScopeOnDiagramChange(
      prevDiagramIdRef.current,
      nextDiagramId,
    );
    if (nextScope !== null) {
      prevDiagramIdRef.current = nextDiagramId;
      setScope(nextScope);
      setFocusedSymbolId(null);
      setActiveMatchIdx(0);
      setMode("view");
      setPreview(null);
      setEditError(null);
    }
  }, [props.activeDiagram?.id]);

  const scopedSchema = useMemo(
    () =>
      projectSchemaForDiagram(
        props.schema,
        props.activeDiagram,
        effectiveScope,
      ),
    [props.schema, props.activeDiagram, effectiveScope],
  );
  const scopeInfo = useMemo(
    () =>
      describeCodeScope(
        props.schema,
        scopedSchema,
        props.activeDiagram,
        effectiveScope,
      ),
    [props.schema, scopedSchema, props.activeDiagram, effectiveScope],
  );

  // Fetch authoritative server export whenever project, revision, format, or active diagram/scope changes
  useEffect(() => {
    let cancelled = false;
    setIsLoadingCode(true);
    setLoadError(null);
    props.client
      .exportErdSchema(props.project.id, {
        format,
        ...(effectiveScope === "diagram" && props.activeDiagram
          ? { diagramId: props.activeDiagram.id }
          : {}),
      })
      .then((res) => {
        if (cancelled) return;
        setServerOutput({
          format,
          scope: effectiveScope,
          diagramId: activeDiagramId,
          diagramUpdatedAt: activeDiagramUpdatedAt,
          revision: props.schema.revision,
          filename: res.filename,
          mimeType: res.mimeType,
          content: res.content,
        });
        const lines = res.content.split("\n").length;
        appendLog(
          `Loaded ${res.filename} (${lines} lines, ${formatByteSize(res.content)})`,
          "success",
        );
      })
      .catch((e) => {
        if (!cancelled) {
          const msg = formatError(e);
          setLoadError(msg);
          appendLog(`Export fallback: ${msg}`, "warning");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCode(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    props.client,
    props.project.id,
    props.schema.revision,
    format,
    effectiveScope,
    activeDiagramId,
    activeDiagramUpdatedAt,
  ]);

  const fallbackCode = useMemo(
    () => buildClientSchemaCode(scopedSchema, props.project.name, format),
    [scopedSchema, props.project.name, format],
  );

  const hasMatchingServerOutput = isMatchingCodeServerOutput(serverOutput, {
    format,
    scope: effectiveScope,
    diagramId: activeDiagramId,
    diagramUpdatedAt: activeDiagramUpdatedAt,
    revision: props.schema.revision,
  });

  const canonicalCode = hasMatchingServerOutput
    ? serverOutput.content
    : fallbackCode;
  const filename = hasMatchingServerOutput
    ? serverOutput.filename
    : formatScopedExportFilename(
        props.project.id,
        format,
        props.activeDiagram,
        effectiveScope,
      );
  const mimeType = hasMatchingServerOutput
    ? serverOutput.mimeType
    : "text/plain";

  // Keep edit mode unavailable on non-editable or readonly tabs
  useEffect(() => {
    if ((!activeFile.isEditable || props.isReadonly) && mode === "edit") {
      setMode("view");
    }
  }, [activeFile.isEditable, props.isReadonly, mode]);

  // Seed draft when entering edit mode or when canonical code changes while not dirty
  const isDirty = mode === "edit" && draft !== canonicalCode;
  const effectiveApplyMode = resolveCodeApplyMode(applyMode, isScopedToSubset);
  useEffect(() => {
    props.onDirtyChange?.(isDirty);
    return () => {
      props.onDirtyChange?.(false);
    };
  }, [isDirty, props.onDirtyChange]);
  useEffect(() => {
    if (mode === "view") {
      setDraft(canonicalCode);
      setPreview(null);
      setEditError(null);
    }
  }, [canonicalCode, mode]);

  const displayedCode = mode === "edit" ? draft : canonicalCode;
  const symbols = useMemo(
    () => extractCodeSymbols(displayedCode, format, scopedSchema),
    [displayedCode, format, scopedSchema],
  );

  const activeSymbol: SchemaCodeSymbol | null = useMemo(() => {
    if (focusedSymbolId) {
      const explicit = symbols.find((s) => s.id === focusedSymbolId);
      if (explicit) return explicit;
    }
    if (props.selectedTableId) {
      return (
        symbols.find(
          (s) => s.kind === "table" && s.tableId === props.selectedTableId,
        ) ?? null
      );
    }
    return null;
  }, [focusedSymbolId, props.selectedTableId, symbols]);

  const matchingLines = useMemo(
    () => findMatchingLines(canonicalCode, findQuery),
    [canonicalCode, findQuery],
  );

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [findQuery, format, effectiveScope, activeDiagramId]);

  const safeMatchIdx =
    matchingLines.length > 0 ? activeMatchIdx % matchingLines.length : 0;
  const activeMatchLine =
    matchingLines.length > 0 ? matchingLines[safeMatchIdx]! : null;

  const highlightLines = useMemo(() => {
    if (matchingLines.length > 0) return matchingLines;
    if (activeSymbol) {
      return expandLineRange(activeSymbol.startLine, activeSymbol.endLine);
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
    if (mode === "view" && activeMatchLine !== null) {
      scrollToLine(activeMatchLine);
    }
  }, [activeMatchLine, mode]);

  useEffect(() => {
    if (mode === "view" && !findQuery.trim() && activeSymbol) {
      scrollToLine(activeSymbol.startLine);
    }
  }, [activeSymbol?.id, mode, format]);

  const handleSelectSymbol = (sym: SchemaCodeSymbol) => {
    setFocusedSymbolId(sym.id);
    if (sym.tableId) {
      props.onSelectTable(sym.tableId);
    }
    if (mode === "view") {
      scrollToLine(sym.startLine);
    } else if (editorTextareaRef.current) {
      const lines = draft.split("\n");
      let offset = 0;
      for (let i = 0; i < Math.min(sym.startLine - 1, lines.length); i++) {
        offset += lines[i]!.length + 1;
      }
      editorTextareaRef.current.focus();
      editorTextareaRef.current.setSelectionRange(offset, offset);
    }
  };

  const handleJumpToDiagnostic = (diag: ErdDiagnostic) => {
    if (diag.tableId) {
      const matched = symbols.find(
        (s) => s.kind === "table" && s.tableId === diag.tableId,
      );
      if (matched) {
        handleSelectSymbol(matched);
        return;
      }
      props.onSelectTable(diag.tableId);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      appendLog(`Copied ${filename} to clipboard`, "success");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleDownload = () => {
    const blob = new Blob([displayedCode], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    appendLog(`Downloaded ${filename}`, "success");
  };

  const handlePreviewChanges = async () => {
    if (!activeFile.isEditable || !draft.trim()) return;
    setIsApplying(true);
    setEditError(null);
    try {
      const res = await props.client.previewErdImport(props.project.id, {
        format: format as ErdImportFormat,
        mode: effectiveApplyMode,
        content: draft,
      });
      setPreview(res.preview);
      setBottomTab("preview");
      if (bottomResize.isCollapsed) bottomResize.expand();
      appendLog(
        `Parsed ${res.preview.summary.tables} tables, ${res.preview.summary.columns} columns (${effectiveApplyMode})`,
        res.preview.warnings.length > 0 ? "warning" : "success",
      );
    } catch (e) {
      const msg = formatError(e);
      setEditError(msg);
      setPreview(null);
      appendLog(`Parse error: ${msg}`, "error");
    } finally {
      setIsApplying(false);
    }
  };

  const handleApplyChanges = async () => {
    if (!activeFile.isEditable || props.isReadonly || !draft.trim()) return;
    setIsApplying(true);
    setEditError(null);
    try {
      await props.client.applyErdImport(props.project.id, {
        format: format as ErdImportFormat,
        mode: effectiveApplyMode,
        content: draft,
        expectedRevision: props.schema.revision,
        confirm: effectiveApplyMode === "replace",
      });
      setPreview(null);
      setMode("view");
      appendLog(
        effectiveApplyMode === "replace"
          ? `Replaced schema from ${filename}`
          : `Merged schema changes from ${filename}`,
        "success",
      );
      await props.onSchemaApplied();
    } catch (e) {
      const msg = formatError(e);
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
      const next = `${draft.slice(0, start)}  ${draft.slice(end)}`;
      setDraft(next);
      setPreview(null);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (preview) {
        void handleApplyChanges();
      } else {
        void handlePreviewChanges();
      }
    }
  };

  const lineCount = displayedCode ? displayedCode.split("\n").length : 0;
  const byteSize = formatByteSize(displayedCode);
  const totalColumns = useMemo(
    () => scopedSchema.tables.reduce((acc, t) => acc + t.columns.length, 0),
    [scopedSchema.tables],
  );
  const errorCount = props.diagnostics.filter(
    (d) => d.severity === "error",
  ).length;
  const warningCount = props.diagnostics.filter(
    (d) => d.severity === "warning",
  ).length;
  const showPropertiesSlot = isWideContainer;

  return (
    <Layout
      ref={rootRef}
      height="fill"
      header={
        <LayoutHeader padding={0} hasDivider label="ERD Code IDE header">
          <VStack gap={0} width="100%">
            {/* Row 1: IDE File Tabs + Toolbar */}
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
                    setFormat(v as ErdExportFormat);
                    setFocusedSymbolId(null);
                  }}
                  size="sm"
                >
                  {ERD_CODE_FILES.map((file) => (
                    <Tab
                      key={file.format}
                      value={file.format}
                      label={file.filename}
                      icon={<Icon icon={FILE_ICON[file.format]} size="xsm" />}
                    />
                  ))}
                </TabList>

                <HStack gap={1.5} align="center" wrap="wrap">
                  {!props.isReadonly && activeFile.isEditable && (
                    <SegmentedControl
                      label="Code editor mode"
                      size="sm"
                      value={mode}
                      onChange={(v) => {
                        const next = v as "view" | "edit";
                        if (next === "edit") {
                          setDraft(canonicalCode);
                          setPreview(null);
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

                  {props.activeDiagram && isSubsetDiagram && mode === "view" && (
                    <Selector
                      label="Export scope"
                      isLabelHidden
                      size="sm"
                      variant="ghost"
                      value={effectiveScope}
                      onChange={(v) =>
                        setScope((v as "project" | "diagram") ?? "diagram")
                      }
                      options={[
                        {
                          value: "diagram",
                          label: `${props.activeDiagram.name} (${scopedSchema.tables.length})`,
                        },
                        {
                          value: "project",
                          label: `Full Project (${props.schema.tables.length})`,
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
                      isOutlineVisible
                        ? "Hide symbol outline"
                        : "Show symbol outline"
                    }
                    tooltip={
                      isOutlineVisible ? "Hide outline" : "Show symbol outline"
                    }
                    size="sm"
                    variant={isOutlineVisible ? "secondary" : "ghost"}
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
                    label={copied ? "Copied to clipboard" : "Copy full code"}
                    tooltip={copied ? "Copied!" : "Copy full code"}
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

            {/* Row 2: IDE Breadcrumb & Find / Edit Actions Bar */}
            <Section variant="transparent" paddingInline={3} paddingBlock={1.5}>
              <HStack justify="between" align="center" gap={2} wrap="wrap">
                <HStack gap={1} align="center" wrap="wrap">
                  <Icon icon={Code2} size="xsm" color="secondary" />
                  <Text type="supporting" size="xsm" color="secondary">
                    {props.project.id}
                  </Text>
                  <Icon icon={ChevronRight} size="xsm" color="secondary" />
                  <Text type="supporting" size="xsm" weight="medium">
                    {filename}
                  </Text>
                  <Badge
                    label={`${scopeInfo.label} · ${scopeInfo.tableCount} ${scopeInfo.tableCount === 1 ? "table" : "tables"}`}
                    variant={scopeInfo.isSubset ? "info" : "neutral"}
                  />
                  {activeSymbol && (
                    <>
                      <Icon icon={ChevronRight} size="xsm" color="secondary" />
                      <Text type="supporting" size="xsm" color="secondary">
                        {`${activeSymbol.name} (L${activeSymbol.startLine}${activeSymbol.endLine > activeSymbol.startLine ? `–L${activeSymbol.endLine}` : ""})`}
                      </Text>
                    </>
                  )}
                  {isDirty && <Badge label="Modified" variant="warning" />}
                </HStack>

                {mode === "view" ? (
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
                    {isScopedToSubset ? (
                      <>
                        <Badge label="Merge Changes (Scoped)" variant="info" />
                        <Button
                          label="Switch to Full Project"
                          size="sm"
                          variant="ghost"
                          isDisabled={isApplying}
                          onClick={() => {
                            setScope("project");
                            setMode("view");
                            setPreview(null);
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
                          setApplyMode(
                            (v as "replace" | "merge") ?? "replace",
                          );
                          setPreview(null);
                        }}
                        options={[
                          { value: "replace", label: "Replace Schema" },
                          { value: "merge", label: "Merge Changes" },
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
                        setDraft(canonicalCode);
                        setPreview(null);
                        setEditError(null);
                      }}
                    />
                    <Button
                      label={isApplying ? "Checking…" : "Preview Diff"}
                      size="sm"
                      variant="secondary"
                      isDisabled={!isDirty || isApplying}
                      onClick={() => void handlePreviewChanges()}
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
                      isDisabled={!preview || isApplying}
                      onClick={() => void handleApplyChanges()}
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
            label="Code Symbol Outline"
            padding={0}
            resizable={outlineResize}
          >
            <ErdCodeOutlinePanel
              symbols={symbols}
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
            label="Resize code symbol outline"
          />
        </>
      }
      content={
        <LayoutContent
          padding={0}
          isScrollable={false}
          label="Schema source code"
        >
          <VStack gap={0} height="100%" width="100%">
            {loadError && (
              <Section variant="transparent" padding={3} dividers={["bottom"]}>
                <Banner
                  status="warning"
                  title="Showing local schema preview"
                  description={loadError}
                />
              </Section>
            )}
            {editError && (
              <Section variant="transparent" padding={3} dividers={["bottom"]}>
                <Banner
                  status="error"
                  title="Schema parse error"
                  description={editError}
                  isDismissable
                  onDismiss={() => setEditError(null)}
                />
              </Section>
            )}
            {preview && mode === "edit" && (
              <Section variant="transparent" padding={3} dividers={["bottom"]}>
                <Banner
                  status={preview.warnings.length > 0 ? "warning" : "success"}
                  title={`Parsed ${preview.summary.tables} tables, ${preview.summary.columns} columns, ${preview.summary.relationships} relationships, ${preview.summary.enums} enums (${effectiveApplyMode})`}
                  description={
                    preview.warnings.length > 0
                      ? preview.warnings.slice(0, 5).join(" · ")
                      : "Parse succeeded. Click Apply to update the canonical schema."
                  }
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
              {mode === "view" ? (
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
                  {isScopedToSubset && scopedSchema.tables.length === 0 ? (
                    <Section variant="transparent" padding={6}>
                      <EmptyState
                        isCompact
                        icon={
                          <Icon icon={FileCode2} size="lg" color="secondary" />
                        }
                        title={`No tables in "${props.activeDiagram!.name}"`}
                        description="This domain view currently has 0 tables. Add tables to it in Canvas or Catalog, or temporarily inspect the full project."
                        actions={
                          props.schema.tables.length > 0 ? (
                            <Button
                              label={`View Full Project (${props.schema.tables.length})`}
                              size="sm"
                              variant="secondary"
                              onClick={() => setScope("project")}
                            />
                          ) : undefined
                        }
                      />
                    </Section>
                  ) : isLoadingCode && !displayedCode ? (
                    <Section variant="transparent" padding={6}>
                      <HStack gap={2} align="center" justify="center">
                        <Spinner size="sm" label="Generating schema code…" />
                        <Text size="sm" color="secondary">
                          {`Generating ${filename}…`}
                        </Text>
                      </HStack>
                    </Section>
                  ) : !displayedCode.trim() ? (
                    <Section variant="transparent" padding={6}>
                      <EmptyState
                        isCompact
                        icon={
                          <Icon icon={FileCode2} size="lg" color="secondary" />
                        }
                        title="No schema code yet"
                        description="Create tables in Canvas or Catalog, or switch to Edit mode to write SQL DDL or DBML directly."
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
                    aria-label={`Edit ${filename}`}
                    spellCheck={false}
                    wrap={isWrapped ? "soft" : "off"}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setPreview(null);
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
              <ErdCodeBottomPanel
                height={bottomResize.size}
                activeTab={bottomTab}
                onChangeTab={setBottomTab}
                onCollapse={bottomResize.collapse}
                diagnostics={props.diagnostics}
                outputLog={outputLines.join("\n")}
                importPreview={preview}
                effectiveApplyMode={effectiveApplyMode}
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
              <ErdCodePropertiesPanel
                activeTab={propertiesTab}
                onChangeTab={setPropertiesTab}
                filename={filename}
                projectId={props.project.id}
                scopeLabel={scopeInfo.label}
                activeFile={activeFile}
                lineCount={lineCount}
                byteSize={byteSize}
                revision={props.schema.revision}
                scopedTableCount={scopedSchema.tables.length}
                totalTableCount={props.schema.tables.length}
                columnCount={totalColumns}
                enumCount={scopedSchema.enums.length}
                relationshipCount={scopedSchema.relationships.length}
                activeSymbol={activeSymbol}
                isReadonly={props.isReadonly}
                isEditing={mode === "edit"}
                activity={activity}
                onInspectSelectedTable={
                  activeSymbol?.tableId
                    ? () => props.onSelectTable(activeSymbol.tableId!)
                    : undefined
                }
                onToggleEdit={() => {
                  if (mode === "view") {
                    setDraft(canonicalCode);
                    setPreview(null);
                    setEditError(null);
                    setMode("edit");
                  } else {
                    setMode("view");
                  }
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
                        : props.isReadonly
                          ? "neutral"
                          : "success"
                    }
                    label={
                      isDirty
                        ? "Unsaved edits"
                        : props.isReadonly
                          ? "Read-only"
                          : "Synced"
                    }
                  />
                  <Text type="supporting" size="xsm" color="secondary">
                    {isDirty
                      ? "Modified"
                      : props.isReadonly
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
                  {`rev ${props.schema.revision}`}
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
                    } else {
                      props.onOpenDiagnostics();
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

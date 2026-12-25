import { computeUnifiedDiff, inferLanguageFromPath, parseUnifiedDiff } from "./tool-call-diff";
import type { SandboxMode, StopReason, ToolCallContentBlock, ToolCallDiffContent, ToolCallFields } from "./types";

export const MAX_DETAIL_CHARS = 24_000;
export const MAX_DETAIL_LINES = 400;
const MAX_ERROR_MESSAGE_CHARS = 140;
const MAX_TARGET_CHARS = 180;

export interface ToolExecutionContext {
  projectId?: string;
  cwd?: string;
  sandboxMode?: SandboxMode | null;
}

export interface ToolCallImageItem {
  id: string;
  /** Inline `data:<mime>;base64,...` URI when image bytes arrived directly from the harness. */
  dataUrl?: string;
  /** Workspace-relative path for authenticated lazy preview via `speckit-ide` when inline bytes are absent. */
  workspacePath?: string;
  /** Filename or short display label for alt text and captions. */
  name: string;
  /** Normalized image MIME type (e.g. `image/png`). */
  mimeType: string;
  /** Decoded byte size when known from inline base64 data. */
  byteSize?: number;
}

export interface ToolCallDetailPreview {
  code: string;
  language: string;
  isDiff: boolean;
  title?: string;
  isTruncated: boolean;
}

export type PresentedToolStatus = "pending" | "running" | "complete" | "error";

export type DelegatedToolName =
  | "delegate_task"
  | "task_status"
  | "task_cancel"
  | "orchestrator_capabilities";

export interface DelegatedToolCallPresentation {
  tool: DelegatedToolName;
  agentId?: string;
  agentLabel?: string;
  role?: string;
  title?: string;
  taskId?: string;
  childSessionId?: string;
  status?: string;
  workState?: string;
  summary?: string;
  error?: string;
  harnessCount?: number;
}

export interface PresentedToolCall {
  key: string;
  name: string;
  target?: string;
  status: PresentedToolStatus;
  duration?: string;
  node?: string;
  additions?: number;
  deletions?: number;
  errorMessage?: string;
  detail?: ToolCallDetailPreview;
  images?: ToolCallImageItem[];
  delegation?: DelegatedToolCallPresentation;
}

const CANONICAL_TOOL_NAMES: Record<string, string> = {
  edit: "edit",
  edit_file: "edit",
  editfile: "edit",
  str_replace: "edit",
  str_replace_editor: "edit",
  multiedit: "edit",
  multi_edit: "edit",
  replace_file_content: "edit",
  multi_replace_file_content: "edit",
  apply_patch: "edit",
  patch: "edit",
  write: "write",
  write_file: "write",
  writefile: "write",
  write_to_file: "write",
  create_file: "write",
  read: "read",
  read_file: "read",
  readfile: "read",
  view_file: "read",
  view_file_outline: "read",
  view_code_item: "read",
  delete: "delete",
  delete_file: "delete",
  remove_file: "delete",
  move: "move",
  move_file: "move",
  rename_file: "move",
  bash: "bash",
  shell: "bash",
  run_command: "bash",
  execute: "bash",
  exec: "bash",
  terminal: "bash",
  command_status: "bash",
  send_command_input: "bash",
  grep: "grep",
  grep_search: "grep",
  ripgrep: "grep",
  glob: "glob",
  find_by_name: "glob",
  list_dir: "ls",
  ls: "ls",
  search: "search",
  web_search: "web_search",
  websearch: "web_search",
  search_web: "web_search",
  web_fetch: "web_fetch",
  webfetch: "web_fetch",
  fetch: "web_fetch",
  read_url_content: "web_fetch",
  fetch_url: "web_fetch",
};

const KIND_TO_NAME: Record<string, string> = {
  read: "read",
  edit: "edit",
  delete: "delete",
  move: "move",
  search: "search",
  execute: "bash",
  fetch: "web_fetch",
  think: "think",
  switch_mode: "mode",
};

const TITLE_PREFIX_RULES: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /^(?:edit|edited|modify|modified|update|updated|patch|patched)\s+(.+)$/i, name: "edit" },
  { pattern: /^(?:write|wrote|create|created)\s+(.+)$/i, name: "write" },
  { pattern: /^(?:read|view|viewed|open|opened|file)\s+(.+)$/i, name: "read" },
  { pattern: /^(?:delete|deleted|remove|removed)\s+(.+)$/i, name: "delete" },
  { pattern: /^(?:move|moved|rename|renamed)\s+(.+)$/i, name: "move" },
  { pattern: /^(?:web[_\s-]?search)\s*[:\-]?\s*(.+)$/i, name: "web_search" },
  { pattern: /^(?:web[_\s-]?fetch|fetch)\s*[:\-]?\s*(.+)$/i, name: "web_fetch" },
  { pattern: /^(?:grep|ripgrep)\s+(.+)$/i, name: "grep" },
  { pattern: /^(?:glob)\s+(.+)$/i, name: "glob" },
  { pattern: /^(?:search|find)\s+(.+)$/i, name: "search" },
  { pattern: /^(?:run|exec|execute|bash|shell)\s*[:\-]?\s*(.+)$/i, name: "bash" },
];

/** Formats elapsed tool execution duration concisely (`85ms`, `1.8s`, `14s`, `1m 12s`). */
export function formatToolDuration(durationMs: number | undefined): string | undefined {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs <= 0) return undefined;
  if (durationMs < 1_000) return `${Math.max(1, Math.round(durationMs))}ms`;
  if (durationMs < 9_950) {
    return `${(durationMs / 1_000).toFixed(1).replace(/\.0$/, "")}s`;
  }
  const totalSeconds = Math.round(durationMs / 1_000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function stripWorkspacePrefix(rawPath: string, cwd: string | undefined): string {
  const trimmed = rawPath.trim();
  if (!cwd) return trimmed;
  const normPath = trimmed.replace(/\\/g, "/");
  const normCwd = cwd.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normCwd) return trimmed;
  if (normPath === normCwd) return ".";
  if (normPath.startsWith(`${normCwd}/`)) {
    return normPath.slice(normCwd.length + 1);
  }
  return trimmed;
}

function truncateLine(text: string, maxChars: number): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxChars) return singleLine;
  return `${singleLine.slice(0, maxChars - 1).trimEnd()}…`;
}

function normalizeIdentity(call: ToolCallFields): { name: string; mcpServer?: string; titleRemainder?: string } {
  const rawName = call.name?.trim();
  if (rawName) {
    const mcpMatch = /^mcp__([^_]+)__(.+)$/i.exec(rawName);
    if (mcpMatch) {
      return { name: mcpMatch[2]!.toLowerCase(), mcpServer: mcpMatch[1]!.toLowerCase() };
    }
    const colonMatch = /^([a-z0-9_-]+):([a-z0-9_.-]+)$/i.exec(rawName);
    if (colonMatch) {
      return { name: colonMatch[2]!.toLowerCase(), mcpServer: colonMatch[1]!.toLowerCase() };
    }
    const lower = rawName.toLowerCase().replace(/[\s-]+/g, "_");
    const mapped = CANONICAL_TOOL_NAMES[lower];
    if (mapped) return { name: mapped };
    return { name: lower.slice(0, 32) };
  }

  const title = call.title?.trim() ?? "";
  if (title) {
    const mcpTitle = /^mcp__([^_]+)__(.+)$/i.exec(title);
    if (mcpTitle) {
      return { name: mcpTitle[2]!.toLowerCase(), mcpServer: mcpTitle[1]!.toLowerCase() };
    }
    for (const rule of TITLE_PREFIX_RULES) {
      const match = rule.pattern.exec(title);
      if (match) {
        const kindOverride = call.kind ? KIND_TO_NAME[call.kind.toLowerCase()] : undefined;
        const name = rule.name === "read" && kindOverride === "edit" ? "edit" : rule.name;
        return { name, titleRemainder: match[1]!.trim() };
      }
    }
  }

  const kindKey = call.kind?.trim().toLowerCase();
  if (kindKey && KIND_TO_NAME[kindKey]) {
    return { name: KIND_TO_NAME[kindKey]! };
  }

  if (title) {
    const lowerTitle = title.toLowerCase().replace(/[\s-]+/g, "_");
    if (CANONICAL_TOOL_NAMES[lowerTitle]) {
      return { name: CANONICAL_TOOL_NAMES[lowerTitle]! };
    }
    const firstWord = title.split(/\s+/)[0]!.toLowerCase().replace(/[^a-z0-9_.-]/g, "");
    if (firstWord && CANONICAL_TOOL_NAMES[firstWord]) {
      const rest = title.slice(title.indexOf(" ") + 1).trim();
      return { name: CANONICAL_TOOL_NAMES[firstWord]!, ...(rest && rest !== title ? { titleRemainder: rest } : {}) };
    }
    if (firstWord && firstWord.length <= 24) {
      const rest = title.includes(" ") ? title.slice(title.indexOf(" ") + 1).trim() : undefined;
      return { name: firstWord, titleRemainder: rest };
    }
  }

  return { name: "tool" };
}

function readStringInput(input: Record<string, unknown> | null | undefined, keys: readonly string[]): string | null {
  if (!input || typeof input !== "object") return null;
  for (const key of keys) {
    const value = input[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

function extractTarget(
  call: ToolCallFields,
  name: string,
  titleRemainder: string | undefined,
  cwd: string | undefined,
): string | undefined {
  const firstDiff = (call.content ?? []).find(
    (block): block is ToolCallDiffContent => block.type === "diff" && typeof block.path === "string",
  );
  if (firstDiff?.path) {
    const rel = stripWorkspacePrefix(firstDiff.path, cwd);
    if (rel && rel.toLowerCase() !== name) return truncateLine(rel, MAX_TARGET_CHARS);
  }

  const locationPath = call.locations?.[0]?.path?.trim();
  if (locationPath) {
    const rel = stripWorkspacePrefix(locationPath, cwd);
    if (rel && rel.toLowerCase() !== name) return truncateLine(rel, MAX_TARGET_CHARS);
  }

  const commandInput = readStringInput(call.rawInput, ["command", "CommandLine", "cmd"]);
  if (commandInput) return truncateLine(commandInput, MAX_TARGET_CHARS);

  const pathInput = readStringInput(call.rawInput, ["file_path", "path", "TargetFile", "AbsolutePath", "filename", "uri"]);
  if (pathInput) {
    const rel = stripWorkspacePrefix(pathInput, cwd);
    if (rel && rel.toLowerCase() !== name) return truncateLine(rel, MAX_TARGET_CHARS);
  }

  const queryInput = readStringInput(call.rawInput, ["query", "Query", "pattern", "Pattern", "url", "Url"]);
  if (queryInput && queryInput.toLowerCase() !== name) return truncateLine(queryInput, MAX_TARGET_CHARS);

  if (titleRemainder && titleRemainder.toLowerCase() !== name) {
    return truncateLine(stripWorkspacePrefix(titleRemainder, cwd), MAX_TARGET_CHARS);
  }

  const title = call.title?.trim();
  if (title && title.toLowerCase() !== name && title.toLowerCase().replace(/[\s-]+/g, "_") !== name) {
    return truncateLine(stripWorkspacePrefix(title, cwd), MAX_TARGET_CHARS);
  }

  return undefined;
}

function resolveStatus(call: ToolCallFields, isLive: boolean, stopReason: StopReason | undefined): PresentedToolStatus {
  if (call.status === "completed") return "complete";
  if (call.status === "failed") return "error";

  if (isLive) {
    if (call.status === "pending") return "pending";
    return "running";
  }

  // Non-live turn guard (FR-013): never emit a spinning status (`pending`/`running`) once a turn ends.
  if (stopReason === "cancelled" || stopReason === "error") return "error";
  return "complete";
}

function resolveNode(
  call: ToolCallFields,
  mcpServer: string | undefined,
  context: ToolExecutionContext | undefined,
): string | undefined {
  const meta = call._meta;
  if (meta && typeof meta === "object") {
    for (const key of ["node", "executionNode", "host", "environment"]) {
      const value = meta[key];
      if (typeof value === "string" && value.trim().length > 0) return value.trim();
    }
    const metaServer = meta.mcpServer ?? meta.serverName;
    if (typeof metaServer === "string" && metaServer.trim().length > 0) {
      return `mcp:${metaServer.trim()}`;
    }
  }
  if (mcpServer) return `mcp:${mcpServer}`;
  if (context?.sandboxMode) return `sandbox:${context.sandboxMode}`;
  return undefined;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
};

const ALLOWED_PREVIEW_IMAGE_MIMES = new Set<string>(Object.values(IMAGE_MIME_BY_EXT));
const BINARY_IMAGE_NOTICE_RE = /^showing binary file of type (image\/[a-z0-9.+-]+)$/i;
const DATA_IMAGE_URI_RE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

function normalizeImageMime(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().split(";")[0]!.trim();
  if (cleaned === "image/jpg") return "image/jpeg";
  return ALLOWED_PREVIEW_IMAGE_MIMES.has(cleaned) ? cleaned : null;
}

function inferImageMimeFromPath(filePath: string | null | undefined): string | null {
  if (!filePath) return null;
  const cleaned = filePath.trim().replace(/\\/g, "/");
  const base = cleaned.split("/").pop()?.toLowerCase() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return null;
  return IMAGE_MIME_BY_EXT[base.slice(dot + 1)] ?? null;
}

function estimateBase64Bytes(base64: string): number {
  const compact = base64.replace(/\s+/g, "");
  const padding = compact.endsWith("==") ? 2 : compact.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
}

function basenameOf(filePath: string | null | undefined, fallback: string): string {
  if (!filePath) return fallback;
  const cleaned = filePath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  const base = cleaned.split("/").pop();
  return base && base.length > 0 ? base : fallback;
}

function resolveWorkspaceRelativeImagePath(rawPath: string | null | undefined, cwd: string | undefined): string | undefined {
  if (!rawPath) return undefined;
  const trimmed = rawPath.trim().replace(/\\/g, "/");
  if (!trimmed) return undefined;
  if (cwd) {
    const normCwd = cwd.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    if (normCwd && trimmed.startsWith(`${normCwd}/`)) {
      const rel = trimmed.slice(normCwd.length + 1);
      if (rel && !rel.startsWith("/") && !rel.split("/").includes("..")) return rel;
    }
  }
  if (!trimmed.startsWith("/") && !/^[a-zA-Z]:\//.test(trimmed) && !trimmed.split("/").includes("..")) {
    return trimmed.replace(/^\.\//, "");
  }
  return undefined;
}

function extractInlineImagesFromValue(
  value: unknown,
  fallbackName: string,
  out: ToolCallImageItem[],
  seen: Set<string>,
  depth = 0,
): void {
  if (value === null || value === undefined || depth > 4) return;

  if (typeof value === "string") {
    const match = DATA_IMAGE_URI_RE.exec(value.trim());
    if (match) {
      const mimeType = normalizeImageMime(match[1]);
      const data = match[2]!.replace(/\s+/g, "");
      if (mimeType && data.length > 0) {
        const sig = `${mimeType}:${data.length}:${data.slice(0, 48)}`;
        if (!seen.has(sig)) {
          seen.add(sig);
          out.push({
            id: `img-${out.length + 1}`,
            dataUrl: `data:${mimeType};base64,${data}`,
            name: fallbackName,
            mimeType,
            byteSize: estimateBase64Bytes(data),
          });
        }
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      extractInlineImagesFromValue(item, fallbackName, out, seen, depth + 1);
    }
    return;
  }

  if (typeof value !== "object") return;
  const obj = value as Record<string, unknown>;

  const pushBase64 = (rawMime: unknown, rawData: unknown, uriOrName?: unknown) => {
    const mimeType = normalizeImageMime(rawMime);
    if (!mimeType || typeof rawData !== "string") return false;
    const trimmed = rawData.trim();
    if (!trimmed) return false;
    const dataMatch = DATA_IMAGE_URI_RE.exec(trimmed);
    const data = dataMatch ? dataMatch[2]!.replace(/\s+/g, "") : trimmed.replace(/\s+/g, "");
    if (!data) return false;
    const sig = `${mimeType}:${data.length}:${data.slice(0, 48)}`;
    if (seen.has(sig)) return true;
    seen.add(sig);
    const name = typeof uriOrName === "string" && uriOrName.trim().length > 0 ? basenameOf(uriOrName, fallbackName) : fallbackName;
    out.push({
      id: `img-${out.length + 1}`,
      dataUrl: `data:${mimeType};base64,${data}`,
      name,
      mimeType,
      byteSize: estimateBase64Bytes(data),
    });
    return true;
  };

  // Standard ACP image block `{ type: "image", mimeType, data, uri? }` or `{ mime_type, data }`
  if (pushBase64(obj.mimeType ?? obj.mime_type, obj.data ?? obj.blob, obj.uri ?? obj.path ?? obj.name)) {
    return;
  }

  // Gemini / AGY inlineData `{ inlineData: { mimeType, data } }`
  if (obj.inlineData && typeof obj.inlineData === "object") {
    const inline = obj.inlineData as Record<string, unknown>;
    if (pushBase64(inline.mimeType ?? inline.mime_type, inline.data, obj.uri ?? obj.path ?? obj.name)) {
      return;
    }
  }

  // ACP embedded resource `{ type: "resource", resource: { mimeType, blob, uri } }`
  if (obj.resource && typeof obj.resource === "object") {
    const resource = obj.resource as Record<string, unknown>;
    if (pushBase64(resource.mimeType ?? resource.mime_type, resource.blob ?? resource.data, resource.uri)) {
      return;
    }
  }

  // Wrapper `{ type: "content", content: ... }` or `{ parts: [...] }` / `{ images: [...] }`
  for (const nestedKey of ["content", "parts", "images", "result"]) {
    if (nestedKey in obj) {
      extractInlineImagesFromValue(obj[nestedKey], fallbackName, out, seen, depth + 1);
    }
  }
}

function extractToolImages(
  call: ToolCallFields,
  name: string,
  target: string | undefined,
  textBlocks: readonly string[],
  cwd: string | undefined,
): { images: ToolCallImageItem[]; filteredTextBlocks: string[] } {
  const rawPath =
    call.locations?.[0]?.path?.trim() ??
    readStringInput(call.rawInput, ["Path", "file_path", "path", "TargetFile", "AbsolutePath", "filename"]) ??
    target;
  const fallbackName = basenameOf(rawPath, "image");
  const images: ToolCallImageItem[] = [];
  const seen = new Set<string>();

  extractInlineImagesFromValue(call.content, fallbackName, images, seen);
  extractInlineImagesFromValue(call.rawOutput, fallbackName, images, seen);

  let binaryNoticeMime: string | null = null;
  const nonBoilerplateTexts: string[] = [];
  for (const block of textBlocks) {
    const trimmed = block.trim();
    const binaryMatch = BINARY_IMAGE_NOTICE_RE.exec(trimmed);
    if (binaryMatch) {
      binaryNoticeMime = normalizeImageMime(binaryMatch[1]) ?? binaryNoticeMime;
      continue;
    }
    if (DATA_IMAGE_URI_RE.test(trimmed)) {
      extractInlineImagesFromValue(trimmed, fallbackName, images, seen);
      continue;
    }
    nonBoilerplateTexts.push(block);
  }

  // Fallback when a read tool inspected an image file without inlining base64 bytes.
  if (images.length === 0) {
    const pathMime = inferImageMimeFromPath(rawPath);
    const isReadLike = name === "read" || call.kind === "read";
    const resolvedMime = binaryNoticeMime ?? (isReadLike ? pathMime : null);
    if (resolvedMime) {
      const workspacePath = resolveWorkspaceRelativeImagePath(rawPath, cwd);
      images.push({
        id: "img-1",
        ...(workspacePath ? { workspacePath } : {}),
        name: fallbackName,
        mimeType: resolvedMime,
      });
    }
  }

  return {
    images,
    filteredTextBlocks: images.length > 0 ? nonBoilerplateTexts : [...textBlocks],
  };
}

function extractTextBlocks(content: readonly ToolCallContentBlock[] | null | undefined): string[] {
  if (!content) return [];
  const texts: string[] = [];
  for (const block of content) {
    if (block.type === "content" && block.content && typeof block.content === "object") {
      const inner = block.content as { type?: unknown; text?: unknown };
      if (inner.type === "text" && typeof inner.text === "string" && inner.text.trim().length > 0) {
        texts.push(inner.text);
      }
    } else if (block.type === "text" && typeof block.text === "string" && block.text.trim().length > 0) {
      texts.push(block.text);
    }
  }
  return texts;
}

function formatRawPayload(value: unknown): { text: string; language: string } | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        return { text: JSON.stringify(JSON.parse(trimmed), null, 2), language: "json" };
      } catch {
        return { text: trimmed, language: "plaintext" };
      }
    }
    return { text: trimmed, language: "plaintext" };
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.stderr === "string" || typeof obj.stdout === "string") {
      const parts = [
        typeof obj.stdout === "string" ? obj.stdout.trimEnd() : "",
        typeof obj.stderr === "string" ? obj.stderr.trimEnd() : "",
      ].filter(Boolean);
      if (parts.length > 0) return { text: parts.join("\n"), language: "bash" };
    }
    if (typeof obj.output === "string" && obj.output.trim().length > 0) {
      return { text: obj.output.trimEnd(), language: "plaintext" };
    }
    if (typeof obj.text === "string" && obj.text.trim().length > 0) {
      return { text: obj.text.trimEnd(), language: "plaintext" };
    }
    const keys = Object.keys(obj);
    if (keys.length === 0) return null;
    try {
      return { text: JSON.stringify(obj, null, 2), language: "json" };
    } catch {
      return null;
    }
  }
  return { text: String(value), language: "plaintext" };
}

function extractErrorMessage(
  call: ToolCallFields,
  status: PresentedToolStatus,
  isLive: boolean,
  stopReason: StopReason | undefined,
  textBlocks: readonly string[],
): string | undefined {
  if (status !== "error") return undefined;

  const metaErr = call._meta?.error ?? call._meta?.errorMessage;
  if (typeof metaErr === "string" && metaErr.trim().length > 0) {
    return truncateLine(metaErr, MAX_ERROR_MESSAGE_CHARS);
  }

  if (call.rawOutput && typeof call.rawOutput === "object") {
    const out = call.rawOutput as Record<string, unknown>;
    for (const key of ["error", "errorMessage", "message", "stderr"]) {
      if (typeof out[key] === "string" && out[key].trim().length > 0) {
        const firstLine = out[key].trim().split(/\r?\n/)[0]!;
        return truncateLine(firstLine, MAX_ERROR_MESSAGE_CHARS);
      }
    }
  } else if (typeof call.rawOutput === "string" && call.rawOutput.trim().length > 0) {
    const firstLine = call.rawOutput.trim().split(/\r?\n/)[0]!;
    return truncateLine(firstLine, MAX_ERROR_MESSAGE_CHARS);
  }

  for (const text of textBlocks) {
    const firstLine = text.trim().split(/\r?\n/).find((line) => line.trim().length > 0);
    if (firstLine) return truncateLine(firstLine, MAX_ERROR_MESSAGE_CHARS);
  }

  if (!isLive && call.status !== "failed" && (stopReason === "cancelled" || stopReason === "error")) {
    return "Interrupted before completion";
  }

  return undefined;
}

/** Caps output previews at safe character and line limits so transcript scrolling stays responsive. */
export function truncateDetailOutput(raw: string): { code: string; isTruncated: boolean } {
  const normalized = raw.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  let working = normalized;
  let isTruncated = false;

  if (lines.length > MAX_DETAIL_LINES) {
    working = `${lines.slice(0, MAX_DETAIL_LINES).join("\n")}\n… (truncated: showing first ${MAX_DETAIL_LINES} of ${lines.length} lines)`;
    isTruncated = true;
  }

  if (working.length > MAX_DETAIL_CHARS) {
    working = `${working.slice(0, MAX_DETAIL_CHARS).trimEnd()}\n… (output truncated)`;
    isTruncated = true;
  }

  return { code: working, isTruncated };
}

function buildDetailAndDiffStats(
  call: ToolCallFields,
  name: string,
  target: string | undefined,
  status: PresentedToolStatus,
  cwd: string | undefined,
  textBlocks: readonly string[],
  hasImages: boolean,
): { additions?: number; deletions?: number; detail?: ToolCallDetailPreview } {
  const diffBlocks = (call.content ?? []).filter(
    (block): block is ToolCallDiffContent => block.type === "diff" && typeof block.path === "string" && typeof block.newText === "string",
  );

  if (diffBlocks.length > 0) {
    let totalAdditions = 0;
    let totalDeletions = 0;
    const chunks: string[] = [];
    let primaryLanguage = "plaintext";
    let hasBinary = false;

    for (const block of diffBlocks) {
      const displayPath = stripWorkspacePrefix(block.path, cwd);
      const computed = computeUnifiedDiff({
        path: block.path,
        displayPath,
        oldText: block.oldText,
        newText: block.newText,
      });
      if (computed.isBinary) {
        hasBinary = true;
        chunks.push(`Binary file modified: ${displayPath}`);
        continue;
      }
      totalAdditions += computed.additions;
      totalDeletions += computed.deletions;
      if (primaryLanguage === "plaintext" && computed.language !== "plaintext") {
        primaryLanguage = computed.language;
      }
      if (computed.unifiedDiff) chunks.push(computed.unifiedDiff);
    }

    const joined = chunks.join("\n\n").trim();
    const detail = joined
      ? (() => {
          const { code, isTruncated } = truncateDetailOutput(joined);
          return {
            code,
            language: hasBinary && totalAdditions === 0 && totalDeletions === 0 ? "plaintext" : primaryLanguage,
            isDiff: !(hasBinary && totalAdditions === 0 && totalDeletions === 0),
            isTruncated,
          };
        })()
      : undefined;

    return {
      ...(totalAdditions > 0 ? { additions: totalAdditions } : {}),
      ...(totalDeletions > 0 ? { deletions: totalDeletions } : {}),
      ...(detail ? { detail } : {}),
    };
  }

  if (textBlocks.length > 0) {
    const combined = textBlocks.join("\n").trim();
    const parsedDiff = parseUnifiedDiff(combined, target);
    if (parsedDiff) {
      const { code, isTruncated } = truncateDetailOutput(parsedDiff.unifiedDiff);
      return {
        ...(parsedDiff.additions > 0 ? { additions: parsedDiff.additions } : {}),
        ...(parsedDiff.deletions > 0 ? { deletions: parsedDiff.deletions } : {}),
        detail: { code, language: parsedDiff.language, isDiff: true, isTruncated },
      };
    }

    const isShell = name === "bash" || call.kind === "execute";
    const body =
      isShell && target && !combined.startsWith("$ ") && !combined.startsWith(target)
        ? `$ ${target}\n${combined}`
        : combined;
    const rawFormatted = isShell ? { text: body, language: "bash" } : formatRawPayload(body);
    if (rawFormatted) {
      const language =
        rawFormatted.language !== "plaintext"
          ? rawFormatted.language
          : isShell
            ? "bash"
            : inferLanguageFromPath(target);
      const { code, isTruncated } = truncateDetailOutput(rawFormatted.text);
      return { detail: { code, language, isDiff: false, isTruncated } };
    }
  }

  const rawOutputFormatted = hasImages ? null : formatRawPayload(call.rawOutput);
  if (rawOutputFormatted) {
    const parsedDiff = parseUnifiedDiff(rawOutputFormatted.text, target);
    if (parsedDiff) {
      const { code, isTruncated } = truncateDetailOutput(parsedDiff.unifiedDiff);
      return {
        ...(parsedDiff.additions > 0 ? { additions: parsedDiff.additions } : {}),
        ...(parsedDiff.deletions > 0 ? { deletions: parsedDiff.deletions } : {}),
        detail: { code, language: parsedDiff.language, isDiff: true, isTruncated },
      };
    }
    const isShell = name === "bash" || call.kind === "execute";
    const language =
      rawOutputFormatted.language !== "plaintext"
        ? rawOutputFormatted.language
        : isShell
          ? "bash"
          : inferLanguageFromPath(target);
    const { code, isTruncated } = truncateDetailOutput(rawOutputFormatted.text);
    return { detail: { code, language, isDiff: false, isTruncated } };
  }

  if (status === "error" && call.rawInput && Object.keys(call.rawInput).length > 0) {
    const inputFormatted = formatRawPayload(call.rawInput);
    if (inputFormatted) {
      const { code, isTruncated } = truncateDetailOutput(inputFormatted.text);
      return { detail: { code, language: inputFormatted.language, isDiff: false, title: "Input", isTruncated } };
    }
  }

  return {};
}

const DELEGATION_TOOL_SET = new Set<DelegatedToolName>([
  "delegate_task",
  "task_status",
  "task_cancel",
  "orchestrator_capabilities",
]);

const DELEGATION_TOOL_PATTERN =
  /(?:^|[^a-z0-9_])(delegate_task|task_status|task_cancel|orchestrator_capabilities)(?:$|[^a-z0-9_])/i;

function resolveDelegationToolName(name: string, rawTitle?: string): DelegatedToolName | null {
  for (const candidate of [name, rawTitle ?? ""]) {
    const lower = candidate.trim().toLowerCase();
    if (!lower) continue;
    if (DELEGATION_TOOL_SET.has(lower as DelegatedToolName)) return lower as DelegatedToolName;
    const segments = lower.split(/(?:__|\/|:|\.)/);
    const tail = segments[segments.length - 1] ?? "";
    if (DELEGATION_TOOL_SET.has(tail as DelegatedToolName)) return tail as DelegatedToolName;
    const match = DELEGATION_TOOL_PATTERN.exec(lower);
    if (match?.[1]) return match[1].toLowerCase() as DelegatedToolName;
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function nonEmptyStr(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function tryParseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    return asRecord(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

const HARNESS_DISPLAY_NAMES: Record<string, string> = {
  claude: "Claude Code",
  "claude-code": "Claude Code",
  opencode: "OpenCode",
  "open-code": "OpenCode",
  agy: "Google Antigravity",
  antigravity: "Google Antigravity",
  codex: "Codex",
  cursor: "Cursor",
  gemini: "Gemini CLI",
  kiro: "Kiro",
};

/** Maps raw harness IDs (e.g. `opencode`, `claude`, `agy`) to clean human-readable labels. */
export function formatHarnessDisplayName(identifier: string): string {
  const trimmed = identifier.trim();
  if (!trimmed) return "";
  return HARNESS_DISPLAY_NAMES[trimmed.toLowerCase()] ?? trimmed;
}

function extractDelegationPresentation(
  call: ToolCallFields,
  name: string,
  textBlocks: readonly string[],
): { delegation: DelegatedToolCallPresentation; target?: string } | null {
  const tool = resolveDelegationToolName(name, call.title ?? undefined);
  if (!tool) return null;

  const input = asRecord(call.rawInput);
  const inputTarget =
    asRecord(input?.target) ??
    (typeof input?.target === "string" ? tryParseJsonObject(input.target) : null);
  const bareTargetAgentId =
    !inputTarget && typeof input?.target === "string" && !input.target.trim().startsWith("{")
      ? nonEmptyStr(input.target)
      : undefined;

  let outputObj = asRecord(call.rawOutput);
  if (!outputObj) {
    for (const block of textBlocks) {
      const parsed = tryParseJsonObject(block);
      if (parsed) {
        outputObj = parsed;
        break;
      }
    }
  }
  // Unwrap `{ task: ... }` or `{ result: ... }` envelopes if present.
  const payload = asRecord(outputObj?.task) ?? asRecord(outputObj?.result) ?? outputObj;

  const agentId = nonEmptyStr(payload?.agentId) ?? nonEmptyStr(inputTarget?.agentId) ?? bareTargetAgentId;
  const rawAgentLabel = nonEmptyStr(payload?.agentLabel);
  const agentLabel = rawAgentLabel
    ? formatHarnessDisplayName(rawAgentLabel)
    : agentId
      ? formatHarnessDisplayName(agentId)
      : undefined;
  const role = nonEmptyStr(payload?.role) ?? nonEmptyStr(input?.role);
  const title = nonEmptyStr(payload?.title) ?? nonEmptyStr(input?.title);
  const taskId = nonEmptyStr(payload?.taskId) ?? nonEmptyStr(input?.taskId);
  const childSessionId = nonEmptyStr(payload?.childSessionId);
  const status = nonEmptyStr(payload?.status);
  const workState = nonEmptyStr(payload?.workState);
  const summary = nonEmptyStr(payload?.summary);
  const error = nonEmptyStr(payload?.error);
  const harnesses = Array.isArray(payload?.harnesses) ? payload.harnesses : undefined;
  const harnessCount = harnesses ? harnesses.length : undefined;

  const delegation: DelegatedToolCallPresentation = {
    tool,
    ...(agentId ? { agentId } : {}),
    ...(agentLabel ? { agentLabel } : {}),
    ...(role ? { role } : {}),
    ...(title ? { title } : {}),
    ...(taskId ? { taskId } : {}),
    ...(childSessionId ? { childSessionId } : {}),
    ...(status ? { status } : {}),
    ...(workState ? { workState } : {}),
    ...(summary ? { summary } : {}),
    ...(error ? { error } : {}),
    ...(harnessCount !== undefined ? { harnessCount } : {}),
  };

  let target: string | undefined;
  if (tool === "delegate_task") {
    const harnessTag = agentLabel ?? (agentId ? formatHarnessDisplayName(agentId) : undefined);
    const roleTag = role && role !== "general" ? ` (${role})` : "";
    const prefix = harnessTag ? `${harnessTag}${roleTag}` : undefined;
    const rawTaskTitle = title ?? nonEmptyStr(input?.task)?.split(/\r?\n/, 1)[0]?.slice(0, 80);
    target = [prefix, rawTaskTitle].filter(Boolean).join(" · ") || undefined;
  } else if (tool === "task_status" || tool === "task_cancel") {
    target = [title ?? taskId, status].filter(Boolean).join(" · ") || undefined;
  } else if (tool === "orchestrator_capabilities" && harnessCount !== undefined) {
    target = `${harnessCount} ${harnessCount === 1 ? "harness" : "harnesses"}`;
  }

  return { delegation, target };
}

/** Transforms a raw ACP `ToolCallFields` record into a clean presentation model for `ChatToolCalls`. */
export function presentToolCall(
  call: ToolCallFields,
  options: {
    isLive: boolean;
    stopReason?: StopReason;
    context?: ToolExecutionContext;
  },
): PresentedToolCall {
  const { name, mcpServer, titleRemainder } = normalizeIdentity(call);
  const rawStatus = resolveStatus(call, options.isLive, options.stopReason);
  const textBlocks = extractTextBlocks(call.content);
  const delegationMatch = extractDelegationPresentation(call, name, textBlocks);
  const delegationFailed = delegationMatch?.delegation.status === "failed";
  const status: PresentedToolStatus = delegationFailed ? "error" : rawStatus;
  const isTerminal = status === "complete" || status === "error";
  const duration = isTerminal ? formatToolDuration(call.durationMs) : undefined;
  const node = resolveNode(call, mcpServer, options.context);
  const target = delegationMatch?.target ?? extractTarget(call, name, titleRemainder, options.context?.cwd);
  const { images, filteredTextBlocks } = extractToolImages(call, name, target, textBlocks, options.context?.cwd);
  const rawErrorMessage = extractErrorMessage(call, status, options.isLive, options.stopReason, filteredTextBlocks);
  const errorMessage =
    delegationFailed && delegationMatch?.delegation.error
      ? delegationMatch.delegation.error.slice(0, MAX_ERROR_MESSAGE_CHARS)
      : rawErrorMessage;
  const effectiveName = delegationMatch ? delegationMatch.delegation.tool : name;
  const { additions, deletions, detail } = buildDetailAndDiffStats(
    call,
    effectiveName,
    target,
    status,
    options.context?.cwd,
    filteredTextBlocks,
    images.length > 0,
  );

  return {
    key: call.toolCallId,
    name: effectiveName,
    ...(target ? { target } : {}),
    status,
    ...(duration ? { duration } : {}),
    ...(node ? { node } : {}),
    ...(additions !== undefined ? { additions } : {}),
    ...(deletions !== undefined ? { deletions } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    ...(detail ? { detail } : {}),
    ...(images.length > 0 ? { images } : {}),
    ...(delegationMatch ? { delegation: delegationMatch.delegation } : {}),
  };
}

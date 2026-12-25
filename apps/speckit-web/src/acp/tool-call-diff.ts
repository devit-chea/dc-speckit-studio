/**
 * Pure, zero-dependency unified diff computation and parsing for ACP tool call file edits.
 * Computes exact line addition/deletion counts, bounded Myers/LCS unified diffs with context,
 * binary/new/delete/no-op handling, and file-extension language inference.
 */

export interface ComputedDiff {
  unifiedDiff: string;
  additions: number;
  deletions: number;
  language: string;
  isBinary: boolean;
}

const CONTEXT_LINES = 3;
/** Max DP matrix cells (oldMid * newMid) before falling back to block replacement so diffs stay <5ms. */
const MAX_LCS_CELLS = 250_000;

const EXTENSION_LANGUAGES: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  md: "markdown",
  mdx: "markdown",
  css: "css",
  scss: "css",
  html: "html",
  htm: "html",
  xml: "html",
  svg: "html",
  py: "python",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  sql: "sql",
  dbml: "sql",
  yml: "yaml",
  yaml: "yaml",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  rb: "ruby",
  php: "php",
  toml: "toml",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  swift: "swift",
  dart: "dart",
};

/** Infers a CodeBlock syntax-highlighting language from a file path or filename. */
export function inferLanguageFromPath(filePath: string | null | undefined): string {
  if (!filePath) return "plaintext";
  const cleaned = filePath.trim().replace(/\\/g, "/");
  const base = cleaned.split("/").pop()?.toLowerCase() ?? "";
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return "dockerfile";
  if (base === "makefile") return "makefile";
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === base.length - 1) return "plaintext";
  const ext = base.slice(dotIdx + 1);
  return EXTENSION_LANGUAGES[ext] ?? "plaintext";
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = normalizeNewlines(text);
  const withoutTrailing = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  return withoutTrailing.split("\n");
}

function containsBinaryByte(text: string): boolean {
  return text.includes("\0");
}

type DiffOp =
  | { kind: "equal"; line: string; oldIdx: number; newIdx: number }
  | { kind: "delete"; line: string; oldIdx: number }
  | { kind: "insert"; line: string; newIdx: number };

function computeMiddleOps(
  midOld: readonly string[],
  midNew: readonly string[],
  oldOffset: number,
  newOffset: number,
): DiffOp[] {
  const m = midOld.length;
  const n = midNew.length;
  if (m === 0) {
    return midNew.map((line, j) => ({ kind: "insert", line, newIdx: newOffset + j }));
  }
  if (n === 0) {
    return midOld.map((line, i) => ({ kind: "delete", line, oldIdx: oldOffset + i }));
  }
  if (m * n > MAX_LCS_CELLS) {
    return [
      ...midOld.map((line, i): DiffOp => ({ kind: "delete", line, oldIdx: oldOffset + i })),
      ...midNew.map((line, j): DiffOp => ({ kind: "insert", line, newIdx: newOffset + j })),
    ];
  }

  const cols = n + 1;
  const dp = new Int32Array((m + 1) * cols);
  for (let i = m - 1; i >= 0; i -= 1) {
    const rowOffset = i * cols;
    const nextRowOffset = (i + 1) * cols;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (midOld[i] === midNew[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1]! + 1;
      } else {
        const down = dp[nextRowOffset + j]!;
        const right = dp[rowOffset + j + 1]!;
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (midOld[i] === midNew[j]) {
      ops.push({ kind: "equal", line: midOld[i]!, oldIdx: oldOffset + i, newIdx: newOffset + j });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
      ops.push({ kind: "delete", line: midOld[i]!, oldIdx: oldOffset + i });
      i += 1;
    } else {
      ops.push({ kind: "insert", line: midNew[j]!, newIdx: newOffset + j });
      j += 1;
    }
  }
  while (i < m) {
    ops.push({ kind: "delete", line: midOld[i]!, oldIdx: oldOffset + i });
    i += 1;
  }
  while (j < n) {
    ops.push({ kind: "insert", line: midNew[j]!, newIdx: newOffset + j });
    j += 1;
  }
  return ops;
}

function buildHunks(ops: readonly DiffOp[], headerPath: string): { unifiedDiff: string; additions: number; deletions: number } {
  const changeIndices: number[] = [];
  let additions = 0;
  let deletions = 0;
  for (let idx = 0; idx < ops.length; idx += 1) {
    const op = ops[idx]!;
    if (op.kind === "insert") {
      additions += 1;
      changeIndices.push(idx);
    } else if (op.kind === "delete") {
      deletions += 1;
      changeIndices.push(idx);
    }
  }
  if (changeIndices.length === 0) {
    return { unifiedDiff: "", additions: 0, deletions: 0 };
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - CONTEXT_LINES);
    const end = Math.min(ops.length - 1, idx + CONTEXT_LINES);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  const lines: string[] = [`--- a/${headerPath}`, `+++ b/${headerPath}`];
  for (const range of ranges) {
    const slice = ops.slice(range.start, range.end + 1);
    let oldCount = 0;
    let newCount = 0;
    let oldStart = 0;
    let newStart = 0;
    let hasOld = false;
    let hasNew = false;

    for (const op of slice) {
      if (op.kind === "equal") {
        if (!hasOld) {
          oldStart = op.oldIdx + 1;
          hasOld = true;
        }
        if (!hasNew) {
          newStart = op.newIdx + 1;
          hasNew = true;
        }
        oldCount += 1;
        newCount += 1;
      } else if (op.kind === "delete") {
        if (!hasOld) {
          oldStart = op.oldIdx + 1;
          hasOld = true;
        }
        oldCount += 1;
      } else {
        if (!hasNew) {
          newStart = op.newIdx + 1;
          hasNew = true;
        }
        newCount += 1;
      }
    }

    lines.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      if (op.kind === "equal") lines.push(` ${op.line}`);
      else if (op.kind === "delete") lines.push(`-${op.line}`);
      else lines.push(`+${op.line}`);
    }
  }

  return { unifiedDiff: lines.join("\n"), additions, deletions };
}

/**
 * Computes a unified diff and exact line addition/deletion counts from an ACP structured `diff` block.
 */
export function computeUnifiedDiff(input: {
  path: string;
  oldText?: string | null;
  newText: string;
  displayPath?: string;
}): ComputedDiff {
  const headerPath = (input.displayPath ?? input.path).replace(/^\/+/, "");
  const oldRaw = input.oldText ?? "";
  const newRaw = input.newText ?? "";

  if (containsBinaryByte(oldRaw) || containsBinaryByte(newRaw)) {
    return {
      unifiedDiff: "",
      additions: 0,
      deletions: 0,
      language: "plaintext",
      isBinary: true,
    };
  }

  const language = inferLanguageFromPath(headerPath);
  const oldLines = splitLines(oldRaw);
  const newLines = splitLines(newRaw);

  if (oldLines.length === 0 && newLines.length === 0) {
    return { unifiedDiff: "", additions: 0, deletions: 0, language, isBinary: false };
  }

  if (oldLines.length === 0) {
    const lines = [
      "--- /dev/null",
      `+++ b/${headerPath}`,
      `@@ -0,0 +1,${newLines.length} @@`,
      ...newLines.map((line) => `+${line}`),
    ];
    return {
      unifiedDiff: lines.join("\n"),
      additions: newLines.length,
      deletions: 0,
      language,
      isBinary: false,
    };
  }

  if (newLines.length === 0) {
    const lines = [
      `--- a/${headerPath}`,
      "+++ /dev/null",
      `@@ -1,${oldLines.length} +0,0 @@`,
      ...oldLines.map((line) => `-${line}`),
    ];
    return {
      unifiedDiff: lines.join("\n"),
      additions: 0,
      deletions: oldLines.length,
      language,
      isBinary: false,
    };
  }

  let prefixLen = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefixLen < minLen && oldLines[prefixLen] === newLines[prefixLen]) {
    prefixLen += 1;
  }

  if (prefixLen === oldLines.length && prefixLen === newLines.length) {
    return { unifiedDiff: "", additions: 0, deletions: 0, language, isBinary: false };
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    oldLines[oldLines.length - 1 - suffixLen] === newLines[newLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefixLen; i += 1) {
    ops.push({ kind: "equal", line: oldLines[i]!, oldIdx: i, newIdx: i });
  }
  const midOld = oldLines.slice(prefixLen, oldLines.length - suffixLen);
  const midNew = newLines.slice(prefixLen, newLines.length - suffixLen);
  ops.push(...computeMiddleOps(midOld, midNew, prefixLen, prefixLen));
  for (let s = 0; s < suffixLen; s += 1) {
    const oldIdx = oldLines.length - suffixLen + s;
    const newIdx = newLines.length - suffixLen + s;
    ops.push({ kind: "equal", line: oldLines[oldIdx]!, oldIdx, newIdx });
  }

  const { unifiedDiff, additions, deletions } = buildHunks(ops, headerPath);
  return { unifiedDiff, additions, deletions, language, isBinary: false };
}

/**
 * Parses a pre-formatted unified diff string emitted inside tool text output.
 * Returns null if the text does not look like a unified diff.
 */
export function parseUnifiedDiff(text: string, fallbackPath?: string | null): ComputedDiff | null {
  if (!text || containsBinaryByte(text)) return null;
  const normalized = normalizeNewlines(text).trim();
  if (!normalized) return null;

  const lines = normalized.split("\n");
  const hasHunkHeader = lines.some((line) => /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line));
  const hasFilePair =
    lines.some((line) => line.startsWith("--- ")) && lines.some((line) => line.startsWith("+++ "));
  if (!hasHunkHeader && !hasFilePair) return null;

  let detectedPath: string | null = null;
  let additions = 0;
  let deletions = 0;
  let inHunk = !hasHunkHeader;

  for (const line of lines) {
    if (line.startsWith("+++ ")) {
      const candidate = line.slice(4).trim().replace(/^b\//, "");
      if (candidate && candidate !== "/dev/null") detectedPath = candidate;
      continue;
    }
    if (line.startsWith("--- ")) continue;
    if (/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line)) {
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("+")) additions += 1;
    else if (line.startsWith("-")) deletions += 1;
  }

  if (additions === 0 && deletions === 0 && !hasHunkHeader) return null;
  return {
    unifiedDiff: normalized,
    additions,
    deletions,
    language: inferLanguageFromPath(detectedPath ?? fallbackPath),
    isBinary: false,
  };
}

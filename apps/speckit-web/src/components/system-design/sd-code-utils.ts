import type { CodeLanguage } from "@astryxdesign/core/CodeBlock";
import type {
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  SdExportFormat,
} from "@speckit-studio/client/browser";
import { sdslLanguage } from "./sdsl-language";

export interface SdCodeFileSpec {
  format: SdExportFormat;
  filename: string;
  label: string;
  languageLabel: string;
  language: string | CodeLanguage;
  isEditable: boolean;
}

export const SD_CODE_FILES: readonly SdCodeFileSpec[] = [
  {
    format: "sdsl",
    filename: "architecture.sdsl",
    label: "Architecture DSL",
    languageLabel: "SDSL",
    language: sdslLanguage,
    isEditable: true,
  },
  {
    format: "mermaid",
    filename: "architecture.mmd",
    label: "Mermaid C4",
    languageLabel: "Mermaid",
    language: "plaintext",
    isEditable: true,
  },
  {
    format: "markdown",
    filename: "architecture.md",
    label: "Markdown RFC",
    languageLabel: "Markdown",
    language: "markdown",
    isEditable: false,
  },
  {
    format: "json",
    filename: "architecture.json",
    label: "Canonical JSON",
    languageLabel: "JSON",
    language: "json",
    isEditable: true,
  },
  {
    format: "drawio",
    filename: "architecture.drawio",
    label: "Draw.io XML",
    languageLabel: "XML",
    language: "xml",
    isEditable: false,
  },
];

export type SdCodeSymbolKind =
  | "element"
  | "bounded_context"
  | "trust_boundary"
  | "flow"
  | "nfr"
  | "adr";

export interface SdCodeOutlineSymbol {
  id: string;
  key: string;
  label: string;
  kind: SdCodeSymbolKind;
  lineNumber: number;
  endLine: number;
}

/** Extracts clickable Symbol Outline entries pointing to exact lines inside rendered Code View text. */
export function buildCodeOutline(
  content: string,
  model: CanonicalSystemDesignDocument,
  scopedElementIds?: ReadonlySet<string>,
): SdCodeOutlineSymbol[] {
  const lines = content.split("\n");
  const findLine = (needles: string[]): number => {
    for (const needle of needles) {
      if (!needle) continue;
      const idx = lines.findIndex((l) => l.includes(needle));
      if (idx >= 0) return idx + 1;
    }
    return 1;
  };

  const findBlockEnd = (startLine: number): number => {
    const first = lines[startLine - 1] ?? "";
    if (!first.includes("{")) return startLine;
    let depth = 0;
    for (let i = startLine - 1; i < lines.length; i++) {
      for (const ch of lines[i]!) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
      }
      if (depth <= 0) return i + 1;
    }
    return startLine;
  };

  const symbols: SdCodeOutlineSymbol[] = [];

  for (const el of model.elements ?? []) {
    if (scopedElementIds && !scopedElementIds.has(el.id)) continue;
    const lineNumber = findLine([el.key, el.name]);
    symbols.push({
      id: el.id,
      key: el.key,
      label: el.name,
      kind: "element",
      lineNumber,
      endLine: lineNumber,
    });
  }

  for (const bc of model.boundedContexts ?? []) {
    if (content.includes(bc.key) || content.includes(bc.name)) {
      const lineNumber = findLine([bc.key, bc.name]);
      symbols.push({
        id: bc.id,
        key: bc.key,
        label: bc.name,
        kind: "bounded_context",
        lineNumber,
        endLine: lineNumber,
      });
    }
  }

  for (const tb of model.trustBoundaries ?? []) {
    if (content.includes(tb.key) || content.includes(tb.name)) {
      const lineNumber = findLine([tb.key, tb.name]);
      symbols.push({
        id: tb.id,
        key: tb.key,
        label: tb.name,
        kind: "trust_boundary",
        lineNumber,
        endLine: lineNumber,
      });
    }
  }

  for (const fl of model.runtimeFlows ?? []) {
    if (content.includes(fl.key) || content.includes(fl.name)) {
      const lineNumber = findLine([fl.key, fl.name]);
      symbols.push({
        id: fl.id,
        key: fl.key,
        label: fl.name,
        kind: "flow",
        lineNumber,
        endLine: findBlockEnd(lineNumber),
      });
    }
  }

  for (const adr of model.adrs ?? []) {
    const code = `ADR-${String(adr.adrNumber).padStart(3, "0")}`;
    if (content.includes(code) || content.includes(`adr ${adr.adrNumber}`) || content.includes(adr.title)) {
      const lineNumber = findLine([`adr ${adr.adrNumber}`, code, adr.title]);
      symbols.push({
        id: adr.id,
        key: code,
        label: `${code}: ${adr.title}`,
        kind: "adr",
        lineNumber,
        endLine: lineNumber,
      });
    }
  }

  return symbols;
}

/** Counts case-insensitive Find-in-file matches strictly within the currently rendered scoped code. */
export function countCodeMatches(content: string, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const hay = content.toLowerCase();
  let count = 0;
  let pos = 0;
  while ((pos = hay.indexOf(q, pos)) !== -1) {
    count++;
    pos += q.length;
  }
  return count;
}

/** Returns 1-indexed line numbers containing at least one case-insensitive match for `query`. */
export function findCodeMatchingLines(content: string, query: string): number[] {
  const q = query.trim().toLowerCase();
  if (!q || !content) return [];
  const lines = content.split("\n");
  const matches: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.toLowerCase().includes(q)) {
      matches.push(i + 1);
    }
  }
  return matches;
}

/** Expands an inclusive [startLine, endLine] range into an array of 1-indexed line numbers. */
export function expandCodeLineRange(startLine: number, endLine: number): number[] {
  const lo = Math.max(1, startLine);
  const hi = Math.max(lo, endLine);
  const out: number[] = [];
  for (let l = lo; l <= hi; l++) out.push(l);
  return out;
}

/** Formats UTF-8 byte length into a concise human-readable IDE status size. */
export function formatCodeByteSize(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildScopedDownloadFilename(
  projectId: string,
  format: SdExportFormat,
  scopeMode: "view" | "full",
  activeView: ArchitectureViewDocument | null,
): string {
  const ext =
    format === "sdsl"
      ? "sdsl"
      : format === "mermaid"
        ? "mmd"
        : format === "markdown"
          ? "md"
          : format === "drawio"
            ? "drawio"
            : "json";
  const viewSuffix = scopeMode === "view" && activeView ? `-${activeView.key}` : "";
  return `${projectId}${viewSuffix}.${ext}`;
}

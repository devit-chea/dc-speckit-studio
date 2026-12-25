import {
  Braces,
  Bug,
  FileCode2,
  FileText,
  Lightbulb,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { docShortTitle, type WorkspaceDoc } from "../../routes";

export interface WorkspaceEntry {
  slug: string;
  files: string[];
}

export interface TaskItem {
  line: number;
  done: boolean;
  id?: string;
  text: string;
}

export interface OpenDocument {
  key: string;
  doc: WorkspaceDoc;
  content: string;
  savedContent: string;
  isLoading: boolean;
  /** True when the file could not be read — it opens empty and saving creates it. */
  isMissing: boolean;
}

/** Shared header height across Explorer, Document Canvas tabs, and Assistant tabs so dividers align. */
export const SPACES_PANE_HEADER_HEIGHT = "var(--spacing-11)";

/** The SDD artifact chain shown as the primary switcher in the top bar. */
export const ARTIFACT_CHAIN = ["constitution", "spec.md", "plan.md", "tasks.md"] as const;
export type ArtifactSlot = (typeof ARTIFACT_CHAIN)[number];

export const ARTIFACT_LABELS: Record<ArtifactSlot, string> = {
  constitution: "Constitution",
  "spec.md": "Spec",
  "plan.md": "Plan",
  "tasks.md": "Tasks",
};

export interface DocLanguageInfo {
  codeLanguage: string;
  label: string;
}

/** Infers Astryx CodeBlock syntax language and human-readable label from a WorkspaceDoc path. */
export function inferDocLanguage(doc: WorkspaceDoc): DocLanguageInfo {
  if (doc.kind === "hooks") return { codeLanguage: "yaml", label: "YAML" };
  if (doc.kind === "constitution") return { codeLanguage: "markdown", label: "Markdown" };
  const name = docShortTitle(doc).toLowerCase();
  if (name.endsWith(".md") || name.endsWith(".mdx") || name.endsWith(".markdown")) {
    return { codeLanguage: "markdown", label: "Markdown" };
  }
  if (name.endsWith(".yaml") || name.endsWith(".yml")) {
    return { codeLanguage: "yaml", label: "YAML" };
  }
  if (name.endsWith(".json")) return { codeLanguage: "json", label: "JSON" };
  if (name.endsWith(".sql")) return { codeLanguage: "sql", label: "SQL" };
  if (name.endsWith(".ts") || name.endsWith(".tsx")) {
    return { codeLanguage: name.endsWith(".tsx") ? "tsx" : "ts", label: "TypeScript" };
  }
  if (name.endsWith(".js") || name.endsWith(".jsx") || name.endsWith(".mjs")) {
    return { codeLanguage: name.endsWith(".jsx") ? "jsx" : "js", label: "JavaScript" };
  }
  if (name.endsWith(".xml") || name.endsWith(".drawio") || name.endsWith(".svg")) {
    return { codeLanguage: "xml", label: "XML" };
  }
  if (name.endsWith(".sh") || name.endsWith(".bash") || name.endsWith(".zsh")) {
    return { codeLanguage: "bash", label: "Shell" };
  }
  if (name.endsWith(".py")) return { codeLanguage: "python", label: "Python" };
  if (name.endsWith(".css")) return { codeLanguage: "css", label: "CSS" };
  if (name.endsWith(".html")) return { codeLanguage: "html", label: "HTML" };
  return { codeLanguage: "plaintext", label: "Plain Text" };
}

export function docIcon(doc: WorkspaceDoc): LucideIcon {
  switch (doc.kind) {
    case "constitution":
      return FileText;
    case "hooks":
      return Settings;
    case "bug":
      return Bug;
    case "assessment":
      return Lightbulb;
    case "feature": {
      const lower = doc.file.toLowerCase();
      if (lower.endsWith(".json")) return Braces;
      if (lower.endsWith(".md") || lower.endsWith(".mdx") || lower.endsWith(".markdown")) {
        return FileText;
      }
      return FileCode2;
    }
  }
}

export function docKindLabel(doc: WorkspaceDoc): string {
  switch (doc.kind) {
    case "constitution":
      return "Project constitution";
    case "hooks":
      return "Extension hooks";
    case "feature":
      return `Feature ${doc.feature}`;
    case "bug":
      return `Bug ${doc.slug}`;
    case "assessment":
      return `Idea ${doc.slug}`;
  }
}

/** Returns hierarchical IDE breadcrumb segments for a document (excluding project name). */
export function docBreadcrumbSegments(doc: WorkspaceDoc): string[] {
  switch (doc.kind) {
    case "constitution":
      return ["Project", "constitution.md"];
    case "hooks":
      return ["Project", "extensions.yml"];
    case "feature":
      return [doc.feature, ...doc.file.split("/").filter(Boolean)];
    case "bug":
      return ["bugs", doc.slug, ...doc.file.split("/").filter(Boolean)];
    case "assessment":
      return ["ideas", doc.slug, ...doc.file.split("/").filter(Boolean)];
  }
}

/** Returns the leaf filename for compact IDE tab labels (e.g. `contracts/openapi.yaml` -> `openapi.yaml`). */
export function docLeafFilename(doc: WorkspaceDoc): string {
  const segments = docBreadcrumbSegments(doc);
  return segments[segments.length - 1] ?? docShortTitle(doc);
}

/** Which artifact-chain slot a document occupies, if any. */
export function artifactSlotOf(doc: WorkspaceDoc | undefined): ArtifactSlot | "" {
  if (!doc) return "";
  if (doc.kind === "constitution") return "constitution";
  if (doc.kind === "feature" && (ARTIFACT_CHAIN as readonly string[]).includes(doc.file)) {
    return doc.file as ArtifactSlot;
  }
  return "";
}

export function isDirty(doc: OpenDocument | null | undefined): boolean {
  return Boolean(doc && doc.content !== doc.savedContent);
}

export interface DocumentStats {
  lines: number;
  words: number;
  byteSize: string;
  readingMinutes: number;
}

/** Computes concise IDE & Markdown reader metrics for a document's text. */
export function computeDocumentStats(content: string): DocumentStats {
  const trimmed = content.trim();
  const lines = content ? content.split(/\r?\n/).length : 0;
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const bytes = new TextEncoder().encode(content).length;
  const byteSize =
    bytes < 1024
      ? `${bytes} B`
      : bytes < 1024 * 1024
        ? `${(bytes / 1024).toFixed(1)} KB`
        : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  const readingMinutes = words > 0 ? Math.max(1, Math.round(words / 220)) : 0;
  return { lines, words, byteSize, readingMinutes };
}

/** Returns 1-indexed line numbers containing a case-insensitive match for `query`. */
export function findDocumentMatchingLines(content: string, query: string): number[] {
  const q = query.trim().toLowerCase();
  if (!q || !content) return [];
  const lines = content.split(/\r?\n/);
  const matches: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.toLowerCase().includes(q)) {
      matches.push(i + 1);
    }
  }
  return matches;
}

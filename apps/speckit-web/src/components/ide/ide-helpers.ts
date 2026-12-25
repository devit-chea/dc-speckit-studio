import type { FileChangeStatus, FileTreeChangeEntry } from "@speckit-studio/client/browser";
import type { GitStatus, GitStatusEntry } from "@pierre/trees";
import type { CSSProperties } from "react";

export const MAX_HANDOFF_EXCERPT_LINES = 200;
export const MAX_HANDOFF_EXCERPT_BYTES = 16 * 1024;

export interface CodeReviewHandoffNote {
  projectId: string;
  path: string;
  startLine: number;
  endLine: number;
  side: "old" | "new" | "source";
  scopeLabel: string;
  excerpt: string;
  note: string;
  isSecret?: boolean;
}

export function mapChangeStatusToPierreGitStatus(status: FileChangeStatus): GitStatus {
  switch (status) {
    case "added":
      return "added";
    case "deleted":
      return "deleted";
    case "renamed":
    case "copied":
      return "renamed";
    case "untracked":
      return "untracked";
    case "modified":
    case "conflicted":
      return "modified";
  }
}

export function buildPierreGitStatusEntries(changes: readonly FileTreeChangeEntry[]): GitStatusEntry[] {
  return changes.map((c) => ({
    path: c.path,
    status: mapChangeStatusToPierreGitStatus(c.status),
  }));
}

export function formatLineReference(filePath: string, startLine: number, endLine: number): string {
  const s = Math.max(1, Math.min(startLine, endLine));
  const e = Math.max(1, Math.max(startLine, endLine));
  return s === e ? `${filePath}:L${s}` : `${filePath}:L${s}-L${e}`;
}

export function sliceLinesExcerpt(content: string | null | undefined, startLine: number, endLine: number): string {
  if (!content) return "";
  const lines = content.split("\n");
  const s = Math.max(1, Math.min(startLine, endLine));
  const e = Math.min(lines.length, Math.max(startLine, endLine));
  const clampedEnd = Math.min(e, s + MAX_HANDOFF_EXCERPT_LINES - 1);
  let excerpt = lines.slice(s - 1, clampedEnd).join("\n");
  if (excerpt.length > MAX_HANDOFF_EXCERPT_BYTES) {
    excerpt = `${excerpt.slice(0, MAX_HANDOFF_EXCERPT_BYTES)}\n... (truncated)`;
  }
  return excerpt;
}

export function formatAgentHandoffDraft(handoff: CodeReviewHandoffNote): string {
  if (handoff.isSecret) {
    throw new Error("Agent handoff is disabled for secret-pattern files.");
  }
  const ref = formatLineReference(handoff.path, handoff.startLine, handoff.endLine);
  const ext = handoff.path.includes(".") ? handoff.path.split(".").pop()?.toLowerCase() ?? "" : "";
  const sideNote = handoff.side === "old" ? " [base/old]" : handoff.side === "new" ? " [updated/new]" : "";
  const parts: string[] = [`Review note on \`${ref}\`${sideNote} (${handoff.scopeLabel}):`];
  const trimmedNote = handoff.note.trim();
  if (trimmedNote) {
    parts.push("", trimmedNote);
  }
  const trimmedExcerpt = handoff.excerpt.trimEnd();
  if (trimmedExcerpt) {
    const safeLines = trimmedExcerpt.split("\n").slice(0, MAX_HANDOFF_EXCERPT_LINES).join("\n");
    const bounded =
      safeLines.length > MAX_HANDOFF_EXCERPT_BYTES
        ? `${safeLines.slice(0, MAX_HANDOFF_EXCERPT_BYTES)}\n... (truncated)`
        : safeLines;
    parts.push("", `\`\`\`${ext}`, bounded, "```");
  }
  return parts.join("\n");
}

/**
 * Merges a formatted Ask Agent selection block into the existing composer draft,
 * preserving any in-progress user text or prior code selections and ending with
 * a blank line so the user can immediately type their question.
 */
export function mergeAgentHandoffDraft(currentDraft: string, handoffBlock: string): string {
  const block = handoffBlock.trim();
  if (!block) return currentDraft;
  const existing = currentDraft.trimEnd();
  if (!existing) return `${block}\n\n`;
  return `${existing}\n\n${block}\n\n`;
}

export interface FuzzyMatchItem {
  path: string;
  score: number;
}

/**
 * Fast, deterministic fuzzy path scorer for Quick Open (`Cmd/Ctrl+P`).
 * Rewards basename matches, consecutive character runs, and word-boundary hits.
 */
export function rankFuzzyPaths(paths: readonly string[], query: string, limit = 50): FuzzyMatchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return paths.slice(0, limit).map((p, idx) => ({ path: p, score: limit - idx }));
  }

  const scored: FuzzyMatchItem[] = [];
  for (const filePath of paths) {
    const lower = filePath.toLowerCase();
    const baseStart = lower.lastIndexOf("/") + 1;
    let qi = 0;
    let score = 0;
    let streak = 0;

    for (let i = 0; i < lower.length && qi < q.length; i++) {
      if (lower[i] === q[qi]) {
        streak++;
        score += 10 + streak * 4;
        if (i === baseStart) score += 25;
        else if (i > baseStart) score += 6;
        if (i === 0 || lower[i - 1] === "/" || lower[i - 1] === "-" || lower[i - 1] === "_" || lower[i - 1] === ".") {
          score += 12;
        }
        qi++;
      } else {
        streak = 0;
      }
    }

    if (qi === q.length) {
      // Slightly prefer shorter paths when scores tie
      score -= Math.min(filePath.length * 0.1, 20);
      scored.push({ path: filePath, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored.slice(0, limit);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Host style applied directly to `@pierre/trees`'s `<FileTree>` (`<file-tree-container>`).
 * Inline `colorScheme` overrides `:host { color-scheme: light dark; }` inside the Shadow DOM
 * stylesheet so every `light-dark(...)` token and icon color adopts Studio's active theme
 * regardless of the OS color scheme, while mapping tree surfaces to Studio's Astryx tokens.
 */
export function buildPierreTreeHostStyle(colorMode: "light" | "dark"): CSSProperties {
  return {
    height: "100%",
    colorScheme: colorMode,
    "--trees-bg-override": "var(--color-background-card)",
    "--trees-fg-override": "var(--color-text-primary)",
    "--trees-fg-muted-override": "var(--color-text-secondary)",
    "--trees-bg-muted-override": "var(--color-overlay-hover)",
    "--trees-input-bg-override":
      colorMode === "dark" ? "var(--color-background-surface)" : "var(--color-background-body)",
    "--trees-border-color-override": "var(--color-border)",
    "--trees-selected-bg-override": "var(--color-neutral)",
    "--trees-selected-fg-override": "var(--color-text-primary)",
    "--trees-accent-override": "var(--color-info)",
    "--trees-font-family-override": "var(--font-family-body)",
  } as CSSProperties;
}

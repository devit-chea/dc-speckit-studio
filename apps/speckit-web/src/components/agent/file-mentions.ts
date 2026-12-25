import { docPathLabel, docShortTitle, type WorkspaceDoc } from "../../routes";
import type { WorkspaceEntry } from "../spaces/spaces-docs";
import type { SddStatusData } from "../../utils/sdd-status";

export interface FileMention {
  /** Repo-relative path inserted for the agent (e.g. `specs/002-foo/spec.md`). */
  path: string;
  /** Short file label shown in the picker and inline chip (e.g. `spec.md`, `contracts/api.md`). */
  label: string;
  /** Group subtitle shown under the file name (e.g. `002-foo`, `Project`). */
  group: string;
  /** Workspace document kind for icon selection. */
  kind: WorkspaceDoc["kind"];
  /** True when this file is the currently open document in Spaces. */
  isOpenDoc: boolean;
}

export interface BuildFileMentionsInput {
  status: SddStatusData | null;
  activeFeatureId?: string | null;
  activeDoc?: WorkspaceDoc | null;
  bugs?: WorkspaceEntry[];
  ideas?: WorkspaceEntry[];
}

/**
 * Builds the ordered list of project files that can be mentioned with `@` in
 * the agent chat composer:
 * 1. Open document (if any, promoted to top of its section)
 * 2. Active feature's files (`specs/<feature>/<file>`)
 * 3. Project-level Spec Kit files (`.specify/memory/constitution.md`, `.specify/extensions.yml`)
 * 4. Other features' files
 * 5. Bugs & ideas workspace files (when loaded)
 */
export function buildFileMentions(input: BuildFileMentionsInput): FileMention[] {
  const { status, activeFeatureId, activeDoc, bugs = [], ideas = [] } = input;
  const seen = new Set<string>();
  const mentions: FileMention[] = [];
  const activePath = activeDoc ? docPathLabel(activeDoc) : null;

  const pushDoc = (doc: WorkspaceDoc, group: string) => {
    const path = docPathLabel(doc);
    if (seen.has(path)) return;
    seen.add(path);
    mentions.push({
      path,
      label: docShortTitle(doc),
      group,
      kind: doc.kind,
      isOpenDoc: path === activePath,
    });
  };

  const features = status?.features ?? [];
  const primaryId = activeFeatureId || status?.activeFeature || features[0]?.id || null;
  const primaryFeature = primaryId ? features.find((f) => f.id === primaryId) ?? null : null;

  if (activeDoc) {
    pushDoc(activeDoc, groupOfDoc(activeDoc));
  }

  if (primaryFeature) {
    for (const file of primaryFeature.files) {
      pushDoc({ kind: "feature", feature: primaryFeature.id, file }, primaryFeature.id);
    }
  }

  if (!status || status.hasConstitution || activeDoc?.kind === "constitution") {
    pushDoc({ kind: "constitution" }, "Project");
  }
  pushDoc({ kind: "hooks" }, "Project");

  for (const feature of features) {
    if (feature.id === primaryFeature?.id) continue;
    for (const file of feature.files) {
      pushDoc({ kind: "feature", feature: feature.id, file }, feature.id);
    }
  }

  for (const bug of bugs) {
    for (const file of bug.files) {
      pushDoc({ kind: "bug", slug: bug.slug, file }, `Bug · ${bug.slug}`);
    }
  }

  for (const idea of ideas) {
    for (const file of idea.files) {
      pushDoc({ kind: "assessment", slug: idea.slug, file }, `Idea · ${idea.slug}`);
    }
  }

  return mentions;
}

function groupOfDoc(doc: WorkspaceDoc): string {
  switch (doc.kind) {
    case "feature":
      return doc.feature;
    case "constitution":
    case "hooks":
      return "Project";
    case "bug":
      return `Bug · ${doc.slug}`;
    case "assessment":
      return `Idea · ${doc.slug}`;
  }
}

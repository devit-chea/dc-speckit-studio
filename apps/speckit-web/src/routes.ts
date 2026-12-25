export type WorkspaceDoc =
  | { kind: "constitution" }
  | { kind: "feature"; feature: string; file: string }
  | { kind: "bug"; slug: string; file: string }
  | { kind: "assessment"; slug: string; file: string }
  | { kind: "hooks" };

export const PROJECT_SECTIONS = ["agent"] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

export const GROUP_SECTIONS = ["agent", "members"] as const;
export type GroupSection = (typeof GROUP_SECTIONS)[number];

export const SANDBOX_SECTIONS = ["sandboxes", "policy", "secrets", "settings"] as const;
export type SandboxSection = (typeof SANDBOX_SECTIONS)[number];

export const ERD_VIEW_MODES = ["canvas", "catalog", "code", "agent"] as const;
export type ErdViewMode = (typeof ERD_VIEW_MODES)[number];

export const ERD_INSPECTOR_TABS = ["detail", "agent", "diagnostics", "snapshots"] as const;
export type ErdInspectorTab = (typeof ERD_INSPECTOR_TABS)[number];

export const SD_VIEW_MODES = ["canvas", "catalog", "flows", "governance", "code", "agent"] as const;
export type SdViewMode = (typeof SD_VIEW_MODES)[number];

export const SD_INSPECTOR_TABS = ["detail", "agent", "diagnostics", "snapshots"] as const;
export type SdInspectorTab = (typeof SD_INSPECTOR_TABS)[number];

export const IDE_SIDEBAR_MODES = ["explorer", "search", "changes"] as const;
export type IdeSidebarMode = (typeof IDE_SIDEBAR_MODES)[number];

export const IDE_DIFF_SCOPES = ["working", "branch", "commit"] as const;
export type IdeDiffScopeKind = (typeof IDE_DIFF_SCOPES)[number];

export const IDE_WORKING_STAGES = ["all", "staged", "unstaged"] as const;
export type IdeWorkingStage = (typeof IDE_WORKING_STAGES)[number];

export const IDE_VIEW_MODES = ["source", "diff"] as const;
export type IdeViewMode = (typeof IDE_VIEW_MODES)[number];

export interface IdeLineSelection {
  startLine: number;
  endLine: number;
}

/** `#/projects/<id>/sessions/<sessionId>` opens one agent session on the Agent page. */
const SESSIONS_SEGMENT = "sessions";

function isProjectSection(value: string | undefined): value is ProjectSection {
  return PROJECT_SECTIONS.includes(value as ProjectSection);
}

function isGroupSection(value: string | undefined): value is GroupSection {
  return GROUP_SECTIONS.includes(value as GroupSection);
}

function isSandboxSection(value: string | undefined): value is SandboxSection {
  return SANDBOX_SECTIONS.includes(value as SandboxSection);
}

export type AppRoute =
  | { page: "login"; next?: string }
  | { page: "detail"; projectId: string | null; section: ProjectSection; sessionId?: string }
  | { page: "spaces"; projectId: string; doc?: WorkspaceDoc }
  | {
      page: "project-code";
      projectId: string;
      sidebar?: IdeSidebarMode;
      scope?: IdeDiffScopeKind;
      stage?: IdeWorkingStage;
      base?: string;
      commit?: string;
      file?: string;
      mode?: IdeViewMode;
      lines?: IdeLineSelection;
    }
  | { page: "share"; token: string; file?: string }
  | { page: "share-system-design"; token: string; diagramId?: string }
  | { page: "group"; groupId: string; section: GroupSection; sessionId?: string }
  | { page: "group-spaces"; groupId: string; doc?: WorkspaceDoc }
  | { page: "sandbox"; section: SandboxSection }
  | {
      page: "erd";
      projectId: string | null;
      view?: ErdViewMode;
      diagramId?: string;
      tableId?: string;
      inspector?: ErdInspectorTab;
      sessionId?: string;
    }
  | {
      page: "system-design";
      projectId: string | null;
      view?: SdViewMode;
      diagramId?: string;
      elementId?: string;
      inspector?: SdInspectorTab;
      sessionId?: string;
    };

export function docKey(doc: WorkspaceDoc): string {
  switch (doc.kind) {
    case "constitution":
      return "constitution";
    case "hooks":
      return "hooks";
    case "feature":
      return `feature:${doc.feature}:${doc.file}`;
    case "bug":
      return `bug:${doc.slug}:${doc.file}`;
    case "assessment":
      return `assessment:${doc.slug}:${doc.file}`;
  }
}

export function docPathLabel(doc: WorkspaceDoc): string {
  switch (doc.kind) {
    case "constitution":
      return ".specify/memory/constitution.md";
    case "hooks":
      return ".specify/extensions.yml";
    case "feature":
      return `specs/${doc.feature}/${doc.file}`;
    case "bug":
      return `.specify/bugs/${doc.slug}/${doc.file}`;
    case "assessment":
      return `.specify/assessments/${doc.slug}/${doc.file}`;
  }
}

export function docShortTitle(doc: WorkspaceDoc): string {
  switch (doc.kind) {
    case "constitution":
      return "constitution.md";
    case "hooks":
      return "extensions.yml";
    case "feature":
      return doc.file;
    case "bug":
      return `${doc.slug}/${doc.file}`;
    case "assessment":
      return `${doc.slug}/${doc.file}`;
  }
}

export function isMarkdownDoc(doc: WorkspaceDoc): boolean {
  if (doc.kind === "hooks") return false;
  if (doc.kind === "constitution") return true;
  return /\.(md|mdx|markdown|txt)$/i.test(doc.file) || !doc.file.includes(".");
}

export function parseHashRoute(hash = window.location.hash): AppRoute {
  const cleaned = hash.replace(/^#/, "");
  const [rawPath, rawQuery] = cleaned.split("?");
  const segments = (rawPath || "").split("/").filter(Boolean).map(decodeURIComponent);

  if (segments[0] === "login") {
    const q = new URLSearchParams(rawQuery || "");
    const next = sanitizeLoginNext(q.get("next"));
    return { page: "login", ...(next ? { next } : {}) };
  }

  if (segments[0] === "share") {
    if (segments[1] === "system-design") {
      const token = segments[2] ?? "";
      const q = new URLSearchParams(rawQuery || "");
      const diagramId = q.get("view")?.trim() || undefined;
      return { page: "share-system-design", token, ...(diagramId ? { diagramId } : {}) };
    }
    const token = segments[1] ?? "";
    const q = new URLSearchParams(rawQuery || "");
    const file = q.get("file")?.trim() || undefined;
    return { page: "share", token, ...(file ? { file } : {}) };
  }

  if (segments[0] === "erd") {
    const projectId = segments[1] ?? null;
    if (!projectId) return { page: "erd", projectId: null };
    const q = new URLSearchParams(rawQuery || "");
    const rawView = q.get("view") ?? undefined;
    const rawInspector = q.get("inspector") ?? undefined;
    const diagramId = q.get("diagram") ?? undefined;
    const tableId = q.get("table") ?? undefined;
    const sessionId = q.get("session") ?? undefined;
    return {
      page: "erd",
      projectId,
      ...(rawView && ERD_VIEW_MODES.includes(rawView as ErdViewMode) ? { view: rawView as ErdViewMode } : {}),
      ...(diagramId ? { diagramId } : {}),
      ...(tableId ? { tableId } : {}),
      ...(rawInspector && ERD_INSPECTOR_TABS.includes(rawInspector as ErdInspectorTab)
        ? { inspector: rawInspector as ErdInspectorTab }
        : {}),
      ...(sessionId ? { sessionId } : {}),
    };
  }

  if (segments[0] === "system-design") {
    const projectId = segments[1] ?? null;
    if (!projectId) return { page: "system-design", projectId: null };
    const q = new URLSearchParams(rawQuery || "");
    const rawView = q.get("view") ?? undefined;
    const rawInspector = q.get("inspector") ?? undefined;
    const diagramId = q.get("diagram") ?? undefined;
    const elementId = q.get("element") ?? undefined;
    const sessionId = q.get("session") ?? undefined;
    return {
      page: "system-design",
      projectId,
      ...(rawView && SD_VIEW_MODES.includes(rawView as SdViewMode) ? { view: rawView as SdViewMode } : {}),
      ...(diagramId ? { diagramId } : {}),
      ...(elementId ? { elementId } : {}),
      ...(rawInspector && SD_INSPECTOR_TABS.includes(rawInspector as SdInspectorTab)
        ? { inspector: rawInspector as SdInspectorTab }
        : {}),
      ...(sessionId ? { sessionId } : {}),
    };
  }

  if (segments[0] === "sandbox") {
    return {
      page: "sandbox",
      section: isSandboxSection(segments[1]) ? segments[1] : "sandboxes",
    };
  }

  if (segments[0] === "groups" && segments[1]) {
    const groupId = segments[1];
    if (segments[2] === "spaces" || segments[2] === "focus") {
      const doc = parseDocQuery(rawQuery);
      return { page: "group-spaces", groupId, ...(doc ? { doc } : {}) };
    }
    if (segments[2] === SESSIONS_SEGMENT && segments[3]) {
      return { page: "group", groupId, section: "agent", sessionId: segments[3] };
    }
    return { page: "group", groupId, section: isGroupSection(segments[2]) ? segments[2] : "agent" };
  }

  if (segments[0] === "projects" && segments[1]) {
    const projectId = segments[1];
    if (segments[2] === "code") {
      const q = new URLSearchParams(rawQuery || "");
      const rawSidebar = q.get("sidebar") ?? undefined;
      const rawScope = q.get("scope") ?? undefined;
      const rawStage = q.get("stage") ?? undefined;
      const rawMode = q.get("mode") ?? undefined;
      const base = q.get("base")?.trim() || undefined;
      const commit = q.get("commit")?.trim() || undefined;
      const file = q.get("file")?.trim() || undefined;
      const lines = parseIdeLinesParam(q.get("lines"));
      return {
        page: "project-code",
        projectId,
        ...(rawSidebar && IDE_SIDEBAR_MODES.includes(rawSidebar as IdeSidebarMode)
          ? { sidebar: rawSidebar as IdeSidebarMode }
          : {}),
        ...(rawScope && IDE_DIFF_SCOPES.includes(rawScope as IdeDiffScopeKind)
          ? { scope: rawScope as IdeDiffScopeKind }
          : {}),
        ...(rawStage && IDE_WORKING_STAGES.includes(rawStage as IdeWorkingStage)
          ? { stage: rawStage as IdeWorkingStage }
          : {}),
        ...(base ? { base } : {}),
        ...(commit ? { commit } : {}),
        ...(file ? { file } : {}),
        ...(rawMode && IDE_VIEW_MODES.includes(rawMode as IdeViewMode) ? { mode: rawMode as IdeViewMode } : {}),
        ...(lines ? { lines } : {}),
      };
    }
    if (segments[2] === "spaces" || segments[2] === "focus") {
      const doc = parseDocQuery(rawQuery);
      return { page: "spaces", projectId, ...(doc ? { doc } : {}) };
    }
    if (segments[2] === SESSIONS_SEGMENT && segments[3]) {
      return { page: "detail", projectId, section: "agent", sessionId: segments[3] };
    }
    return { page: "detail", projectId, section: isProjectSection(segments[2]) ? segments[2] : "agent" };
  }
  return { page: "detail", projectId: null, section: "agent" };
}

/**
 * Returns the canonical `#/.../spaces` hash when the raw hash uses the legacy `/focus`
 * path segment (preserving any document query parameters), or `null` otherwise.
 */
export function resolveCanonicalHash(hash = window.location.hash): string | null {
  const cleaned = hash.replace(/^#/, "");
  const [rawPath, rawQuery] = cleaned.split("?");
  const segments = (rawPath || "").split("/").filter(Boolean).map(decodeURIComponent);
  if (segments[0] === "projects" && segments[1] && segments[2] === "focus") {
    return buildSpacesHash(segments[1], parseDocQuery(rawQuery));
  }
  if (segments[0] === "groups" && segments[1] && segments[2] === "focus") {
    return buildGroupSpacesHash(segments[1], parseDocQuery(rawQuery));
  }
  return null;
}

function parseDocQuery(rawQuery?: string): WorkspaceDoc | undefined {
  const q = new URLSearchParams(rawQuery || "");
  const kind = q.get("kind");
  if (kind === "constitution") return { kind: "constitution" };
  if (kind === "hooks") return { kind: "hooks" };
  if (kind === "feature" && q.get("feature") && q.get("file")) {
    return { kind: "feature", feature: q.get("feature")!, file: q.get("file")! };
  }
  if (kind === "bug" && q.get("slug") && q.get("file")) {
    return { kind: "bug", slug: q.get("slug")!, file: q.get("file")! };
  }
  if (kind === "assessment" && q.get("slug") && q.get("file")) {
    return { kind: "assessment", slug: q.get("slug")!, file: q.get("file")! };
  }
  return undefined;
}

function appendDocQuery(base: string, doc?: WorkspaceDoc): string {
  if (!doc) return base;
  const q = new URLSearchParams();
  q.set("kind", doc.kind);
  if (doc.kind === "feature") {
    q.set("feature", doc.feature);
    q.set("file", doc.file);
  } else if (doc.kind === "bug" || doc.kind === "assessment") {
    q.set("slug", doc.slug);
    q.set("file", doc.file);
  }
  return `${base}?${q.toString()}`;
}

/**
 * Validates an internal post-login `next` return path, rejecting empty values, bare `/`,
 * external/protocol-relative URLs, control characters, backslashes, recursive `/login`,
 * and public `/share` paths.
 */
export function sanitizeLoginNext(raw?: string | null): string | undefined {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed === "/" || !trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return undefined;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) {
    return undefined;
  }
  const [rawPath] = trimmed.split("?");
  const segments = (rawPath || "").split("/").filter(Boolean);
  if (segments.length === 0) return undefined;
  if (segments[0] === "login" || segments[0] === "share") return undefined;
  return trimmed;
}

/** Extracts a sanitized internal return path from a raw browser hash (normalizing legacy `/focus`). */
export function extractNextFromHash(hash: string): string | undefined {
  const effective = resolveCanonicalHash(hash) ?? hash;
  const cleaned = effective.replace(/^#/, "");
  return sanitizeLoginNext(cleaned);
}

export function buildLoginHash(next?: string): string {
  const safe = sanitizeLoginNext(next);
  return safe ? `#/login?next=${encodeURIComponent(safe)}` : "#/login";
}

/**
 * Pure auth-routing transition:
 * - Public `#/share/*` routes always bypass login (`null`).
 * - Signed-out workspace routes redirect to `#/login` (preserving a safe `?next=` path).
 * - Signed-in visits to `#/login` redirect to the validated `next` path (or `#/`).
 */
export function resolveAuthRedirectHash(route: AppRoute, rawHash: string, hasToken: boolean): string | null {
  if (route.page === "share" || route.page === "share-system-design") return null;
  if (!hasToken) {
    if (route.page === "login") return null;
    return buildLoginHash(extractNextFromHash(rawHash));
  }
  if (route.page === "login") {
    const safeNext = sanitizeLoginNext(route.next);
    return safeNext ? `#${safeNext}` : "#/";
  }
  return null;
}

export function buildDetailHash(projectId: string | null, _section: ProjectSection = "agent", sessionId?: string | null): string {
  if (!projectId) return "#/";
  const base = `#/projects/${encodeURIComponent(projectId)}`;
  return sessionId ? `${base}/${SESSIONS_SEGMENT}/${encodeURIComponent(sessionId)}` : base;
}

export function buildSpacesHash(projectId: string, doc?: WorkspaceDoc): string {
  return appendDocQuery(`#/projects/${encodeURIComponent(projectId)}/spaces`, doc);
}

export function parseIdeLinesParam(raw?: string | null): IdeLineSelection | undefined {
  if (!raw) return undefined;
  const m = /^L(\d+)(?:-L(\d+))?$/i.exec(raw.trim());
  if (!m) return undefined;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < 1) return undefined;
  return { startLine: Math.min(start, end), endLine: Math.max(start, end) };
}

export function formatIdeLinesParam(sel?: IdeLineSelection | null): string | undefined {
  if (!sel || sel.startLine < 1) return undefined;
  const start = Math.min(sel.startLine, sel.endLine);
  const end = Math.max(sel.startLine, sel.endLine);
  return start === end ? `L${start}` : `L${start}-L${end}`;
}

export interface ProjectCodeRouteOpts {
  sidebar?: IdeSidebarMode;
  scope?: IdeDiffScopeKind;
  stage?: IdeWorkingStage;
  base?: string;
  commit?: string;
  file?: string;
  mode?: IdeViewMode;
  lines?: IdeLineSelection;
}

export function buildProjectCodeHash(projectId: string, opts: ProjectCodeRouteOpts = {}): string {
  const base = `#/projects/${encodeURIComponent(projectId)}/code`;
  const q = new URLSearchParams();
  if (opts.sidebar && opts.sidebar !== "explorer") q.set("sidebar", opts.sidebar);
  if (opts.scope && opts.scope !== "working") q.set("scope", opts.scope);
  if (opts.stage && opts.stage !== "all" && (!opts.scope || opts.scope === "working")) q.set("stage", opts.stage);
  if (opts.base && opts.scope === "branch") q.set("base", opts.base);
  if (opts.commit && opts.scope === "commit") q.set("commit", opts.commit);
  if (opts.file) q.set("file", opts.file);
  if (opts.mode) q.set("mode", opts.mode);
  const linesStr = formatIdeLinesParam(opts.lines);
  if (linesStr && opts.file) q.set("lines", linesStr);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

export function buildShareHash(token: string, file?: string): string {
  const base = `#/share/${encodeURIComponent(token)}`;
  if (!file) return base;
  const q = new URLSearchParams();
  q.set("file", file);
  return `${base}?${q.toString()}`;
}

export function buildShareUrl(token: string, file?: string, loc: Pick<Location, "origin" | "pathname"> = window.location): string {
  return `${loc.origin}${loc.pathname}${buildShareHash(token, file)}`;
}

export function buildSdShareHash(token: string, viewId?: string): string {
  const base = `#/share/system-design/${encodeURIComponent(token)}`;
  if (!viewId) return base;
  const q = new URLSearchParams();
  q.set("view", viewId);
  return `${base}?${q.toString()}`;
}

export function buildSdShareUrl(
  token: string,
  viewId?: string,
  loc: Pick<Location, "origin" | "pathname"> = window.location,
): string {
  return `${loc.origin}${loc.pathname}${buildSdShareHash(token, viewId)}`;
}

export function buildGroupHash(groupId: string, section: GroupSection = "agent", sessionId?: string | null): string {
  const base = `#/groups/${encodeURIComponent(groupId)}`;
  if (section !== "agent") return `${base}/${section}`;
  return sessionId ? `${base}/${SESSIONS_SEGMENT}/${encodeURIComponent(sessionId)}` : base;
}

export function buildGroupSpacesHash(groupId: string, doc?: WorkspaceDoc): string {
  return appendDocQuery(`#/groups/${encodeURIComponent(groupId)}/spaces`, doc);
}

export function buildSandboxHash(section: SandboxSection = "sandboxes"): string {
  return section === "sandboxes" ? "#/sandbox" : `#/sandbox/${section}`;
}

export function buildErdHash(
  projectId: string | null,
  opts: {
    view?: ErdViewMode;
    diagramId?: string;
    tableId?: string;
    inspector?: ErdInspectorTab;
    sessionId?: string;
  } = {},
): string {
  if (!projectId) return "#/erd";
  const base = `#/erd/${encodeURIComponent(projectId)}`;
  const q = new URLSearchParams();
  if (opts.view) q.set("view", opts.view);
  if (opts.diagramId) q.set("diagram", opts.diagramId);
  if (opts.tableId) q.set("table", opts.tableId);
  if (opts.inspector) q.set("inspector", opts.inspector);
  if (opts.sessionId) q.set("session", opts.sessionId);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

export function buildSystemDesignHash(
  projectId: string | null,
  opts: {
    view?: SdViewMode;
    diagramId?: string;
    elementId?: string;
    inspector?: SdInspectorTab;
    sessionId?: string;
  } = {},
): string {
  if (!projectId) return "#/system-design";
  const base = `#/system-design/${encodeURIComponent(projectId)}`;
  const q = new URLSearchParams();
  if (opts.view) q.set("view", opts.view);
  if (opts.diagramId) q.set("diagram", opts.diagramId);
  if (opts.elementId) q.set("element", opts.elementId);
  if (opts.inspector) q.set("inspector", opts.inspector);
  if (opts.sessionId) q.set("session", opts.sessionId);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

export function navigateHash(hash: string): void {
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

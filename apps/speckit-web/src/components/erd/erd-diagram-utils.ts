import type { IconProps } from "@astryxdesign/core/Icon";
import type {
  CanonicalSchemaDocument,
  DiagramDensityMode,
  DomainColorToken,
  ErdDomain,
  ErdTable,
  SubDiagramMode,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import type { ErdCanvasLayoutState } from "./erd-canvas-state";
import { computeAutoLayout } from "./erd-layout";

export const UNASSIGNED_DOMAIN_KEY = "__none__";

export const DOMAIN_ICON_COLOR: Record<DomainColorToken, IconProps["color"]> = {
  blue: "blue",
  teal: "teal",
  green: "green",
  amber: "orange",
  purple: "purple",
  pink: "pink",
  coral: "red",
  slate: "gray",
};

export type CanvasDomainSelection = null | "__all__" | string[];

export interface ClassifiedSubDiagrams {
  overview: SubDiagramSummary[];
  domainViews: SubDiagramSummary[];
  customViews: SubDiagramSummary[];
}

/**
 * Resolves the domains associated with a sub-diagram.
 * Falls back to matching by domain name (case-insensitive) when legacy or
 * AI-generated sub-diagrams omit `domainIds`.
 */
export function resolveDiagramDomains(
  diagram: Pick<SubDiagramSummary, "name" | "mode" | "domainIds">,
  domains: readonly ErdDomain[],
): ErdDomain[] {
  if (diagram.mode === "all") {
    return [...domains];
  }

  const byId = new Map(domains.map((d) => [d.id, d]));
  const explicit = diagram.domainIds
    .map((id) => byId.get(id))
    .filter((d): d is ErdDomain => Boolean(d));
  if (explicit.length > 0) {
    return explicit;
  }

  const normalizedName = diagram.name.trim().toLowerCase();
  if (!normalizedName) return [];
  const byName = domains.find((d) => d.name.trim().toLowerCase() === normalizedName);
  return byName ? [byName] : [];
}

/**
 * Groups sub-diagrams into pinned full-schema overviews, domain/combined views,
 * and custom views while preserving relative order inside each group.
 */
export function classifySubDiagrams(
  diagrams: readonly SubDiagramSummary[],
  domains: readonly ErdDomain[],
): ClassifiedSubDiagrams {
  const overview: SubDiagramSummary[] = [];
  const domainViews: SubDiagramSummary[] = [];
  const customViews: SubDiagramSummary[] = [];

  for (const diagram of diagrams) {
    if (diagram.mode === "all") {
      overview.push(diagram);
      continue;
    }
    const resolved = resolveDiagramDomains(diagram, domains);
    if (diagram.mode === "domain" || resolved.length > 0) {
      domainViews.push(diagram);
    } else {
      customViews.push(diagram);
    }
  }

  return { overview, domainViews, customViews };
}

/**
 * Builds a concise, non-redundant subtitle for a sub-diagram row.
 */
export function formatDiagramSubtitle(
  diagram: Pick<SubDiagramSummary, "name" | "mode" | "domainIds">,
  domains: readonly ErdDomain[],
): string | undefined {
  if (diagram.mode === "all") {
    if (domains.length === 0) return "All tables";
    return domains.length === 1 ? "All tables · 1 domain" : `All ${domains.length} domains`;
  }

  const matched = resolveDiagramDomains(diagram, domains);
  if (matched.length > 1) {
    const firstTwo = matched.slice(0, 2).map((d) => d.name).join(" + ");
    return matched.length > 2 ? `${firstTwo} +${matched.length - 2}` : firstTwo;
  }

  if (matched.length === 1) {
    const single = matched[0]!;
    if (single.name.trim().toLowerCase() !== diagram.name.trim().toLowerCase()) {
      return single.name;
    }
  }

  return undefined;
}

/**
 * Suggests a readable default sub-diagram name from the selected scope and domains.
 */
export function suggestDiagramName(
  mode: SubDiagramMode,
  domainIds: readonly string[],
  domains: readonly ErdDomain[],
): string {
  if (mode === "all") return "All Domains";
  if (mode === "custom") return "";

  const byId = new Map(domains.map((d) => [d.id, d]));
  const selected = domainIds
    .map((id) => byId.get(id))
    .filter((d): d is ErdDomain => Boolean(d));

  if (selected.length === 0) return "";
  if (selected.length === 1) return selected[0]!.name;
  if (selected.length === 2) return `${selected[0]!.name} + ${selected[1]!.name}`;
  return `${selected[0]!.name} + ${selected[1]!.name} (+${selected.length - 2})`;
}

/**
 * Filters canonical tables for either an all-domains view or a specific set of domain IDs
 * (supporting `UNASSIGNED_DOMAIN_KEY` for tables with `domainId === null`).
 */
export function resolveTablesForDomainSelection(
  tables: readonly ErdTable[],
  selection: "__all__" | readonly string[],
): ErdTable[] {
  if (selection === "__all__") {
    return [...tables];
  }
  const selectedSet = new Set(selection);
  const includeUnassigned = selectedSet.has(UNASSIGNED_DOMAIN_KEY);
  return tables.filter((t) => {
    if (t.domainId === null) return includeUnassigned;
    return selectedSet.has(t.domainId);
  });
}

/**
 * Computes a clean domain-grouped canvas layout for a live combined-domains view
 * (all domains or any user-picked combination of domains).
 */
export function buildCombinedDomainLayout(opts: {
  schema: CanonicalSchemaDocument;
  density: DiagramDensityMode;
  selection: "__all__" | readonly string[];
}): ErdCanvasLayoutState {
  const selectedTables = resolveTablesForDomainSelection(opts.schema.tables, opts.selection);
  const laidOut = computeAutoLayout({
    tables: selectedTables,
    relationships: opts.schema.relationships,
    domains: opts.schema.domains,
    density: opts.density,
    groupByDomain: true,
  });
  return {
    nodes: laidOut.nodes,
    domainFrames: laidOut.domainFrames,
    notes: [],
  };
}

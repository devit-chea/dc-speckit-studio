import { Theme } from "@astryxdesign/core/theme";
import type {
  BrowserErdClient,
  ErdDiagnostic,
  ErdProjectSummary,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdTopBar, type ErdTopBarProps } from "../erd-top-bar";

const now = "2026-12-06T00:00:00.000Z";

function makeProps(overrides: Partial<ErdTopBarProps> = {}): ErdTopBarProps {
  const project: ErdProjectSummary = {
    id: "connect-agent",
    name: "Connect Agent",
    description: "",
    revision: 7,
    tableCount: 15,
    relationshipCount: 12,
    domainCount: 3,
    diagramCount: 2,
    conversationCount: 1,
    createdAt: now,
    updatedAt: now,
  };
  const diagrams: SubDiagramSummary[] = [
    {
      id: "diag_overview",
      name: "Overview",
      description: "",
      mode: "all",
      domainIds: [],
      tableCount: 15,
      updatedAt: now,
    },
    {
      id: "diag_billing",
      name: "Billing",
      description: "",
      mode: "domain",
      domainIds: ["dom_billing"],
      tableCount: 6,
      updatedAt: now,
    },
  ];
  const client = {
    searchErdSchema: vi.fn().mockResolvedValue({ hits: [] }),
  } as unknown as BrowserErdClient;

  return {
    client,
    project,
    diagrams,
    activeDiagramId: "diag_overview",
    viewMode: "canvas",
    diagnostics: [],
    canUndo: true,
    canRedo: false,
    isSaving: false,
    isReadonly: false,
    isCatalogVisible: true,
    onToggleCatalog: vi.fn(),
    isInspectorVisible: true,
    onToggleInspector: vi.fn(),
    onChangeView: vi.fn(),
    onSelectDiagram: vi.fn(),
    onJumpToTable: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onOpenImport: vi.fn(),
    onOpenExport: vi.fn(),
    onOpenDiagnostics: vi.fn(),
    onBackToAll: vi.fn(),
    ...overrides,
  };
}

function renderTopBar(overrides: Partial<ErdTopBarProps> = {}) {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      <ErdTopBar {...makeProps(overrides)} />
    </Theme>,
  );
}

describe("ErdTopBar", () => {
  it("should render inside an Astryx Toolbar with breadcrumb context, centered mode switcher, search, and subtle save status", () => {
    const html = renderTopBar();

    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="ERD workspace"');
    expect(html).toContain("ERD");
    expect(html).toContain("Connect Agent");
    expect(html).toContain("rev 7");
    expect(html).toContain("Overview (15)");
    expect(html).toContain("Canvas");
    expect(html).toContain("Catalog");
    expect(html).toContain("Code");
    expect(html).toContain("Agent");
    expect(html).toContain('placeholder="Search schema…"');
    expect(html).toContain('aria-label="Import"');
    expect(html).toContain("Export");
    expect(html).toContain("Saved");
    expect(html).toContain('aria-label="Schema checks: No issues"');
    expect(html).not.toContain("1,000+");
  });

  it("should surface warning count on Checks trigger when only warnings are present", () => {
    const diagnostics: ErdDiagnostic[] = [
      {
        id: "w1",
        code: "UNINDEXED_FOREIGN_KEY",
        severity: "warning",
        message: "Missing FK index",
        tableId: "t1",
      },
    ];
    const html = renderTopBar({ diagnostics });
    const text = html.replace(/<[^>]+>/g, " ");

    expect(text).toContain("1");
    expect(html).not.toContain('aria-label="Schema checks: No issues"');
  });

  it("should surface destructive error count and warning badge when errors exist", () => {
    const diagnostics: ErdDiagnostic[] = [
      {
        id: "e1",
        code: "NULLABLE_PRIMARY_KEY",
        severity: "error",
        message: "PK cannot be null",
        tableId: "t1",
      },
      {
        id: "e2",
        code: "MISSING_PRIMARY_KEY",
        severity: "error",
        message: "Table has no PK",
        tableId: "t2",
      },
      {
        id: "w1",
        code: "UNINDEXED_FOREIGN_KEY",
        severity: "warning",
        message: "Missing FK index",
        tableId: "t2",
      },
    ];
    const html = renderTopBar({ diagnostics });
    const text = html.replace(/<[^>]+>/g, " ");

    expect(text).toContain("2");
    expect(text).toContain("1");
  });

  it("should show pulsing saving state when isSaving is true", () => {
    const html = renderTopBar({ isSaving: true });
    expect(html).toContain("Saving…");
    expect(html).toContain('aria-label="Saving schema changes"');
  });

  it("should place the catalog toggle before the project breadcrumb, anchor Export after Saved, and place the inspector toggle at the far end", () => {
    const html = renderTopBar({
      isReadonly: true,
      isCatalogVisible: false,
      isInspectorVisible: false,
    });
    const leftToggleIdx = html.indexOf('aria-label="Show catalog panel (⌘B)"');
    const breadcrumbIdx = html.indexOf('aria-label="ERD workspace breadcrumb"');
    const savedIdx = html.indexOf("Saved");
    const exportIdx = html.indexOf("Export");
    const rightToggleIdx = html.indexOf('aria-label="Show inspector panel (⌥⌘B)"');

    expect(leftToggleIdx).toBeGreaterThan(-1);
    expect(breadcrumbIdx).toBeGreaterThan(leftToggleIdx);
    expect(exportIdx).toBeGreaterThan(savedIdx);
    expect(rightToggleIdx).toBeGreaterThan(exportIdx);
    expect(html).toContain("disabled");
  });

  it("should label the inspector toggle as Hide when the right panel is visible", () => {
    const html = renderTopBar({ isInspectorVisible: true });
    expect(html).toContain('aria-label="Hide inspector panel (⌥⌘B)"');
  });
});

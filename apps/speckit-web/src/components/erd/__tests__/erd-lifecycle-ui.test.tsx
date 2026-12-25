import { Theme } from "@astryxdesign/core/theme";
import type { CanonicalSchemaDocument, ErdDiagnostic, SubDiagramDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdDiagnosticsPanel } from "../erd-diagnostics-panel";
import { ErdExportDialog } from "../erd-dialogs";
import { executeErdDialogPngExport } from "../erd-page";
import { renderDiagramToSvg } from "../erd-svg-export";

const now = "2026-12-06T00:00:00.000Z";

describe("ERD SVG Export & Diagnostics Panel — US5", () => {
  it("should render deterministic vector SVG containing tables, columns, and Crow's Foot cardinality labels", () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "demo",
      revision: 1,
      namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [],
      enums: [],
      tables: [
        {
          id: "t1",
          namespaceId: "ns_default",
          domainId: null,
          name: "users",
          note: "",
          tags: [],
          columns: [
            {
              id: "c1",
              name: "id",
              dataType: "uuid",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: true,
              pkOrder: 1,
              isNullable: false,
              isUnique: true,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 0,
            },
          ],
          indexes: [],
          constraints: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "t2",
          namespaceId: "ns_default",
          domainId: null,
          name: "orders",
          note: "",
          tags: [],
          columns: [
            {
              id: "c2",
              name: "user_id",
              dataType: "uuid",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: false,
              pkOrder: null,
              isNullable: false,
              isUnique: false,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 0,
            },
          ],
          indexes: [],
          constraints: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      relationships: [
        {
          id: "r1",
          name: "fk_o_u",
          sourceTableId: "t2",
          sourceColumnIds: ["c2"],
          targetTableId: "t1",
          targetColumnIds: ["c1"],
          cardinality: "1:N",
          isIdentifying: false,
          onDelete: "CASCADE",
          onUpdate: "NO ACTION",
          note: "",
          createdAt: now,
          updatedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const diagram: SubDiagramDocument = {
      id: "diag_overview",
      projectId: "demo",
      name: "Overview",
      description: "",
      mode: "all",
      domainIds: [],
      density: "full",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: [
        { tableId: "t1", x: 40, y: 40 },
        { tableId: "t2", x: 380, y: 40 },
      ],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };

    const svg = renderDiagramToSvg(schema, diagram);
    expect(svg).toContain("<svg");
    expect(svg).toContain("users");
    expect(svg).toContain("orders");
    expect(svg).toContain("1:N");
  });

  it("should render categorized Error and Warning badges with Inspect buttons in ErdDiagnosticsPanel", () => {
    const diagnostics: ErdDiagnostic[] = [
      { id: "d1", code: "NULLABLE_PRIMARY_KEY", severity: "error", message: "PK cannot be null", tableId: "t1" },
      { id: "d2", code: "UNINDEXED_FOREIGN_KEY", severity: "warning", message: "Add index on user_id", tableId: "t2" },
    ];
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdDiagnosticsPanel diagnostics={diagnostics} onJumpToTable={vi.fn()} />
      </Theme>,
    );
    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("1 Errors");
    expect(text).toContain("1 Warnings");
    expect(text).toContain("NULLABLE_PRIMARY_KEY");
    expect(text).toContain("UNINDEXED_FOREIGN_KEY");
  });

  it("should render Export PNG (High-Res) alongside Download SVG in ErdExportDialog", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdExportDialog
          isOpen={true}
          onOpenChange={vi.fn()}
          client={null}
          projectId="demo"
          activeDiagramId="diag_overview"
          onExportSvg={vi.fn()}
          onExportPng={vi.fn()}
        />
      </Theme>,
    );
    expect(html).toContain("Download SVG");
    expect(html).toContain("Export PNG (High-Res)");
  });

  it("should prefer live canvas PNG exporter and fall back to schematic export when unavailable", async () => {
    const liveExporterSuccess = vi.fn(async () => true);
    const fallback = vi.fn(async () => {});

    const liveMode = await executeErdDialogPngExport({
      liveExporter: liveExporterSuccess,
      fallbackExport: fallback,
    });
    expect(liveMode).toBe("live");
    expect(liveExporterSuccess).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();

    const liveExporterSkipped = vi.fn(async () => false);
    const fallbackAfterSkip = await executeErdDialogPngExport({
      liveExporter: liveExporterSkipped,
      fallbackExport: fallback,
    });
    expect(fallbackAfterSkip).toBe("fallback");
    expect(fallback).toHaveBeenCalledTimes(1);

    const fallbackWhenUnmounted = await executeErdDialogPngExport({
      liveExporter: null,
      fallbackExport: fallback,
    });
    expect(fallbackWhenUnmounted).toBe("fallback");
    expect(fallback).toHaveBeenCalledTimes(2);

    const liveExporterError = vi.fn(async () => {
      throw new Error("Canvas memory exceeded");
    });
    await expect(
      executeErdDialogPngExport({
        liveExporter: liveExporterError,
        fallbackExport: fallback,
      }),
    ).rejects.toThrow("Canvas memory exceeded");
  });
});

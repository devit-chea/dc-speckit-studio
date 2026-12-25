import { Inject, Injectable } from "@nestjs/common";
import { badRequest, notFound } from "../../common/errors.js";
import { parseDbml } from "./codecs/dbml-parser.js";
import { exportToDrawioXml } from "./codecs/drawio-exporter.js";
import { parseAndValidateErdArchive } from "./codecs/erd-archive-codec.js";
import { exportToDbml, exportToMarkdown, exportToSqlDdl } from "./codecs/schema-exporter.js";
import { projectSchemaDocument, sanitizeScopeSlug } from "./codecs/schema-projection.js";
import { parseSqlDdl } from "./codecs/sql-ddl-parser.js";
import { ErdDiagramService } from "./erd-diagram.service.js";
import { SchemaImpactService } from "./erd-impact.service.js";
import { applySchemaOperationsInMemory } from "./erd-op-engine.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdSnapshotService } from "./erd-snapshot.service.js";
import { SchemaValidatorService } from "./erd-validator.service.js";
import { ErdWorkspaceSyncService } from "./erd-workspace-sync.service.js";
import type {
  BlastRadiusSummary,
  CanonicalSchemaDocument,
  ErdDiagnostic,
  ErdImportPreview,
  ErdSearchHit,
  ErdTable,
  ErdTableNeighborhood,
  SchemaMutationOp,
  SubDiagramSummary,
} from "./erd.types.js";

const AUTO_SLICE_DOMAIN_THRESHOLD = 40;

@Injectable()
export class ErdSchemaService {
  constructor(
    @Inject(ErdRepositoryService) private readonly repo: ErdRepositoryService,
    @Inject(ErdDiagramService) private readonly diagrams: ErdDiagramService,
    @Inject(ErdSnapshotService) private readonly snapshots: ErdSnapshotService,
    @Inject(SchemaValidatorService) private readonly validator: SchemaValidatorService,
    @Inject(SchemaImpactService) private readonly impact: SchemaImpactService,
    @Inject(ErdWorkspaceSyncService) private readonly workspaceSync: ErdWorkspaceSyncService,
  ) {}

  getSchema(projectId: string, opts?: { domainId?: string; namespaceId?: string }): CanonicalSchemaDocument {
    const schema = this.repo.loadCanonicalSchema(projectId);
    if (!opts?.domainId && !opts?.namespaceId) return schema;
    return projectSchemaDocument(schema, {
      domainId: opts.domainId,
      namespaceId: opts.namespaceId,
    });
  }

  search(
    projectId: string,
    opts: { q?: string; domainId?: string; namespaceId?: string; tag?: string; limit?: number },
  ): ErdSearchHit[] {
    return this.repo.searchSchema(projectId, opts);
  }

  getTableNeighborhood(projectId: string, tableIdOrName: string, hops: 1 | 2 = 1): ErdTableNeighborhood {
    const schema = this.repo.loadCanonicalSchema(projectId);
    const root =
      schema.tables.find((t) => t.id === tableIdOrName) ??
      schema.tables.find((t) => t.name.toLowerCase() === tableIdOrName.toLowerCase());
    if (!root) {
      throw notFound("table_not_found", `Table '${tableIdOrName}' not found in project '${projectId}'`);
    }

    const visited = new Set<string>([root.id]);
    let frontier = new Set<string>([root.id]);
    const collectedRelIds = new Set<string>();

    for (let step = 0; step < hops; step++) {
      const next = new Set<string>();
      for (const rel of schema.relationships) {
        if (frontier.has(rel.sourceTableId) || frontier.has(rel.targetTableId)) {
          collectedRelIds.add(rel.id);
          if (!visited.has(rel.sourceTableId)) {
            visited.add(rel.sourceTableId);
            next.add(rel.sourceTableId);
          }
          if (!visited.has(rel.targetTableId)) {
            visited.add(rel.targetTableId);
            next.add(rel.targetTableId);
          }
        }
      }
      frontier = next;
    }

    const neighborTables: ErdTable[] = schema.tables.filter((t) => t.id !== root.id && visited.has(t.id));
    const relationships = schema.relationships.filter((r) => collectedRelIds.has(r.id));
    return { table: root, hops, neighborTables, relationships };
  }

  getDiagnostics(projectId: string): {
    revision: number;
    diagnostics: ErdDiagnostic[];
    summary: { errors: number; warnings: number };
  } {
    const schema = this.repo.loadCanonicalSchema(projectId);
    const diagnostics = this.validator.validate(schema);
    return {
      revision: schema.revision,
      diagnostics,
      summary: {
        errors: diagnostics.filter((d) => d.severity === "error").length,
        warnings: diagnostics.filter((d) => d.severity === "warning").length,
      },
    };
  }

  previewImpact(projectId: string, operations: SchemaMutationOp[]): BlastRadiusSummary {
    const schema = this.repo.loadCanonicalSchema(projectId);
    const diagrams = this.diagrams.list(projectId).map((d) => this.diagrams.get(projectId, d.id));
    return this.impact.computeBlastRadius(schema, diagrams, operations);
  }

  async applyBatch(
    projectId: string,
    input: { expectedRevision: number; operations: SchemaMutationOp[]; confirm?: boolean },
  ): Promise<{
    revision: number;
    schema: CanonicalSchemaDocument;
    diagrams: SubDiagramSummary[];
    diagnostics: ErdDiagnostic[];
    inverseOperations: SchemaMutationOp[];
  }> {
    const baseSchema = this.repo.loadCanonicalSchema(projectId);
    const allDiagrams = this.diagrams.list(projectId).map((d) => this.diagrams.get(projectId, d.id));
    const blast = this.impact.computeBlastRadius(baseSchema, allDiagrams, input.operations);

    if (blast.destructiveCount > 0 && !input.confirm) {
      throw badRequest(
        "confirmation_required",
        `This batch contains ${blast.destructiveCount} destructive operation(s). Confirm with confirm: true.`,
        { blastRadius: blast },
      );
    }

    const applied = applySchemaOperationsInMemory(baseSchema, input.operations);
    if (applied.operationErrors.length > 0) {
      throw badRequest("invalid_operation", applied.operationErrors[0]!.message, {
        errors: applied.operationErrors,
      });
    }

    const savedSchema = this.repo.saveCanonicalSchema(projectId, applied.nextSchema, input.expectedRevision);

    // Place newly added tables on overview diagrams & process any diagram ops
    this.diagrams.placeNewTablesOnAllDiagrams(projectId, applied.addedTableIds);
    for (const dop of applied.diagramOperations) {
      if (dop.op === "create_sub_diagram") {
        this.diagrams.create(projectId, {
          name: dop.name,
          mode: dop.mode,
          domainIds: dop.domainIds,
          tableIds: dop.tableIds,
        });
      } else if (dop.op === "update_sub_diagram") {
        const existingDiag = this.diagrams.get(projectId, dop.id);
        let nextNodes = [...existingDiag.nodes];
        if (dop.removeTableIds && dop.removeTableIds.length > 0) {
          const rm = new Set(dop.removeTableIds);
          nextNodes = nextNodes.filter((n) => !rm.has(n.tableId));
        }
        if (dop.addTableIds && dop.addTableIds.length > 0) {
          const present = new Set(nextNodes.map((n) => n.tableId));
          for (const tid of dop.addTableIds) {
            if (!present.has(tid)) {
              const idx = nextNodes.length;
              nextNodes.push({ tableId: tid, x: (idx % 4) * 320 + 60, y: Math.floor(idx / 4) * 260 + 60 });
              present.add(tid);
            }
          }
        }
        this.diagrams.save(projectId, dop.id, {
          ...(dop.name ? { name: dop.name } : {}),
          ...(dop.domainIds ? { domainIds: dop.domainIds } : {}),
          nodes: nextNodes,
        });
      }
    }

    const project = this.repo.getProjectSummary(projectId);
    await this.workspaceSync.syncWorkspace(project, savedSchema);

    return {
      revision: savedSchema.revision,
      schema: savedSchema,
      diagrams: this.diagrams.list(projectId),
      diagnostics: this.validator.validate(savedSchema),
      inverseOperations: applied.inverseOperations,
    };
  }

  private parseImportContent(
    format: "dbml" | "sql" | "json",
    content: string,
    projectId: string,
  ): { schema: CanonicalSchemaDocument; warnings: string[] } {
    if (format === "dbml") return parseDbml(content, projectId);
    if (format === "sql") return parseSqlDdl(content, projectId);
    const parsedArchive = parseAndValidateErdArchive(content);
    if (!parsedArchive.valid || !parsedArchive.archive) {
      throw badRequest(
        parsedArchive.errors[0]?.code ?? "invalid_json_schema",
        parsedArchive.errors[0]?.message ?? "Invalid JSON schema",
        { errors: parsedArchive.errors },
      );
    }
    return {
      schema: { ...parsedArchive.archive.schema, projectId },
      warnings: parsedArchive.warnings,
    };
  }

  previewImport(
    projectId: string,
    input: { format: "dbml" | "sql" | "json"; mode: "merge" | "replace"; content: string },
  ): ErdImportPreview {
    const existing = this.repo.loadCanonicalSchema(projectId);
    const parsed = this.parseImportContent(input.format, input.content, projectId);
    const existingNames = new Set(existing.tables.map((t) => t.name.toLowerCase()));
    const conflicts =
      input.mode === "merge"
        ? parsed.schema.tables
            .filter((t) => existingNames.has(t.name.toLowerCase()))
            .map((t) => `Table "${t.name}" already exists`)
        : [];

    return {
      format: input.format,
      mode: input.mode,
      summary: {
        namespaces: parsed.schema.namespaces.length,
        domains: parsed.schema.domains.length,
        enums: parsed.schema.enums.length,
        tables: parsed.schema.tables.length,
        columns: parsed.schema.tables.reduce((sum, t) => sum + t.columns.length, 0),
        relationships: parsed.schema.relationships.length,
        indexes: parsed.schema.tables.reduce((sum, t) => sum + t.indexes.length, 0),
      },
      conflicts,
      warnings: parsed.warnings,
      autoSliceDomains: parsed.schema.tables.length > AUTO_SLICE_DOMAIN_THRESHOLD && parsed.schema.domains.length > 0,
    };
  }

  async applyImport(
    projectId: string,
    input: {
      format: "dbml" | "sql" | "json";
      mode: "merge" | "replace";
      content: string;
      expectedRevision: number;
      confirm?: boolean;
    },
  ): Promise<{
    revision: number;
    schema: CanonicalSchemaDocument;
    diagrams: SubDiagramSummary[];
    warnings: string[];
  }> {
    const existing = this.repo.loadCanonicalSchema(projectId);
    if (input.mode === "replace" && existing.tables.length > 0 && !input.confirm) {
      throw badRequest("confirmation_required", "Replace import overwrites existing tables. Pass confirm: true.");
    }

    const parsed = this.parseImportContent(input.format, input.content, projectId);
    this.snapshots.create(projectId, { name: `Pre-import (${input.format.toUpperCase()})`, source: "pre_import" });

    let nextSchema: CanonicalSchemaDocument;
    let addedTableIds: string[];

    if (input.mode === "replace") {
      nextSchema = { ...parsed.schema, projectId };
      addedTableIds = nextSchema.tables.map((t) => t.id);
    } else {
      const merged = structuredClone(existing);
      const nsMap = new Map<string, string>();
      for (const ns of parsed.schema.namespaces) {
        const match = merged.namespaces.find((n) => n.name.toLowerCase() === ns.name.toLowerCase());
        if (match) nsMap.set(ns.id, match.id);
        else {
          merged.namespaces.push(ns);
          nsMap.set(ns.id, ns.id);
        }
      }
      const domMap = new Map<string, string>();
      for (const dom of parsed.schema.domains) {
        const match = merged.domains.find((d) => d.name.toLowerCase() === dom.name.toLowerCase());
        if (match) domMap.set(dom.id, match.id);
        else {
          merged.domains.push(dom);
          domMap.set(dom.id, dom.id);
        }
      }
      const existingNames = new Set(merged.tables.map((t) => t.name.toLowerCase()));
      const keptTables = parsed.schema.tables
        .filter((t) => !existingNames.has(t.name.toLowerCase()))
        .map((t) => ({
          ...t,
          namespaceId: nsMap.get(t.namespaceId) ?? merged.namespaces[0]!.id,
          domainId: t.domainId ? (domMap.get(t.domainId) ?? null) : null,
        }));
      merged.tables.push(...keptTables);
      addedTableIds = keptTables.map((t) => t.id);

      const allTableIds = new Set(merged.tables.map((t) => t.id));
      for (const r of parsed.schema.relationships) {
        if (allTableIds.has(r.sourceTableId) && allTableIds.has(r.targetTableId)) {
          merged.relationships.push(r);
        }
      }
      for (const en of parsed.schema.enums) {
        if (!merged.enums.some((e) => e.name.toLowerCase() === en.name.toLowerCase())) {
          merged.enums.push({ ...en, namespaceId: nsMap.get(en.namespaceId) ?? merged.namespaces[0]!.id });
        }
      }
      nextSchema = merged;
    }

    const saved = this.repo.saveCanonicalSchema(projectId, nextSchema, input.expectedRevision);
    this.diagrams.placeNewTablesOnAllDiagrams(projectId, addedTableIds);

    const project = this.repo.getProjectSummary(projectId);
    await this.workspaceSync.syncWorkspace(project, saved);

    return {
      revision: saved.revision,
      schema: saved,
      diagrams: this.diagrams.list(projectId),
      warnings: parsed.warnings,
    };
  }

  exportSchema(
    projectId: string,
    opts: { format: "sql" | "dbml" | "markdown" | "json" | "drawio"; domainId?: string; diagramId?: string },
  ) {
    const project = this.repo.getProjectSummary(projectId);
    const fullSchema = this.repo.loadCanonicalSchema(projectId);
    const requestedDiagram = opts.diagramId ? this.diagrams.get(projectId, opts.diagramId) : null;
    const schema = projectSchemaDocument(fullSchema, {
      diagram: requestedDiagram,
      domainId: opts.domainId,
    });

    const isSubsetDiagram = Boolean(requestedDiagram && requestedDiagram.mode !== "all");
    const targetDomain = opts.domainId ? fullSchema.domains.find((d) => d.id === opts.domainId) : undefined;
    const scopeSlug = isSubsetDiagram && requestedDiagram
      ? sanitizeScopeSlug(requestedDiagram.name, requestedDiagram.id)
      : opts.domainId
        ? sanitizeScopeSlug(targetDomain?.name ?? "", opts.domainId)
        : null;
    const baseFilename = scopeSlug ? `${project.id}-${scopeSlug}` : project.id;

    if (opts.format === "drawio") {
      const diagram =
        requestedDiagram ??
        (() => {
          const first = this.diagrams.list(projectId)[0];
          return first ? this.diagrams.get(projectId, first.id) : undefined;
        })();
      const drawioDiagram =
        diagram && opts.domainId
          ? {
              ...diagram,
              nodes: diagram.nodes.filter((n) => schema.tables.some((t) => t.id === n.tableId)),
            }
          : diagram;
      const drawioFilename = scopeSlug
        ? `${project.id}-${scopeSlug}.drawio`
        : diagram
          ? `${project.id}-${diagram.id}.drawio`
          : `${project.id}.drawio`;
      return {
        filename: drawioFilename,
        mimeType: "application/xml",
        content: exportToDrawioXml(schema, drawioDiagram?.name ?? project.name, drawioDiagram),
      };
    }
    if (opts.format === "sql") {
      return { filename: `${baseFilename}.sql`, mimeType: "application/sql", content: exportToSqlDdl(schema) };
    }
    if (opts.format === "dbml") {
      return { filename: `${baseFilename}.dbml`, mimeType: "text/plain", content: exportToDbml(schema) };
    }
    if (opts.format === "markdown") {
      return {
        filename: `${baseFilename}.md`,
        mimeType: "text/markdown",
        content: exportToMarkdown(schema, project.name),
      };
    }
    return {
      filename: `${baseFilename}.schema.json`,
      mimeType: "application/json",
      content: JSON.stringify(schema, null, 2),
    };
  }
}

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import type { ErdConfig } from "../../common/config.js";
import { ERD_CONFIG } from "../../common/tokens.js";
import type { CanonicalSchemaDocument, ErdProjectSummary } from "./erd.types.js";
import { SchemaValidatorService } from "./erd-validator.service.js";

/**
 * Synchronizes lightweight derived scratch files (`catalog-summary.json`, `domains/*.json`, `README.md`)
 * into `<stateDir>/workspaces/<projectId>` so ACP agent harnesses spawned with `cwd` pointing there
 * have instant read-only project context without ever treating files as canonical state.
 */
@Injectable()
export class ErdWorkspaceSyncService {
  constructor(
    @Inject(ERD_CONFIG) private readonly config: ErdConfig,
    @Inject(SchemaValidatorService) private readonly validator: SchemaValidatorService,
  ) {}

  resolveWorkspaceDir(projectId: string): string {
    const base = this.config.stateDir ?? path.join(os.tmpdir(), "speckit-erd-mem-workspaces");
    return path.join(base, "workspaces", projectId);
  }

  async syncWorkspace(project: ErdProjectSummary, schema: CanonicalSchemaDocument): Promise<void> {
    if (!this.config.stateDir) return; // Skip disk writes in in-memory test mode
    const dir = this.resolveWorkspaceDir(project.id);
    const domainsDir = path.join(dir, "domains");
    await fs.mkdir(domainsDir, { recursive: true, mode: 0o700 });

    const diagnostics = this.validator.validate(schema);
    const summary = {
      projectId: project.id,
      name: project.name,
      revision: schema.revision,
      tableCount: schema.tables.length,
      relationshipCount: schema.relationships.length,
      namespaces: schema.namespaces.map((n) => ({ id: n.id, name: n.name })),
      domains: schema.domains.map((d) => ({
        id: d.id,
        name: d.name,
        colorToken: d.colorToken,
        tables: schema.tables.filter((t) => t.domainId === d.id).map((t) => t.name),
      })),
      diagnosticsSummary: {
        errors: diagnostics.filter((d) => d.severity === "error").length,
        warnings: diagnostics.filter((d) => d.severity === "warning").length,
      },
    };

    await fs.writeFile(path.join(dir, "catalog-summary.json"), JSON.stringify(summary, null, 2), { mode: 0o600 });

    for (const dom of schema.domains) {
      const domTables = schema.tables.filter((t) => t.domainId === dom.id);
      const safeName = dom.id.replace(/[^a-zA-Z0-9._-]/g, "_");
      await fs.writeFile(
        path.join(domainsDir, `${safeName}.json`),
        JSON.stringify({ domain: dom, tables: domTables }, null, 2),
        { mode: 0o600 },
      );
    }
  }

  async removeWorkspace(projectId: string): Promise<void> {
    if (!this.config.stateDir) return;
    await fs.rm(this.resolveWorkspaceDir(projectId), { recursive: true, force: true });
  }
}

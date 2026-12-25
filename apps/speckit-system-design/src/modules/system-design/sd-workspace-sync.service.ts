import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import type { SystemDesignConfig } from "../../common/config.js";
import { SD_CONFIG } from "../../common/tokens.js";
import { SdValidatorService } from "./sd-validator.service.js";
import type { CanonicalSystemDesignDocument, SdProjectSummary } from "./sd.types.js";

async function writeAtomicFile(filePath: string, content: string): Promise<void> {
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tmpPath, content, { mode: 0o600 });
  await fs.rename(tmpPath, filePath);
  await fs.chmod(filePath, 0o600);
}

/**
 * Synchronizes lightweight derived read-only scratch context files into
 * `<stateDir>/workspaces/<projectId>` with 0700/0600 permissions so ACP harnesses
 * spawned in that workspace have instant read-only architecture context.
 */
@Injectable()
export class SdWorkspaceSyncService {
  constructor(
    @Inject(SD_CONFIG) private readonly config: SystemDesignConfig,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
  ) {}

  resolveWorkspaceDir(projectId: string): string {
    const base = this.config.stateDir ?? path.join(os.tmpdir(), "speckit-system-design-mem-workspaces");
    return path.join(base, "workspaces", projectId);
  }

  async syncWorkspace(project: SdProjectSummary, doc: CanonicalSystemDesignDocument): Promise<void> {
    if (!this.config.stateDir) return;
    const dir = this.resolveWorkspaceDir(project.id);
    const viewsDir = path.join(dir, "views");
    await fs.mkdir(viewsDir, { recursive: true, mode: 0o700 });
    await fs.chmod(dir, 0o700);
    await fs.chmod(viewsDir, 0o700);

    const validated = this.validator.validateWithWaivers(doc);
    const summary = {
      projectId: project.id,
      name: project.name,
      profiles: doc.profiles ?? [],
      revision: doc.revision,
      boundedContexts: doc.boundedContexts.map((b) => ({ key: b.key, name: b.name, owner: b.owner })),
      trustBoundaries: doc.trustBoundaries.map((t) => ({ key: t.key, name: t.name, securityTier: t.securityTier })),
      elementCount: doc.elements.length,
      relationshipCount: doc.relationships.length,
      flowCount: doc.runtimeFlows.length,
      nfrCount: doc.nfrs.length,
      capacityEstimateCount: doc.capacityEstimates.length,
      adrCount: doc.adrs.length,
      waivedDiagnosticCount: validated.waivedDiagnostics.length,
      diagnosticsSummary: validated.summary,
    };

    await writeAtomicFile(path.join(dir, "architecture-summary.json"), JSON.stringify(summary, null, 2));
    await writeAtomicFile(
      path.join(dir, "governance.json"),
      JSON.stringify(
        {
          nfrs: doc.nfrs,
          capacityEstimates: doc.capacityEstimates,
          adrs: doc.adrs,
          diagnosticWaivers: doc.diagnosticWaivers ?? [],
        },
        null,
        2,
      ),
    );

    for (const view of doc.views) {
      const safeName = view.key.replace(/[^a-zA-Z0-9._-]/g, "_");
      await writeAtomicFile(
        path.join(viewsDir, `${safeName}.json`),
        JSON.stringify({ id: view.id, key: view.key, name: view.name, viewType: view.viewType, nodeCount: view.nodes.length }, null, 2),
      );
    }
  }

  async removeWorkspace(projectId: string): Promise<void> {
    if (!this.config.stateDir) return;
    await fs.rm(this.resolveWorkspaceDir(projectId), { recursive: true, force: true });
  }
}

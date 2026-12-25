import fs from "node:fs";
import { Inject, Injectable, Logger, Optional, type OnApplicationBootstrap } from "@nestjs/common";
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { APP_CONFIG_KEY, type Config } from "./config.js";
import { SBX_CLI, STANDALONE_BOOT } from "./tokens.js";
import { sweepOrphanJobSandboxes } from "../modules/verify/sandbox-executor.js";

/**
 * Standalone server boot housekeeping executed via NestJS `OnApplicationBootstrap`:
 * warns on missing configured project roots and runs a non-blocking orphan sandbox sweep.
 */
@Injectable()
export class StartupLifecycleService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StartupLifecycleService.name);

  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(STANDALONE_BOOT) private readonly standaloneBoot: boolean,
    @Optional() @Inject(SBX_CLI) private readonly sbxCli?: SbxCli,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.standaloneBoot) return;

    for (const root of this.config.roots) {
      if (!fs.existsSync(root)) {
        this.logger.warn(`Configured root does not exist: ${root}`);
      }
    }

    const sbx = this.sbxCli ?? new SbxCli();
    void sweepOrphanJobSandboxes(sbx).then((removed) => {
      if (removed.length > 0) {
        this.logger.log(`Removed orphaned sandbox job containers: ${removed.join(", ")}`);
      }
    });
  }
}

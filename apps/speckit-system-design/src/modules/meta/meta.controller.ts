import { Controller, Get, Inject } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Public } from "../../common/auth.guard.js";
import type { SystemDesignConfig } from "../../common/config.js";
import { SD_CONFIG, SD_DATABASE, SD_VERSION } from "../../common/tokens.js";
import type { SdDatabase } from "../../db/database.js";
import { sdConversations, sdProjects } from "../../db/schema.js";

@Controller()
export class MetaController {
  constructor(
    @Inject(SD_CONFIG) private readonly config: SystemDesignConfig,
    @Inject(SD_DATABASE) private readonly database: SdDatabase,
  ) {}

  @Public()
  @Get("healthz")
  healthz() {
    return {
      ok: true as const,
      service: "speckit-system-design",
      version: SD_VERSION,
      dbLocation: this.database.location,
    };
  }

  @Get("v1/system-design/info")
  info() {
    const projectRow = this.database.db
      .select({ count: sql<number>`count(*)` })
      .from(sdProjects)
      .get();
    const convRow = this.database.db
      .select({ count: sql<number>`count(*)` })
      .from(sdConversations)
      .get();

    return {
      ok: true as const,
      service: "speckit-system-design",
      version: SD_VERSION,
      readonly: this.config.readonly,
      projectCount: Number(projectRow?.count ?? 0),
      conversationCount: Number(convRow?.count ?? 0),
    };
  }
}

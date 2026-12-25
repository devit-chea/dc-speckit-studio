import { Controller, Get, Inject } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Public } from "../../common/auth.guard.js";
import type { ErdConfig } from "../../common/config.js";
import { ERD_CONFIG, ERD_DATABASE, ERD_VERSION } from "../../common/tokens.js";
import type { ErdDatabase } from "../../db/database.js";
import { erdConversations, erdProjects } from "../../db/schema.js";

@Controller()
export class HealthController {
  constructor(
    @Inject(ERD_CONFIG) private readonly config: ErdConfig,
    @Inject(ERD_DATABASE) private readonly database: ErdDatabase,
  ) {}

  @Public()
  @Get("healthz")
  healthz() {
    return {
      ok: true as const,
      service: "speckit-erd",
      version: ERD_VERSION,
      dbLocation: this.database.location,
    };
  }

  @Get("v1/erd/info")
  info() {
    const projectRow = this.database.db
      .select({ count: sql<number>`count(*)` })
      .from(erdProjects)
      .get();
    const convRow = this.database.db
      .select({ count: sql<number>`count(*)` })
      .from(erdConversations)
      .get();

    return {
      ok: true as const,
      service: "speckit-erd",
      version: ERD_VERSION,
      readonly: this.config.readonly,
      projectCount: Number(projectRow?.count ?? 0),
      conversationCount: Number(convRow?.count ?? 0),
    };
  }
}

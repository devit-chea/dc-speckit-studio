import path from "node:path";
import { Controller, Get, Inject, Optional } from "@nestjs/common";
import { CurrentUser } from "@nestjs/authentication";
import { COMMANDS } from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { SPECIFY_VERSION } from "../../common/tokens.js";
import type { ApiKeyIdentity } from "../../common/types.js";
import { VERSION } from "../../common/version.js";
import { buildOpenApi } from "./openapi.js";

@Controller("v1")
export class MetaController {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Optional() @Inject(SPECIFY_VERSION) private readonly specifyVersion?: string,
  ) {}

  @Get("server")
  getServerInfo(@CurrentUser() auth: ApiKeyIdentity) {
    return {
      ok: true,
      version: VERSION,
      specifyVersion: this.specifyVersion ?? null,
      readonly: this.config.readonly,
      allowTrust: this.config.allowTrust,
      roots: this.config.roots.map((r, index) => ({ index, name: path.basename(r), path: r })),
      persistentState: Boolean(this.config.stateDir),
      telemetryLog: Boolean(this.config.telemetryLog),
      rateLimitPerMin: this.config.rateLimit,
      auth,
    };
  }

  @Get("openapi.json")
  getOpenApi() {
    return buildOpenApi(VERSION);
  }

  @Get("commands")
  getCommands() {
    return {
      ok: true,
      readonly: this.config.readonly,
      commands: COMMANDS.map((c) => ({
        id: c.id,
        method: c.method,
        path: (c.scope === "project" ? "/v1/projects/{projectId}" : "/v1") + c.route.replace(/:([A-Za-z_]+)/g, "{$1}"),
        cli: `specify ${c.cli.join(" ")}`,
        risk: c.risk,
        long: !!c.long,
        summary: c.summary,
      })),
    };
  }
}

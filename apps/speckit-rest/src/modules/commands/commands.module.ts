import { Inject, Logger, Module, type OnModuleInit } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { COMMANDS } from "@speckit-studio/specify-cli";
import { formatErrorResponse } from "../../common/errors.js";
import { RequestSecurityService } from "../auth/request-security.service.js";
import { ProjectsModule } from "../projects/projects.module.js";
import { CommandExecutorService } from "./command-executor.service.js";

type AdapterVerb = "get" | "post" | "put" | "patch" | "delete";

@Module({
  imports: [ProjectsModule],
  providers: [CommandExecutorService],
})
export class CommandsModule implements OnModuleInit {
  private readonly logger = new Logger(CommandsModule.name);

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(RequestSecurityService) private readonly requestSecurity: RequestSecurityService,
    @Inject(CommandExecutorService) private readonly executor: CommandExecutorService,
  ) {}

  onModuleInit(): void {
    const adapter = this.adapterHost.httpAdapter;
    if (!adapter) return;

    for (const spec of COMMANDS) {
      const url = (spec.scope === "project" ? "/v1/projects/:projectId" : "/v1") + spec.route;
      const verb = spec.method.toLowerCase() as AdapterVerb;

      adapter[verb](url, async (req: unknown, res: unknown) => {
        try {
          const actor = await this.requestSecurity.enforce(req, res);
          const request = req as {
            params?: Record<string, string>;
            query?: Record<string, unknown>;
            body?: unknown;
          };
          const result = await this.executor.execute(spec, {
            actor,
            params: request.params ?? {},
            query: request.query ?? {},
            body: request.body,
          });
          if (result.headers) {
            for (const [name, value] of Object.entries(result.headers)) {
              adapter.setHeader(res, name, value);
            }
          }
          return adapter.reply(res, result.body, result.status);
        } catch (err) {
          const formatted = formatErrorResponse(err);
          if (formatted.shouldLog) {
            this.logger.error(err);
          }
          return adapter.reply(res, formatted.body, formatted.status);
        }
      });
    }
  }
}

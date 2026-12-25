import path from "node:path";
import { Module } from "@nestjs/common";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { PROJECTS_OVERRIDE } from "../../common/tokens.js";
import { ProjectRegistry } from "./project-registry.service.js";
import { ProjectSettingsController } from "./project-settings.controller.js";
import { ProjectsController } from "./projects.controller.js";

@Module({
  controllers: [ProjectsController, ProjectSettingsController],
  providers: [
    {
      provide: ProjectRegistry,
      useFactory: (config: Config, override?: ProjectRegistry) =>
        override ??
        new ProjectRegistry(
          config.roots,
          config.stateDir ? path.join(config.stateDir, "projects.json") : undefined,
        ),
      inject: [APP_CONFIG_KEY, PROJECTS_OVERRIDE],
    },
  ],
  exports: [ProjectRegistry],
})
export class ProjectsModule {}

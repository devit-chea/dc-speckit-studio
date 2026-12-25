import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { SddModule } from "../sdd/sdd.module.js";
import { AssessmentsController } from "./assessments.controller.js";
import { BugsController } from "./bugs.controller.js";
import { ProjectConfigController } from "./project-config.controller.js";
import { WorkspacesService } from "./workspaces.service.js";

@Module({
  imports: [ProjectsModule, SddModule],
  controllers: [BugsController, AssessmentsController, ProjectConfigController],
  providers: [WorkspacesService],
})
export class WorkspacesModule {}

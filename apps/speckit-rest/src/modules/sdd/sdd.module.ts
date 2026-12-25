import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { SddCommandsService } from "./sdd-commands.service.js";
import { SddFilesService } from "./sdd-files.service.js";
import { SddSessionsService } from "./sdd-sessions.service.js";
import { SddController } from "./sdd.controller.js";

@Module({
  imports: [ProjectsModule],
  controllers: [SddController],
  providers: [SddFilesService, SddCommandsService, SddSessionsService],
  exports: [SddCommandsService],
})
export class SddModule {}

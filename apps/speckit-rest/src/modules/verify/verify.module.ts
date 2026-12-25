import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { VerifyController } from "./verify.controller.js";
import { VerifyService } from "./verify.service.js";

@Module({
  imports: [ProjectsModule],
  controllers: [VerifyController],
  providers: [VerifyService],
})
export class VerifyModule {}

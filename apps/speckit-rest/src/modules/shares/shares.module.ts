import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { FeatureSharesController } from "./feature-shares.controller.js";
import { SharedAccessController } from "./shared-access.controller.js";
import { SharesService } from "./shares.service.js";

@Module({
  imports: [ProjectsModule],
  controllers: [FeatureSharesController, SharedAccessController],
  providers: [SharesService],
  exports: [SharesService],
})
export class SharesModule {}

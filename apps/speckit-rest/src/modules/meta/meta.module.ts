import { Module } from "@nestjs/common";
import { DocsService } from "./docs.service.js";
import { HealthController } from "./health.controller.js";
import { MetaController } from "./meta.controller.js";

@Module({
  controllers: [HealthController, MetaController],
  providers: [DocsService],
})
export class MetaModule {}

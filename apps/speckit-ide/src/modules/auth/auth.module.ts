import { Module } from "@nestjs/common";
import { IdeAuthGuard } from "./auth.guard.js";
import { OriginGuard } from "./origin.guard.js";

@Module({
  providers: [IdeAuthGuard, OriginGuard],
  exports: [IdeAuthGuard, OriginGuard],
})
export class AuthModule {}

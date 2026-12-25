import { Body, Controller, Get, Inject, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";
import { Mutating } from "../auth/auth.decorators.js";
import { VerifyService } from "./verify.service.js";

const runVerifySchema = optionalBodyObject({
  sync: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]).optional(),
});
type RunVerifyDto = z.infer<typeof runVerifySchema>;

@Controller("v1/projects/:projectId/verify")
export class VerifyController {
  constructor(@Inject(VerifyService) private readonly verify: VerifyService) {}

  @Get("targets")
  listTargets(@Param("projectId") projectId: string) {
    return this.verify.listTargets(projectId);
  }

  @Post(":target")
  @Mutating()
  runTarget(
    @Param("projectId") projectId: string,
    @Param("target") target: string,
    @Body({ schema: runVerifySchema }) body: RunVerifyDto,
  ) {
    return this.verify.runTarget(projectId, target, body);
  }
}

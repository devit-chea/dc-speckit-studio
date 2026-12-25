import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Public } from "../../common/auth.guard.js";
import { parseOrThrow } from "./sd.schemas.js";
import { unlockSdShareSchema } from "./sd-shares.schemas.js";
import { SdSharesService } from "./sd-shares.service.js";

function extractClientIp(req: FastifyRequest): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim().length > 0) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.ip || "unknown";
}

@Public()
@Controller("v1/system-design/shared")
export class SdSharedAccessController {
  constructor(@Inject(SdSharesService) private readonly shares: SdSharesService) {}

  @Get(":token")
  getSharedCanvas(
    @Param("token") rawToken: string,
    @Headers("x-sd-share-session") rawSession: string | undefined,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.shares.getSharedCanvas(rawToken, rawSession, extractClientIp(req), (seconds) => {
      reply.header("Retry-After", String(seconds));
    });
  }

  @Post(":token/unlock")
  @HttpCode(200)
  async unlock(
    @Param("token") rawToken: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = parseOrThrow(unlockSdShareSchema, body ?? {});
    return this.shares.unlockShare(rawToken, input.password, extractClientIp(req), (seconds) => {
      reply.header("Retry-After", String(seconds));
    });
  }
}

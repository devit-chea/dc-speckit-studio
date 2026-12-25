import { Controller, Get, Headers, Inject, Param, Req, Res } from "@nestjs/common";
import { Public } from "@nestjs/authentication";
import { SharesService } from "./shares.service.js";

interface RequestWithIp {
  ip?: string;
  socket?: { remoteAddress?: string };
}

function extractClientIp(req: RequestWithIp): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function normalizeShareHeader(header: string | string[] | undefined): string | undefined {
  if (typeof header === "string") return header.trim() || undefined;
  return undefined;
}

@Controller("v1/shared")
@Public()
export class SharedAccessController {
  constructor(@Inject(SharesService) private readonly shares: SharesService) {}

  @Get("feature")
  async getSharedFeature(
    @Headers("x-share-token") rawHeader: string | string[] | undefined,
    @Req() req: RequestWithIp,
    @Res({ passthrough: true }) res: unknown,
  ) {
    await this.shares.enforcePublicRateLimit(extractClientIp(req), res);
    return this.shares.getSharedFeature(normalizeShareHeader(rawHeader));
  }

  @Get("feature/files/*")
  async readSharedFeatureFile(
    @Headers("x-share-token") rawHeader: string | string[] | undefined,
    @Param("*") filePath: string,
    @Req() req: RequestWithIp,
    @Res({ passthrough: true }) res: unknown,
  ) {
    await this.shares.enforcePublicRateLimit(extractClientIp(req), res);
    return this.shares.readSharedFeatureFile(normalizeShareHeader(rawHeader), filePath);
  }
}

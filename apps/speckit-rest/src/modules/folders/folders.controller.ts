import { Body, Controller, Get, HttpCode, Inject, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";
import { Mutating } from "../auth/auth.decorators.js";
import { FoldersService } from "./folders.service.js";

const pickFolderSchema = optionalBodyObject({
  startPath: z.string({ error: '"startPath" must be a string' }).optional(),
});
type PickFolderDto = z.infer<typeof pickFolderSchema>;

@Controller("v1/folders")
@Mutating()
export class FoldersController {
  constructor(@Inject(FoldersService) private readonly folders: FoldersService) {}

  @Get()
  async list(@Query("path") rawPath?: string) {
    const res = await this.folders.list(rawPath);
    return { ok: true, ...res };
  }

  @Post("pick")
  @HttpCode(200)
  async pick(@Body({ schema: pickFolderSchema }) body: PickFolderDto) {
    const picked = await this.folders.pick(body.startPath);
    return { ok: true, path: picked };
  }
}

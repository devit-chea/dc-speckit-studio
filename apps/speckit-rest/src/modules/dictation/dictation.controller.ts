import { Body, Controller, Get, HttpCode, Inject, Param, Post, Sse, type MessageEvent } from "@nestjs/common";
import type { Observable } from "rxjs";
import { z } from "zod";
import { Mutating } from "../auth/auth.decorators.js";
import { DictationService } from "./dictation.service.js";

const selectModelSchema = z.object({
  model: z
    .string({ error: '"model" must be a string' })
    .trim()
    .min(1, '"model" is required')
    .max(128, '"model" is too long')
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, '"model" contains unsupported characters'),
});
type SelectModelDto = z.infer<typeof selectModelSchema>;

@Controller("v1/dictation")
export class DictationController {
  constructor(@Inject(DictationService) private readonly dictation: DictationService) {}

  @Get("capabilities")
  capabilities() {
    return this.dictation.getCapabilities();
  }

  @Get("models")
  models() {
    return this.dictation.getModels();
  }

  @Post("model")
  @HttpCode(200)
  @Mutating()
  selectModel(@Body({ schema: selectModelSchema }) body: SelectModelDto) {
    return this.dictation.selectModel(body.model);
  }

  @Post("sessions")
  @HttpCode(201)
  @Mutating()
  start() {
    return this.dictation.startSession();
  }

  @Sse("sessions/:id/events")
  events(@Param("id") id: string): Observable<MessageEvent> {
    return this.dictation.openEvents(id);
  }

  @Post("sessions/:id/stop")
  @HttpCode(202)
  @Mutating()
  stop(@Param("id") id: string) {
    return this.dictation.stopSession(id);
  }

  @Post("sessions/:id/cancel")
  @HttpCode(200)
  @Mutating()
  async cancel(@Param("id") id: string) {
    return this.dictation.cancelSession(id);
  }
}

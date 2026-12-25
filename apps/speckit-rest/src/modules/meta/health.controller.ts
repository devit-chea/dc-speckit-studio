import { Controller, Get } from "@nestjs/common";
import { Public } from "@nestjs/authentication";

@Controller("healthz")
export class HealthController {
  @Get()
  @Public()
  healthz() {
    return { ok: true };
  }
}

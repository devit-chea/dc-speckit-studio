import { Controller, Get } from "@nestjs/common";
import { isBinaryAvailable } from "../../common/exec.js";
import { IDE_VERSION } from "../../common/tokens.js";
import { Public } from "../auth/auth.guard.js";

@Controller()
export class MetaController {
  private capabilitiesPromise: Promise<{ git: boolean; rg: boolean }> | null = null;

  private getCapabilities(): Promise<{ git: boolean; rg: boolean }> {
    if (!this.capabilitiesPromise) {
      this.capabilitiesPromise = Promise.all([isBinaryAvailable("git"), isBinaryAvailable("rg")]).then(
        ([git, rg]) => ({ git, rg }),
      );
    }
    return this.capabilitiesPromise;
  }

  @Get("healthz")
  @Public()
  async healthz() {
    const capabilities = await this.getCapabilities();
    return {
      ok: true,
      service: "speckit-ide",
      version: IDE_VERSION,
      readonly: true,
      capabilities,
    };
  }
}

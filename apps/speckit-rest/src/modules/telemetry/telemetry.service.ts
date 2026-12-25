import fs from "node:fs";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { TelemetryContext } from "./telemetry-context.service.js";
import type { TelemetryEntry, TelemetryMetadata } from "./telemetry.types.js";

/**
 * Append-only JSONL telemetry writer (mode 0600) and request-scoped metadata API.
 * Never writes bearer tokens, secrets, or request bodies.
 */
@Injectable()
export class TelemetryService {
  private readonly filePath: string | undefined;

  constructor(
    @Inject(APP_CONFIG_KEY) config: Config,
    @Inject(TelemetryContext) private readonly context: TelemetryContext,
  ) {
    this.filePath = config.telemetryLog ? path.resolve(config.telemetryLog) : undefined;
    if (this.filePath) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
      if (!fs.existsSync(this.filePath)) {
        fs.writeFileSync(this.filePath, "", { mode: 0o600 });
      }
    }
  }

  /** Attaches dynamic metadata to the active HTTP request; safe no-op outside a request context. */
  setMeta(meta: Partial<TelemetryMetadata>): void {
    this.context.setMeta(meta);
  }

  write(entry: TelemetryEntry): void {
    if (!this.filePath) return;
    try {
      fs.appendFileSync(this.filePath, JSON.stringify(entry) + "\n", { mode: 0o600 });
    } catch {
      /* never crash a request if the telemetry disk write fails */
    }
  }
}

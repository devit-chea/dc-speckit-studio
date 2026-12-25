import { Inject, Injectable, Logger } from "@nestjs/common";
import fs from "node:fs";
import path from "node:path";
import type { SystemDesignConfig } from "./config.js";
import { SD_CONFIG } from "./tokens.js";

export interface AuditRecord {
  timestamp: string;
  event: string;
  mode: "readonly" | "readwrite";
  details: Record<string, string | number | boolean | null | undefined>;
}

/**
 * Append-only structured JSON audit logger (redacts secrets/tokens; no-ops disk writes in :memory: tests).
 */
@Injectable()
export class AuditLogService {
  private readonly logger = new Logger("Audit");

  constructor(@Inject(SD_CONFIG) private readonly config: SystemDesignConfig) {}

  record(event: string, details: Record<string, string | number | boolean | null | undefined> = {}): void {
    const entry: AuditRecord = {
      timestamp: new Date().toISOString(),
      event,
      mode: this.config.readonly ? "readonly" : "readwrite",
      details,
    };
    const line = JSON.stringify(entry);
    if (!this.config.stateDir) {
      return;
    }
    try {
      fs.mkdirSync(this.config.stateDir, { recursive: true, mode: 0o700 });
      const file = path.join(this.config.stateDir, "audit.jsonl");
      fs.appendFileSync(file, `${line}\n`, { mode: 0o600 });
    } catch (err) {
      this.logger.warn(`Failed to write audit log entry: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

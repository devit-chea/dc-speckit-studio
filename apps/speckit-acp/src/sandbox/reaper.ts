import { SbxCliError, type ReapReport, type SbxCli } from "@speckit-studio/sandbox-sdk";
import type { SessionRegistry } from "../registry/session-registry.js";
import type { GatewayLogger } from "../sessions.js";
import { DockerSandboxConnector } from "./sandbox-connector.js";

export type { ReapReport };

export interface ReaperDeps {
  cli: SbxCli;
  registry: SessionRegistry;
  isLiveSession: (sessionId: string) => boolean;
  log: GatewayLogger;
}

/**
 * Periodic gateway adapter over `@speckit-studio/sandbox-sdk`'s `sdk.reap()`.
 * Passes registered & live `speckit-acp-*` session names from SQLite and updates `sandboxStatus`.
 */
export class SandboxReaper {
  private warnedMissing = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly deps: ReaperDeps) {}

  async runOnce(): Promise<ReapReport> {
    const byName = new Map(
      this.deps.registry
        .listSandboxed()
        .filter((r) => Boolean(r.sandboxName))
        .map((r) => [r.sandboxName!, r]),
    );
    const liveNames = new Set<string>();
    for (const [name, row] of byName) {
      if (this.deps.isLiveSession(row.id)) liveNames.add(name);
    }

    try {
      return await this.deps.cli.sdk.reap({
        prefix: DockerSandboxConnector.NAME_PREFIX,
        liveNames,
        registeredNames: new Set(byName.keys()),
        onAction: ({ action, sandboxName, reason }) => {
          const row = byName.get(sandboxName);
          if (action === "stopped" && row) {
            this.deps.registry.update(row.id, { sandboxStatus: "stopped" });
            this.deps.log("reaper stopped non-live session sandbox", { sandboxName, sessionId: row.id });
          } else if (action === "removed") {
            this.deps.log("reaper removed unregistered sandbox", { sandboxName });
          } else if (action === "error") {
            this.deps.log("reaper failed to handle sandbox", { sandboxName, reason });
          }
        },
      });
    } catch (err) {
      if (err instanceof SbxCliError && err.code === "sandbox_unavailable") {
        if (!this.warnedMissing) {
          this.warnedMissing = true;
          this.deps.log("sandbox reaper skipped: sbx is not installed", {});
        }
        return { removed: [], stopped: [], skipped: [] };
      }
      this.deps.log("sandbox reaper failed to list sandboxes", {
        reason: err instanceof Error ? err.message : String(err),
      });
      return { removed: [], stopped: [], skipped: [] };
    }
  }

  start(intervalMs: number): void {
    void this.runOnce();
    if (intervalMs <= 0) return;
    this.timer = setInterval(() => void this.runOnce(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

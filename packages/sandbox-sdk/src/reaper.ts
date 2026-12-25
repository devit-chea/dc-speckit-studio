import type { SandboxesApi } from "./sandboxes.js";

export interface ReapOptions {
  /** Only sandboxes whose names start with this prefix are touched. */
  prefix: string;
  /** Currently live/active sandbox names (always skipped). */
  liveNames?: ReadonlySet<string>;
  /** Known/registered sandbox names whose VMs should be stopped (not removed) when non-live. */
  registeredNames?: ReadonlySet<string>;
  /** When true, registered non-live sandboxes are also removed instead of stopped. */
  removeRegistered?: boolean;
  onAction?: (event: { action: "removed" | "stopped" | "error"; sandboxName: string; reason?: string }) => void;
}

export interface ReapReport {
  removed: string[];
  stopped: string[];
  skipped: string[];
}

/**
 * Generic prefix-scoped sandbox sweep:
 * - Names outside `prefix` or in `liveNames` are skipped.
 * - Unregistered names (or all non-live names when `removeRegistered` is true) are removed.
 * - Registered non-live running names are stopped so their state/history survives for resume.
 */
export async function reapSandboxes(sandboxes: SandboxesApi, opts: ReapOptions): Promise<ReapReport> {
  const report: ReapReport = { removed: [], stopped: [], skipped: [] };
  const listed = await sandboxes.list();
  const live = opts.liveNames ?? new Set<string>();
  const registered = opts.registeredNames ?? new Set<string>();

  for (const sb of listed) {
    if (!sb.name.startsWith(opts.prefix) || live.has(sb.name)) {
      report.skipped.push(sb.name);
      continue;
    }

    const isRegistered = registered.has(sb.name);
    if (!isRegistered || opts.removeRegistered) {
      try {
        await sandboxes.remove(sb.name);
        report.removed.push(sb.name);
        opts.onAction?.({ action: "removed", sandboxName: sb.name });
      } catch (err) {
        opts.onAction?.({
          action: "error",
          sandboxName: sb.name,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (sb.status === "running") {
      try {
        await sandboxes.stop(sb.name);
        report.stopped.push(sb.name);
        opts.onAction?.({ action: "stopped", sandboxName: sb.name });
      } catch (err) {
        opts.onAction?.({
          action: "error",
          sandboxName: sb.name,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      report.skipped.push(sb.name);
    }
  }

  return report;
}

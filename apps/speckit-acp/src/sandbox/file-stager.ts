import type { HarnessFileTransfer, SandboxesApi } from "@speckit-studio/sandbox-sdk";
import path from "node:path";
import type { LaunchDeadline } from "./base-connector.js";

const DEFAULT_SANDBOX_HOME = "/home/agent";
const IDENTITY_PROBE_MAX_TIMEOUT_MS = 10_000;

export interface SandboxUserIdentity {
  readonly home: string;
  readonly owner: string | null;
}

/**
 * Stages host harness config/credential files into a sandbox VM:
 * probes the sandbox user's `$HOME` and `uid:gid`, expands `~/`, creates parent directories,
 * copies files via `sbx cp`, and restores file ownership so `0600` credentials stay readable.
 */
export class SandboxFileStager {
  constructor(private readonly sandboxes: SandboxesApi) {}

  /** Expands a leading `~` or `~/` in a sandbox target path against the sandbox user's `$HOME`. */
  static expandHome(sandboxPath: string, sandboxHome: string): string {
    const home = sandboxHome.trim().replace(/\/+$/, "") || DEFAULT_SANDBOX_HOME;
    if (sandboxPath === "~") return home;
    if (sandboxPath.startsWith("~/")) return `${home}/${sandboxPath.slice(2)}`;
    return sandboxPath;
  }

  async stage(sandboxName: string, files: readonly HarnessFileTransfer[], deadline: LaunchDeadline): Promise<void> {
    if (files.length === 0) return;

    const identity = await this.inspectUser(sandboxName, deadline);
    const staged = files.map((file) => ({
      hostPath: file.hostPath,
      sandboxPath: SandboxFileStager.expandHome(file.sandboxPath, identity.home),
    }));

    const parentDirs = [...new Set(staged.map((file) => path.posix.dirname(file.sandboxPath)))];
    await this.sandboxes.exec(sandboxName, ["mkdir", "-p", ...parentDirs], {
      timeoutMs: deadline.remainingMs(),
    });

    for (const file of staged) {
      await this.sandboxes.cp(file.hostPath, `${sandboxName}:${file.sandboxPath}`, {
        timeoutMs: deadline.remainingMs(),
      });
    }

    // `sbx cp` preserves host uid/gid (e.g. macOS 501:20), making 0600 credential files unreadable by the sandbox user.
    if (identity.owner) {
      await this.sandboxes.exec(
        sandboxName,
        ["chown", "--", identity.owner, ...staged.map((file) => file.sandboxPath)],
        { user: "root", timeoutMs: deadline.remainingMs() },
      );
    }
  }

  private async inspectUser(sandboxName: string, deadline: LaunchDeadline): Promise<SandboxUserIdentity> {
    try {
      const res = await this.sandboxes.exec(
        sandboxName,
        ["sh", "-c", 'printf "%s\\n%s:%s\\n" "$HOME" "$(id -u)" "$(id -g)"'],
        { timeoutMs: Math.min(deadline.remainingMs(), IDENTITY_PROBE_MAX_TIMEOUT_MS) },
      );
      const [rawHome = "", rawOwner = ""] = res.stdout.split(/\r?\n/);
      const home = rawHome.trim();
      const owner = rawOwner.trim();
      return {
        home: home.startsWith("/") ? home : DEFAULT_SANDBOX_HOME,
        owner: /^\d+:\d+$/.test(owner) ? owner : null,
      };
    } catch {
      return { home: DEFAULT_SANDBOX_HOME, owner: null };
    }
  }
}

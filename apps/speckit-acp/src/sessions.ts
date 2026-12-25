import type { McpServer } from "@agentclientprotocol/sdk";
import { SandboxCloneError, SbxCli, type SandboxRuntimeProbe } from "@speckit-studio/sandbox-sdk";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AgentSpec } from "./agents.js";
import type { GatewayConfig } from "./config.js";
import { applyLaunchOptionsToSpec } from "./harness-options.js";
import type {
  HarnessUsageSnapshot,
  SandboxMode,
  SandboxPolicySummary,
  SandboxSummary,
  SessionSummary,
  WorkspaceKind,
} from "./protocol.js";
import type { SessionRow } from "./registry/schema.js";
import {
  normalizeTitleSource,
  type PersistedSessionInteraction,
  type SessionRegistry,
} from "./registry/session-registry.js";
import { AbstractSandboxConnector, DockerSandboxConnector } from "./sandbox/sandbox-connector.js";
import {
  AgentSession,
  CannotReopenError,
  deleteAgentConversation,
  reopenModeOf,
  type AgentConnector,
  type PromptStartedDetails,
} from "./session.js";
import { TitleGenerator } from "./title-generator.js";

type AgentSessionOptionsSandbox = NonNullable<ConstructorParameters<typeof AgentSession>[0]["sandbox"]>;

/** How long a delete waits for the agent to delete its own copy before reporting it was kept. */
export const AGENT_DELETE_TIMEOUT_MS = 15_000;

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Extra machine-readable context, sent as `error.details`. */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Structured error log; registry failures must never be silent. */
export type GatewayLogger = (message: string, details?: Record<string, unknown>) => void;

interface CreateSessionInput {
  spec: AgentSpec;
  projectId: string;
  workspaceKind?: WorkspaceKind;
  cwd: string;
  token: string;
  hasSpeckitTools: boolean;
  sandbox?: { mode: SandboxMode; denyNetwork: string[] };
  launchOptions?: Record<string, boolean>;
  initialModeId?: string;
  initialConfigOptions?: Record<string, string | boolean>;
  /** Optional harness agentSessionId to restore directly via session/load or session/resume. */
  restoreAgentSessionId?: string;
  /** Parent Studio session UUID when spawned by cross-harness delegation. */
  parentSessionId?: string | null;
}

export interface SessionSandboxDeps {
  cli: SbxCli;
  runtimeStatus: SandboxRuntimeProbe;
}

function notFound(id: string): GatewayError {
  return new GatewayError(404, "session_not_found", `Unknown session ${id}`);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function restHostUrlForSandbox(restUrl: string): string {
  const parsed = new URL(restUrl);
  parsed.hostname = "host.docker.internal";
  return parsed.toString().replace(/\/+$/, "");
}

/**
 * Owns live agent runs, the policy for starting them, and the session registry.
 * A run leaves the live map when it ends; the session stays in the registry, where it can
 * be listed, renamed, archived, deleted, and reopened through its agent.
 */
export class SessionManager {
  private readonly runs = new Map<string, AgentSession>();
  /** Reopens in flight, so concurrent opens of one session share a single agent start. */
  private readonly reopening = new Map<string, Promise<AgentSession>>();
  /** In-flight sandbox close cleanups keyed by Studio session id so stop runs once. */
  private readonly pendingSandboxCleanups = new Map<string, Promise<void>>();
  /** Serializes capacity checks, idle LRU eviction, and live-map insertion across concurrent starts. */
  private slotLock: Promise<void> = Promise.resolve();
  private readonly sandboxDeps: SessionSandboxDeps;
  private readonly titleGenerator: TitleGenerator;
  private readonly infoLog: GatewayLogger;

  constructor(
    private readonly config: GatewayConfig,
    private readonly connector: AgentConnector,
    private readonly registry: SessionRegistry,
    private readonly agents: ReadonlyMap<string, AgentSpec>,
    private readonly log: GatewayLogger,
    private readonly agentDeleteTimeoutMs: number = AGENT_DELETE_TIMEOUT_MS,
    sandboxDeps?: Partial<SessionSandboxDeps>,
    infoLog: GatewayLogger = () => {},
    private readonly onHarnessUsageTelemetry?: (agentId: string, payload: unknown) => HarnessUsageSnapshot | null,
  ) {
    this.infoLog = infoLog;
    const cli = sandboxDeps?.cli ?? new SbxCli({ bin: config.sbxBin });
    this.sandboxDeps = {
      cli,
      runtimeStatus: sandboxDeps?.runtimeStatus ?? cli.sdk.runtime,
    };
    const sandboxExec =
      typeof connector === "object" &&
      connector !== null &&
      "execInExistingSandbox" in connector &&
      typeof (connector as { execInExistingSandbox?: unknown }).execInExistingSandbox === "function"
        ? (spec: AgentSpec, cwd: string, sandboxName: string) =>
            (connector as DockerSandboxConnector).execInExistingSandbox(spec, cwd, sandboxName)
        : undefined;
    this.titleGenerator = new TitleGenerator({
      connector,
      ...(sandboxExec ? { sandboxExec } : {}),
      defaultDelayMs: config.titleGenDelayMs,
      defaultTimeoutMs: config.titleGenTimeoutMs,
      log,
    });
    const recovered = registry.recoverAtStartup();
    if (recovered > 0) log("closed sessions interrupted by a gateway restart", { count: recovered });
  }

  /** Live runs only. */
  list(): AgentSession[] {
    return [...this.runs.values()];
  }

  /** A live run; 404 if unknown, 409 if the session exists but isn't running. */
  get(id: string): AgentSession {
    const run = this.runs.get(id);
    if (run) return run;
    if (this.registry.get(id)) throw new GatewayError(409, "session_ended", "This session isn't running; reopen it first");
    throw notFound(id);
  }

  /** Live or stored session summary; 404 if neither. */
  summary(id: string): SessionSummary {
    const run = this.runs.get(id);
    if (run) return run.summary();
    const row = this.registry.get(id);
    if (!row) throw notFound(id);
    return this.rowSummary(row);
  }

  /** The live run if there is one, else null. */
  findLive(id: string): AgentSession | null {
    return this.runs.get(id) ?? null;
  }

  /** One project's sessions, newest activity first. Unused sessions that ended are left out. */
  listForProject(projectId: string): SessionSummary[] {
    return this.registry
      .listForProject(projectId)
      .map((row) => this.runs.get(row.id)?.summary() ?? this.rowSummary(row))
      .filter((s) => s.isLive || s.turnCount > 0);
  }

  /** Multiple projects' sessions, newest activity first. Unused sessions that ended are left out. */
  listForProjects(projectIds: readonly string[]): SessionSummary[] {
    return this.registry
      .listForProjects(projectIds)
      .map((row) => this.runs.get(row.id)?.summary() ?? this.rowSummary(row))
      .filter((s) => s.isLive || s.turnCount > 0);
  }

  /** Live or stored session summary with fresh `hasUnexportedChanges` for clone sessions. */
  async summaryWithCloneState(id: string): Promise<SessionSummary> {
    const base = this.summary(id);
    if (base.sandbox?.mode !== "clone" || base.sandbox.status === "removed") return base;
    const row = this.registry.get(id);
    if (!row?.sandboxName) return base;
    const check = await this.sandboxDeps.cli.sdk.clone.checkUnexportedChanges(row.sandboxName, row.cwd, row.exportCommit ?? null);
    return {
      ...base,
      sandbox: { ...base.sandbox, hasUnexportedChanges: check.hasUnexportedChanges },
    };
  }

  async create(input: CreateSessionInput): Promise<AgentSession> {
    if (input.restoreAgentSessionId) {
      const existing = this.registry
        .listForProject(input.projectId)
        .find((r) => r.agentId === input.spec.id && r.agentSessionId === input.restoreAgentSessionId);
      if (existing) {
        return this.reopen(existing.id, input.token, input.cwd);
      }
    }

    let policy: SandboxPolicySummary | undefined;
    if (input.sandbox) {
      const { globalPreset } = await this.preflightSandbox(input.spec, input.cwd, input.sandbox.mode);
      policy = {
        globalPreset,
        denyNetwork: [...input.sandbox.denyNetwork],
      };
    }

    const { run, sandboxLaunch } = await this.withSlotLock(async () => {
      this.assertCapacityOrEvictable();

      let launch: AgentSessionOptionsSandbox | undefined;
      let mcpServers: McpServer[] = [];
      const sessionId = crypto.randomUUID();

      if (input.sandbox && policy) {
        const sandboxName = DockerSandboxConnector.nameForSession(sessionId);
        mcpServers = input.hasSpeckitTools ? this.sandboxMcpServers(input.token, sessionId) : [];
        launch = {
          sessionId,
          sandboxName,
          mode: input.sandbox.mode,
          policy,
          callerToken: input.token,
          projectId: input.projectId,
        };
      } else {
        mcpServers = input.hasSpeckitTools ? this.speckitMcpServers(input.token, sessionId) : [];
      }

      await this.ensureCapacity();

      const applied = applyLaunchOptionsToSpec(input.spec, input.launchOptions);
      const effectiveInitialModeId = input.initialModeId ?? applied.initialModeId;
      const now = new Date().toISOString();
      const nextRun = this.newRun({
        id: sessionId,
        spec: applied.spec,
        projectId: input.projectId,
        workspaceKind: input.workspaceKind ?? "project",
        cwd: input.cwd,
        mcpServers,
        ...(applied.launchOptions ? { launchOptions: applied.launchOptions } : {}),
        ...(applied.sessionMeta ? { sessionMeta: applied.sessionMeta } : {}),
        ...(effectiveInitialModeId ? { initialModeId: effectiveInitialModeId } : {}),
        ...(input.initialConfigOptions ? { initialConfigOptions: input.initialConfigOptions } : {}),
        ...(input.parentSessionId ? { parentSessionId: input.parentSessionId } : {}),
        ...(input.restoreAgentSessionId
          ? {
              restore: {
                id: sessionId,
                createdAt: now,
                lastActivityAt: now,
                title: null,
                isTitleCustom: false,
                titleSource: null,
                isArchived: false,
                turnCount: 0,
                agentSessionId: input.restoreAgentSessionId,
              },
            }
          : {}),
        ...(launch
          ? {
              sandbox: launch,
              restore: undefined,
            }
          : {}),
      });
      if (launch) {
        // Keep the sandboxName aligned with the run's actual id.
        launch.sessionId = nextRun.id;
        launch.sandboxName = DockerSandboxConnector.nameForSession(nextRun.id);
      }
      this.runs.set(nextRun.id, nextRun);
      return { run: nextRun, sandboxLaunch: launch };
    });
    try {
      await run.start();
    } catch (error) {
      // A failed start has no agent conversation, so it is never registered.
      this.runs.delete(run.id);
      if (sandboxLaunch) {
        try {
          await this.sandboxDeps.cli.remove(sandboxLaunch.sandboxName);
        } catch {
          /* best effort cleanup */
        }
      }
      if (error instanceof GatewayError) throw error;
      if (sandboxLaunch) {
        throw new GatewayError(502, "sandbox_start_failed", describeError(error));
      }
      throw new GatewayError(502, "agent_start_failed", describeError(error));
    }
    try {
      // Registered as soon as the agent has created its conversation, before any prompt (spec FR-002).
      this.registry.insert(run.newRow());
    } catch (error) {
      run.close("user");
      await this.cleanupSandboxAfterClose(run.id, sandboxLaunch?.sandboxName ?? null, sandboxLaunch?.mode ?? null);
      this.log("failed to register session", { sessionId: run.id, reason: describeError(error) });
      throw new GatewayError(500, "registry_write_failed", "The session could not be saved; try again");
    }
    return run;
  }

  /**
   * Make a session live again through its agent: `session/load` (history replayed) or
   * `session/resume`, chosen by what the agent declares. Idempotent: a running or starting
   * run is returned as is. Counts toward the running-sessions limit.
   */
  async reopen(id: string, token: string, projectPath: string): Promise<AgentSession> {
    const pending = this.reopening.get(id);
    if (pending) return pending;
    const live = this.runs.get(id);
    if (live) return live;
    const started = this.startReopen(id, token, projectPath).finally(() => this.reopening.delete(id));
    this.reopening.set(id, started);
    return started;
  }

  private async startReopen(id: string, token: string, projectPath: string): Promise<AgentSession> {
    const row = this.registry.get(id);
    if (!row) throw notFound(id);
    // The agent's conversation belongs to this folder; never reopen it anywhere else (spec FR-011).
    if (projectPath !== row.cwd || !fs.existsSync(row.cwd)) {
      throw new GatewayError(409, "project_folder_missing", `The project folder ${row.cwd} no longer exists`);
    }
    if (reopenModeOf(row) === "none") {
      throw new GatewayError(409, "cannot_reopen", "This agent can't reopen saved conversations");
    }
    const spec = this.agents.get(row.agentId);
    if (!spec) throw new GatewayError(503, "agent_unavailable", `Agent ${row.agentId} is no longer configured`);

    await this.pendingSandboxCleanups.get(id);

    const isSandboxed = Boolean(row.sandboxName && row.sandboxMode);
    if (isSandboxed) {
      if (row.sandboxStatus === "removed") {
        throw new GatewayError(409, "sandbox_removed", "This session's sandbox was already removed");
      }
      await this.preflightSandbox(spec, row.cwd, row.sandboxMode!);
    }

    const { run, shouldStart } = await this.withSlotLock(async () => {
      const existing = this.runs.get(id);
      if (existing) return { run: existing, shouldStart: false };
      this.assertCapacityOrEvictable();

      let sandboxLaunch: AgentSessionOptionsSandbox | undefined;
      let mcpServers: McpServer[] = [];
      if (row.sandboxName && row.sandboxMode) {
        mcpServers = row.hasSpeckitTools ? this.sandboxMcpServers(token, row.id) : [];
        sandboxLaunch = {
          sessionId: row.id,
          sandboxName: row.sandboxName,
          mode: row.sandboxMode,
          policy: row.sandboxPolicy ?? { globalPreset: "unknown", denyNetwork: [] },
          callerToken: token,
          projectId: row.projectId,
          isReopen: true,
        };
      } else {
        mcpServers = row.hasSpeckitTools ? this.speckitMcpServers(token, row.id) : [];
      }

      await this.ensureCapacity();

      const nextRun = this.newRun({
        spec,
        projectId: row.projectId,
        workspaceKind: row.workspaceKind ?? "project",
        cwd: row.cwd,
        mcpServers,
        ...(row.parentSessionId ? { parentSessionId: row.parentSessionId } : {}),
        ...(sandboxLaunch ? { sandbox: sandboxLaunch } : {}),
        restore: {
          id: row.id,
          createdAt: row.createdAt,
          lastActivityAt: row.lastActivityAt,
          title: row.title,
          isTitleCustom: row.isTitleCustom,
          titleSource: row.titleSource,
          isArchived: row.isArchived,
          turnCount: row.turnCount,
          agentSessionId: row.agentSessionId,
          persistedInteractions: this.registry.listInteractions(row.id),
        },
      });
      this.runs.set(id, nextRun);
      return { run: nextRun, shouldStart: true };
    });
    if (!shouldStart) return run;
    try {
      await run.start();
      return run;
    } catch (error) {
      if (this.runs.get(id) === run) this.runs.delete(id);
      if (error instanceof CannotReopenError) {
        // The agent no longer declares replay or resume: remember that, keep the previous end state.
        const capabilities = run.reopenCapabilities();
        this.registry.update(id, { ...capabilities, status: row.status, endReason: row.endReason });
        throw new GatewayError(409, "cannot_reopen", error.message);
      }
      if (error instanceof GatewayError) throw error;
      this.registry.update(id, { status: "closed", endReason: "reopen_failed" });
      this.log("failed to reopen session", { sessionId: id, reason: describeError(error) });
      throw new GatewayError(502, "agent_reopen_failed", describeError(error));
    }
  }

  /** Collect all descendant child session IDs under `parentSessionId` in bottom-up order (deepest first). */
  descendantIds(parentSessionId: string): string[] {
    const visited = new Set<string>([parentSessionId]);
    const bfs: string[] = [];
    const queue = [parentSessionId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      const directChildIds = new Set<string>();
      for (const run of this.runs.values()) {
        if (run.summary().parentSessionId === current) {
          directChildIds.add(run.id);
        }
      }
      for (const row of this.registry.listByParentSessionId(current)) {
        directChildIds.add(row.id);
      }
      for (const childId of directChildIds) {
        if (visited.has(childId)) continue;
        visited.add(childId);
        bfs.push(childId);
        queue.push(childId);
      }
    }

    return bfs.reverse();
  }

  /** Cancel a live session's active turn and cascade cancel to any live delegated descendant sessions. */
  async cancel(id: string): Promise<void> {
    const run = this.get(id);
    await run.cancel();
    for (const childId of this.descendantIds(id)) {
      const childRun = this.runs.get(childId);
      if (!childRun) continue;
      try {
        await childRun.cancel();
      } catch (err) {
        this.log("failed to cancel child session on parent cancel", {
          parentSessionId: id,
          childSessionId: childId,
          reason: describeError(err),
        });
      }
    }
  }

  /** End a live run (stops its agent and stops its sandbox so the session can be resumed later), cascading to live children. */
  async close(id: string): Promise<SessionSummary> {
    const run = this.get(id);
    const row = this.registry.get(id);
    const childIds = this.descendantIds(id);
    for (const childId of childIds) {
      const childRun = this.runs.get(childId);
      if (!childRun) continue;
      const childRow = this.registry.get(childId);
      try {
        await childRun.cancel();
      } catch {
        // Best-effort cancel before closing child run.
      }
      this.titleGenerator.cancel(childId);
      childRun.close("user");
      await this.cleanupSandboxAfterClose(childId, childRow?.sandboxName ?? null, childRow?.sandboxMode ?? null);
    }
    this.titleGenerator.cancel(id);
    run.close("user");
    await this.cleanupSandboxAfterClose(id, row?.sandboxName ?? null, row?.sandboxMode ?? null);
    return this.summary(id);
  }

  /** Export a clone-mode session's changes into a new local git branch (FR-017). */
  async exportBranch(id: string, branch: string): Promise<{ export: { branch: string; commit: string; exportedAt: string }; session: SessionSummary }> {
    const row = this.registry.get(id);
    if (!row) throw notFound(id);
    if (!row.sandboxName || row.sandboxMode !== "clone") {
      throw new GatewayError(409, "not_clone_session", "Only isolated-copy (clone) sessions can export branches");
    }
    if (row.sandboxStatus === "removed") {
      throw new GatewayError(409, "sandbox_removed", "This session's sandbox has already been removed");
    }
    let exported;
    try {
      exported = await this.sandboxDeps.cli.sdk.clone.exportBranch({
        sandboxName: row.sandboxName,
        hostRepoPath: row.cwd,
        branch,
        commitMessage: `Studio export: ${row.title || row.sandboxName}`,
      });
    } catch (err) {
      if (err instanceof SandboxCloneError) {
        const status = err.code === "invalid_branch_name" ? 400 : err.code === "branch_exists" ? 409 : 502;
        throw new GatewayError(status, err.code, err.message, err.details);
      }
      throw err;
    }
    this.registry.update(id, {
      exportBranch: exported.branch,
      exportCommit: exported.commit,
      exportedAt: exported.exportedAtMs,
    });
    const live = this.runs.get(id);
    live?.setSandboxExport({ branch: exported.branch, commit: exported.commit, exportedAt: exported.exportedAt });
    return {
      export: { branch: exported.branch, commit: exported.commit, exportedAt: exported.exportedAt },
      session: this.summary(id),
    };
  }

  /** Rename a live or ended session; a user's name is never replaced by a derived one. */
  rename(id: string, title: string): SessionSummary {
    this.titleGenerator.cancel(id);
    const run = this.runs.get(id);
    if (run) {
      run.rename(title);
      return run.summary();
    }
    if (!this.registry.get(id)) throw notFound(id);
    this.registry.update(id, { title, isTitleCustom: true, titleSource: "custom", lastActivityAt: new Date().toISOString() });
    return this.summary(id);
  }

  /**
   * Generate a fresh concise title on demand using an isolated ephemeral agent request (zero grace delay).
   * Permitted while a turn is active (`isBusy === true`) without affecting the conversation transcript.
   */
  async regenerateTitle(id: string): Promise<SessionSummary> {
    const run = this.get(id);
    if (run.summary().status !== "ready") {
      throw new GatewayError(409, "session_not_ready", "Session is not ready");
    }
    const turns = run.recentPromptContext();
    if (run.summary().turnCount === 0 || turns.length === 0) {
      throw new GatewayError(409, "no_prompt_context", "Send at least one prompt before regenerating the title");
    }
    const expectedRenameVersion = run.currentRenameVersion();
    const outcome = await this.titleGenerator.generateNow({
      sessionId: run.id,
      spec: run.spec(),
      cwd: run.cwd(),
      turns,
      reason: "regenerate",
      sandboxName: run.sandboxName(),
    });
    if (!outcome.ok) {
      if (outcome.code === "sandbox_not_running") {
        throw new GatewayError(409, "sandbox_not_running", outcome.message);
      }
      if (outcome.code === "timeout") {
        throw new GatewayError(504, "title_generation_timeout", outcome.message);
      }
      throw new GatewayError(502, "title_generation_failed", outcome.message);
    }
    if (this.runs.get(id) !== run) {
      throw new GatewayError(409, "session_ended", "This session ended while regenerating its title");
    }
    run.applyGeneratedTitle(outcome.title, { reason: "regenerate", expectedRenameVersion });
    return run.summary();
  }

  /**
   * Archive or unarchive. Archiving a live run ends it first: archived sessions are not
   * running. The closing row write carries the flag, so both change together.
   */
  setArchived(id: string, isArchived: boolean): SessionSummary {
    const run = this.runs.get(id);
    if (run) {
      if (isArchived) run.archive();
      return this.summary(id);
    }
    const row = this.registry.get(id);
    if (!row) throw notFound(id);
    if (row.isArchived !== isArchived) this.registry.update(id, { isArchived });
    return this.summary(id);
  }

  /**
   * Remove a session and all of its delegated child subsessions: enforce the unexported-changes
   * delete guard for clone sandboxes unless `discard` is true, stop live runs, remove sandboxes,
   * delete registry rows, and ask agents to delete their own conversations when supported.
   */
  async remove(
    id: string,
    opts: {
      discard?: boolean;
      beforeRemove?: (sessionIds: readonly string[]) => Promise<void> | void;
    } = {},
  ): Promise<{ agentHistoryDeleted: boolean; deletedChildSessionIds: string[] }> {
    const run = this.runs.get(id);
    const row = this.registry.get(id);
    if (!run && !row) throw notFound(id);

    const childIds = this.descendantIds(id);
    if (!opts.discard) {
      for (const checkId of [id, ...childIds]) {
        const checkRow = this.registry.get(checkId);
        if (checkRow?.sandboxName && checkRow.sandboxMode === "clone" && checkRow.sandboxStatus !== "removed") {
          const check = await this.sandboxDeps.cli.sdk.clone.checkUnexportedChanges(
            checkRow.sandboxName,
            checkRow.cwd,
            checkRow.exportCommit ?? null,
          );
          if (check.hasUnexportedChanges) {
            throw new GatewayError(
              409,
              "unexported_changes",
              "This isolated-copy session has unexported changes. Export them to a branch or pass discard=true to delete.",
              {
                ...(checkRow.exportCommit ? { exportedCommit: checkRow.exportCommit } : {}),
                ...(check.headCommit ? { headCommit: check.headCommit } : {}),
              },
            );
          }
        }
      }
    }

    if (opts.beforeRemove) {
      await opts.beforeRemove([id, ...childIds]);
    }

    for (const childId of childIds) {
      await this.removeSingle(childId);
    }
    const agentHistoryDeleted = await this.removeSingle(id);
    return { agentHistoryDeleted, deletedChildSessionIds: childIds };
  }

  private async removeSingle(id: string): Promise<boolean> {
    const run = this.runs.get(id);
    const row = this.registry.get(id);
    if (!run && !row) return false;

    this.titleGenerator.cancel(id);
    if (run) {
      try {
        await run.cancel();
      } catch {
        // Best-effort turn cancellation before closing the session.
      }
      run.close("user");
    }
    if (row?.sandboxName && row.sandboxStatus !== "removed") {
      try {
        await this.sandboxDeps.cli.remove(row.sandboxName);
      } catch (err) {
        this.log("failed to remove sandbox during session delete", {
          sessionId: id,
          sandboxName: row.sandboxName,
          reason: describeError(err),
        });
      }
    }
    this.registry.delete(id);
    const spec = row ? this.agents.get(row.agentId) : undefined;
    if (!row || !row.canDelete || !spec || row.sandboxName) return false;
    try {
      await deleteAgentConversation({
        spec,
        cwd: row.cwd,
        connector: this.connector,
        agentSessionId: row.agentSessionId,
        timeoutMs: this.agentDeleteTimeoutMs,
      });
      return true;
    } catch (error) {
      this.log("agent kept its conversation after a delete", { sessionId: id, reason: describeError(error) });
      return false;
    }
  }

  /** Stop every agent at gateway shutdown; the registry records that the gateway ended them. */
  closeAll(): void {
    this.titleGenerator.cancelAll();
    for (const run of [...this.runs.values()]) run.close("gateway_restart");
    this.runs.clear();
  }

  private preflightSandbox(spec: AgentSpec, cwd: string, mode: SandboxMode) {
    if (this.connector instanceof AbstractSandboxConnector) {
      return this.connector.preflight(spec, cwd, mode);
    }
    return DockerSandboxConnector.preflightRuntime(this.sandboxDeps.runtimeStatus, spec, cwd, mode);
  }

  private async withSlotLock<T>(task: () => Promise<T>): Promise<T> {
    const prev = this.slotLock;
    let release!: () => void;
    this.slotLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
  }

  private liveCount(): number {
    let count = 0;
    for (const run of this.runs.values()) {
      if (run.isLive()) count += 1;
    }
    return count;
  }

  private tooManySessionsError(): GatewayError {
    const message =
      this.config.maxSessions === 0
        ? "Agent sessions are disabled (maxSessions is 0)."
        : `At most ${this.config.maxSessions} agent sessions can run at once, and all running sessions are active or cannot be reopened. End a running session to start another.`;
    return new GatewayError(429, "too_many_sessions", message);
  }

  /**
   * Pick the best idle reopenable session to auto-close when at capacity:
   * unwatched sessions first, then least-recently-used (`lruOrder` ascending).
   */
  private findEvictableSession(): AgentSession | null {
    let candidate: AgentSession | null = null;
    for (const run of this.runs.values()) {
      if (!run.isIdleEvictable()) continue;
      if (!candidate) {
        candidate = run;
        continue;
      }
      const runWatched = run.listenerCount() > 0 ? 1 : 0;
      const candWatched = candidate.listenerCount() > 0 ? 1 : 0;
      if (runWatched < candWatched || (runWatched === candWatched && run.lruOrder() < candidate.lruOrder())) {
        candidate = run;
      }
    }
    return candidate;
  }

  /** Fail fast before issuing tokens when capacity is full and no session can be auto-evicted. */
  private assertCapacityOrEvictable(): void {
    if (this.config.maxSessions === 0) throw this.tooManySessionsError();
    if (this.liveCount() >= this.config.maxSessions && !this.findEvictableSession()) {
      throw this.tooManySessionsError();
    }
  }

  /** Free slots via idle LRU eviction until liveCount < maxSessions, or throw 429 too_many_sessions. */
  private async ensureCapacity(): Promise<void> {
    if (this.config.maxSessions === 0) throw this.tooManySessionsError();
    while (this.liveCount() >= this.config.maxSessions) {
      const victim = this.findEvictableSession();
      if (!victim) throw this.tooManySessionsError();
      await this.evictIdleSession(victim);
    }
  }

  private async evictIdleSession(victim: AgentSession): Promise<void> {
    const summary = victim.summary();
    const row = this.registry.get(victim.id);
    this.titleGenerator.cancel(victim.id);
    victim.close("idle_evicted");
    await this.cleanupSandboxAfterClose(
      victim.id,
      row?.sandboxName ?? victim.sandboxName(),
      row?.sandboxMode ?? summary.sandbox?.mode ?? null,
    );
    this.infoLog("paused idle agent session to free capacity", {
      evictedSessionId: victim.id,
      projectId: summary.projectId,
      agentId: summary.agentId,
      reason: "idle_evicted",
      maxSessions: this.config.maxSessions,
    });
  }

  private newRun(
    options: Pick<
      ConstructorParameters<typeof AgentSession>[0],
      | "id"
      | "spec"
      | "projectId"
      | "workspaceKind"
      | "cwd"
      | "mcpServers"
      | "restore"
      | "sandbox"
      | "launchOptions"
      | "sessionMeta"
      | "initialModeId"
      | "initialConfigOptions"
      | "parentSessionId"
    >,
  ): AgentSession {
    return new AgentSession({
      ...options,
      connector: this.connector,
      autoTitleEnabled: this.config.autoTitleEnabled,
      onChange: (run) => this.saveRun(run),
      onEnd: (run) => this.handleEnd(run),
      onPromptStarted: (run, details) => this.handlePromptStarted(run, details),
      onNativeTitleAdopted: (run) => this.titleGenerator.cancel(run.id),
      onHarnessUsageTelemetry: (run, payload) => this.onHarnessUsageTelemetry?.(run.spec().id, payload) ?? null,
      onInteractionResolved: (run, interaction) => this.saveInteraction(run, interaction),
      getAvailableHarnesses: () =>
        [...this.agents.values()]
          .filter((a) => a.enabled !== false)
          .map((a) => ({ id: a.id, label: a.label })),
      log: this.log,
    });
  }

  private handlePromptStarted(run: AgentSession, details: PromptStartedDetails): void {
    if (!this.config.autoTitleEnabled || !details.autoTitle || !details.titleReason) return;
    if (run.summary().titleSource !== "provisional") return;
    const turns = run.recentPromptContext();
    if (turns.length === 0) return;
    const reason = details.titleReason;
    this.titleGenerator.schedule(
      {
        sessionId: run.id,
        spec: run.spec(),
        cwd: run.cwd(),
        turns,
        reason,
        sandboxName: run.sandboxName(),
      },
      (outcome) => {
        if (!outcome.ok) return;
        if (this.runs.get(run.id) !== run) return;
        run.applyGeneratedTitle(outcome.title, { reason });
      },
    );
  }

  private cleanupSandboxAfterClose(
    sessionId: string,
    sandboxName: string | null,
    mode: SandboxMode | null,
  ): Promise<void> {
    const inFlight = this.pendingSandboxCleanups.get(sessionId);
    if (inFlight) return inFlight;
    const task = (async () => {
      if (!sandboxName || !mode) return;
      try {
        await this.sandboxDeps.cli.stop(sandboxName);
        this.registry.update(sessionId, { sandboxStatus: "stopped" });
      } catch (err) {
        this.log("sandbox cleanup after close failed", { sessionId, sandboxName, mode, reason: describeError(err) });
      }
    })().finally(() => {
      if (this.pendingSandboxCleanups.get(sessionId) === task) {
        this.pendingSandboxCleanups.delete(sessionId);
      }
    });
    this.pendingSandboxCleanups.set(sessionId, task);
    return task;
  }

  private sandboxMcpServers(apiKey: string, sessionId?: string): McpServer[] {
    const cliJs = path.join(this.config.mcpSandboxDir, "dist", "cli.js");
    const acpUrl = restHostUrlForSandbox(`http://${this.config.host}:${this.config.port}`);
    return [
      {
        name: "speckit",
        command: "/usr/bin/env",
        args: ["node", cliJs],
        env: [
          { name: "SPECKIT_REST_URL", value: restHostUrlForSandbox(this.config.restUrl) },
          { name: "SPECKIT_ERD_URL", value: restHostUrlForSandbox(this.config.erdUrl) },
          { name: "SPECKIT_SYSTEM_DESIGN_URL", value: restHostUrlForSandbox(this.config.systemDesignUrl) },
          { name: "SPECKIT_ACP_URL", value: acpUrl },
          ...(sessionId ? [{ name: "SPECKIT_ACP_PARENT_SESSION_ID", value: sessionId }] : []),
          { name: "SPECKIT_REST_API_KEY", value: apiKey },
        ],
      },
    ];
  }

  /** Write a run's list-visible state to its row. Failures are logged and shown once; the run keeps going. */
  private saveRun(run: AgentSession): void {
    try {
      this.registry.update(run.id, run.rowPatch());
    } catch (error) {
      this.log("failed to save session details", { sessionId: run.id, reason: describeError(error) });
      run.reportStorageFailure(describeError(error));
    }
  }

  /** Persist a resolved question/permission for replay on reopen. Failures are logged without interrupting the live turn. */
  private saveInteraction(run: AgentSession, interaction: PersistedSessionInteraction): void {
    try {
      this.registry.upsertInteraction(run.id, interaction);
    } catch (error) {
      this.log("failed to save resolved session interaction", {
        sessionId: run.id,
        interactionId: interaction.id,
        kind: interaction.kind,
        reason: describeError(error),
      });
    }
  }

  private handleEnd(run: AgentSession): void {
    this.titleGenerator.cancel(run.id);
    // Only drop the map entry if it still belongs to this run (a reopen may have replaced it).
    if (this.runs.get(run.id) === run) {
      this.runs.delete(run.id);
      const row = this.registry.get(run.id);
      if (row?.sandboxName && row.sandboxMode) {
        void this.cleanupSandboxAfterClose(run.id, row.sandboxName, row.sandboxMode);
      }
    }
  }

  private rowSummary(row: SessionRow): SessionSummary {
    return {
      id: row.id,
      agentId: row.agentId,
      // An agent removed from the configuration still shows by its id.
      agentLabel: this.agents.get(row.agentId)?.label ?? row.agentId,
      agentSessionId: row.agentSessionId,
      projectId: row.projectId,
      workspaceKind: row.workspaceKind ?? "project",
      cwd: row.cwd,
      title: row.title,
      titleSource: normalizeTitleSource(row),
      status: row.status,
      endReason: row.endReason,
      isLive: false,
      isBusy: false,
      pendingPermissions: 0,
      pendingQuestions: 0,
      hasSpeckitTools: row.hasSpeckitTools,
      turnCount: row.turnCount,
      createdAt: row.createdAt,
      lastActivityAt: row.lastActivityAt,
      agentInfo: row.agentInfo,
      isArchived: row.isArchived,
      runId: null,
      reopen: reopenModeOf(row),
      ...(row.parentSessionId ? { parentSessionId: row.parentSessionId } : {}),
      ...(row.sandboxName && row.sandboxMode
        ? {
            sandbox: {
              mode: row.sandboxMode,
              status: row.sandboxStatus ?? "stopped",
              policy: row.sandboxPolicy ?? { globalPreset: "unknown", denyNetwork: [] },
              ...(row.exportBranch && row.exportCommit && row.exportedAt
                ? {
                    export: {
                      branch: row.exportBranch,
                      commit: row.exportCommit,
                      exportedAt: new Date(row.exportedAt).toISOString(),
                    },
                  }
                : {}),
            } satisfies SandboxSummary,
          }
        : {}),
    };
  }

  /**
   * speckit-mcp over stdio, authenticated with the caller's own API key so the
   * agent gets the caller's Spec Kit access, never the gateway's.
   */
  private speckitMcpServers(apiKey: string, sessionId?: string): McpServer[] {
    if (!this.config.mcpCliPath) return [];
    const acpUrl = `http://${this.config.host}:${this.config.port}`;
    return [
      {
        name: "speckit",
        command: process.execPath,
        args: [this.config.mcpCliPath],
        env: [
          { name: "SPECKIT_REST_URL", value: this.config.restUrl },
          { name: "SPECKIT_ERD_URL", value: this.config.erdUrl },
          { name: "SPECKIT_SYSTEM_DESIGN_URL", value: this.config.systemDesignUrl },
          { name: "SPECKIT_ACP_URL", value: acpUrl },
          ...(sessionId ? [{ name: "SPECKIT_ACP_PARENT_SESSION_ID", value: sessionId }] : []),
          { name: "SPECKIT_REST_API_KEY", value: apiKey },
        ],
      },
    ];
  }
}

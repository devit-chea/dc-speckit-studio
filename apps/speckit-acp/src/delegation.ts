import {
  DEFAULT_DELEGATE_WAIT_TIMEOUT_MS,
  formatDelegatedTaskPrompt,
  isTerminalDelegatedTaskStatus,
  MAX_DELEGATE_WAIT_TIMEOUT_MS,
  MAX_DELEGATION_DEPTH,
  type DelegatedTaskCancelResult,
  type DelegatedTaskResult,
  type DelegatedTaskRole,
  type DelegatedTaskStatus,
  type DelegateTaskInput,
  type WorkspaceKind,
} from "@speckit-studio/contracts/acp";
import crypto from "node:crypto";
import type { AgentSpec } from "./agents.js";
import type { GatewayEvent } from "./protocol.js";
import { GatewayError, type GatewayLogger, type SessionManager } from "./sessions.js";

interface ManagedDelegatedTask {
  taskId: string;
  parentSessionId: string | null;
  childSessionId: string | null;
  projectId: string;
  agentId: string;
  agentLabel: string;
  title: string;
  role: DelegatedTaskRole;
  status: DelegatedTaskStatus;
  summary: string | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  depth: number;
  chunks: string[];
  unsubscribe?: () => void;
  settled: Promise<void>;
  resolveSettled: () => void;
}

export interface DelegationManagerDeps {
  sessions: SessionManager;
  agentById: ReadonlyMap<string, AgentSpec>;
  isAvailable: (spec: AgentSpec) => Promise<boolean>;
  resolveProject: (
    token: string,
    projectId: string,
  ) => Promise<{ id: string; workspaceKind: WorkspaceKind; cwd: string } | null>;
  hasSpeckitTools: boolean;
  maxDepth?: number;
  log?: GatewayLogger;
}

export interface StartDelegationRequest {
  token: string;
  input: DelegateTaskInput;
}

function firstLineTitle(task: string, explicitTitle?: string): string {
  if (explicitTitle?.trim()) return explicitTitle.trim().slice(0, 200);
  const firstLine = task.split(/\r?\n/, 1)[0]?.trim() ?? "Delegated task";
  return firstLine.length > 120 ? `${firstLine.slice(0, 119)}…` : firstLine;
}

function extractTextChunk(event: GatewayEvent): string | null {
  if (event.type !== "update") return null;
  const update = event.update as {
    sessionUpdate?: string;
    content?: { type?: string; text?: string };
  };
  if (update.sessionUpdate !== "agent_message_chunk") return null;
  if (update.content?.type === "text" && typeof update.content.text === "string") {
    return update.content.text;
  }
  return null;
}

/**
 * T3-inspired cross-harness task delegation coordinator for speckit-acp.
 * Spawns isolated child AgentSessions on any registered target harness, tracks
 * turn completion and assistant output, enforces recursion depth limits, and
 * supports both async and bounded-wait execution modes.
 */
export class DelegationManager {
  private readonly tasks = new Map<string, ManagedDelegatedTask>();
  private readonly taskIdByClientKey = new Map<string, string>();
  private readonly depthBySessionId = new Map<string, number>();
  private readonly maxDepth: number;
  private readonly log: GatewayLogger;

  constructor(private readonly deps: DelegationManagerDeps) {
    this.maxDepth = deps.maxDepth ?? MAX_DELEGATION_DEPTH;
    this.log = deps.log ?? (() => {});
  }

  async delegate(req: StartDelegationRequest): Promise<DelegatedTaskResult> {
    const { token, input } = req;
    const parentSessionId = input.parentSessionId ?? null;

    let projectId = input.projectId;
    let workspaceKind: WorkspaceKind = "project";
    let cwd: string | undefined;

    if (parentSessionId) {
      const parentSummary = this.deps.sessions.summary(parentSessionId);
      projectId = projectId ?? parentSummary.projectId;
      workspaceKind = parentSummary.workspaceKind ?? "project";
      cwd = parentSummary.cwd;
    }

    if (!projectId) {
      throw new GatewayError(
        400,
        "invalid_input",
        "projectId is required when parentSessionId is not provided",
      );
    }

    const project = await this.deps.resolveProject(token, projectId);
    if (!project) {
      throw new GatewayError(404, "project_not_found", `Unknown project ${projectId}`);
    }
    cwd = cwd ?? project.cwd;
    workspaceKind = project.workspaceKind;

    // Idempotent retry by clientRequestId scoped to (parentSessionId, projectId).
    const clientKey = input.clientRequestId
      ? `${parentSessionId ?? "root"}:${projectId}:${input.clientRequestId}`
      : null;
    if (clientKey) {
      const existingId = this.taskIdByClientKey.get(clientKey);
      if (existingId) {
        const existing = this.tasks.get(existingId);
        if (existing) {
          return input.mode === "wait"
            ? this.awaitTask(existing, input.timeoutMs)
            : this.toResult(existing);
        }
      }
    }

    const parentDepth = parentSessionId ? (this.depthBySessionId.get(parentSessionId) ?? 0) : 0;
    const childDepth = parentDepth + 1;
    if (childDepth > this.maxDepth) {
      throw new GatewayError(
        400,
        "delegation_depth_exceeded",
        `Delegation depth ${childDepth} exceeds maximum allowed depth (${this.maxDepth}). Complete the task directly instead of delegating further.`,
      );
    }

    const spec = this.deps.agentById.get(input.target.agentId);
    if (!spec) {
      const enabledIds = [...this.deps.agentById.values()]
        .filter((a) => a.enabled !== false)
        .map((a) => a.id);
      const hint =
        enabledIds.length > 0
          ? ` Enabled harnesses: ${enabledIds.join(", ")}. Call orchestrator_capabilities to inspect available harnesses.`
          : "";
      throw new GatewayError(404, "agent_not_found", `Unknown harness "${input.target.agentId}".${hint}`);
    }
    if (spec.enabled === false) {
      throw new GatewayError(409, "agent_disabled", `${spec.label} is disabled`);
    }
    if (!(await this.deps.isAvailable(spec))) {
      throw new GatewayError(
        409,
        "agent_unavailable",
        `${spec.label} is not installed (${spec.command} not on PATH)`,
      );
    }

    let resolveSettled!: () => void;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });

    const taskId = crypto.randomUUID();
    const role: DelegatedTaskRole = input.role ?? "general";
    const task: ManagedDelegatedTask = {
      taskId,
      parentSessionId,
      childSessionId: null,
      projectId,
      agentId: spec.id,
      agentLabel: spec.label,
      title: firstLineTitle(input.task, input.title),
      role,
      status: "starting",
      summary: null,
      error: null,
      createdAt: new Date().toISOString(),
      completedAt: null,
      depth: childDepth,
      chunks: [],
      settled,
      resolveSettled,
    };

    this.tasks.set(taskId, task);
    if (clientKey) this.taskIdByClientKey.set(clientKey, taskId);

    try {
      const inherited = this.resolveInheritedConfig(parentSessionId, spec.id, input.target);
      const childSession = await this.deps.sessions.create({
        spec,
        projectId,
        workspaceKind,
        cwd,
        token,
        hasSpeckitTools: this.deps.hasSpeckitTools,
        ...(parentSessionId ? { parentSessionId } : {}),
        ...(input.target.launchOptions ? { launchOptions: input.target.launchOptions } : {}),
        ...(inherited.initialModeId ? { initialModeId: inherited.initialModeId } : {}),
        ...(inherited.initialConfigOptions ? { initialConfigOptions: inherited.initialConfigOptions } : {}),
      });

      task.childSessionId = childSession.id;
      this.depthBySessionId.set(childSession.id, childDepth);

      // Parent may have cancelled or deleted while the child harness was still starting.
      if (isTerminalDelegatedTaskStatus(task.status)) {
        try {
          await this.deps.sessions.close(childSession.id);
        } catch {
          // Best-effort cleanup for a child cancelled mid-startup.
        }
        return this.toResult(task);
      }

      task.status = "running";
      if (typeof childSession.rename === "function") {
        childSession.rename(task.title);
      }

      const unsubscribe = childSession.subscribe((event) => {
        this.onChildEvent(task, event);
      });
      task.unsubscribe = unsubscribe;

      const formattedPrompt = formatDelegatedTaskPrompt(input.task, role);
      void childSession
        .prompt(formattedPrompt, [], { autoTitle: false })
        .catch((err: unknown) => {
          this.settleTask(
            task,
            "failed",
            null,
            err instanceof Error ? err.message : String(err),
          );
        });
    } catch (err) {
      this.settleTask(
        task,
        "failed",
        null,
        err instanceof Error ? err.message : String(err),
      );
      if (err instanceof GatewayError) throw err;
      throw new GatewayError(
        502,
        "delegation_start_failed",
        err instanceof Error ? err.message : "Failed to start delegated harness session",
      );
    }

    return input.mode === "wait"
      ? this.awaitTask(task, input.timeoutMs)
      : this.toResult(task);
  }

  get(taskId: string): DelegatedTaskResult {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new GatewayError(404, "task_not_found", `Unknown delegated task ${taskId}`);
    }
    return this.toResult(task);
  }

  list(filter: { parentSessionId?: string; projectId?: string } = {}): DelegatedTaskResult[] {
    const out: DelegatedTaskResult[] = [];
    for (const task of this.tasks.values()) {
      if (filter.parentSessionId && task.parentSessionId !== filter.parentSessionId) continue;
      if (filter.projectId && task.projectId !== filter.projectId) continue;
      out.push(this.toResult(task));
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async cancel(
    taskId: string,
    opts: { reason?: string; notifyParent?: boolean } = {},
  ): Promise<DelegatedTaskCancelResult> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new GatewayError(404, "task_not_found", `Unknown delegated task ${taskId}`);
    }
    if (isTerminalDelegatedTaskStatus(task.status)) {
      return {
        taskId: task.taskId,
        childSessionId: task.childSessionId,
        status: task.status,
        cancelled: false,
      };
    }

    const childId = task.childSessionId;
    if (childId) {
      const live = this.deps.sessions.findLive(childId);
      if (live) {
        try {
          await live.cancel();
        } catch (err) {
          this.log("delegation.cancel.turn_cancel_failed", {
            taskId,
            childSessionId: childId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      try {
        await this.deps.sessions.close(childId);
      } catch (err) {
        this.log("delegation.cancel.close_failed", {
          taskId,
          childSessionId: childId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    this.settleTask(task, "cancelled", null, opts.reason ?? "Cancelled by caller", {
      notifyParent: opts.notifyParent,
    });
    return {
      taskId: task.taskId,
      childSessionId: task.childSessionId,
      status: task.status,
      cancelled: true,
    };
  }

  /**
   * Cancels every active delegated task owned by `parentSessionId` (and recursively any
   * nested tasks spawned by its child sessions).
   */
  async cancelForParent(
    parentSessionId: string,
    opts: { reason?: string; notifyParent?: boolean } = {},
  ): Promise<DelegatedTaskCancelResult[]> {
    const queue = [parentSessionId];
    const visitedParents = new Set<string>(queue);
    const activeTaskIds: string[] = [];

    while (queue.length > 0) {
      const currentParent = queue.shift()!;
      for (const task of this.tasks.values()) {
        if (task.parentSessionId !== currentParent) continue;
        if (task.childSessionId && !visitedParents.has(task.childSessionId)) {
          visitedParents.add(task.childSessionId);
          queue.push(task.childSessionId);
        }
        if (!isTerminalDelegatedTaskStatus(task.status)) {
          activeTaskIds.push(task.taskId);
        }
      }
    }

    if (activeTaskIds.length === 0) return [];
    // Cancel deepest descendants first so child harnesses unwind cleanly.
    const results: DelegatedTaskCancelResult[] = [];
    for (const taskId of activeTaskIds.reverse()) {
      results.push(
        await this.cancel(taskId, {
          reason: opts.reason ?? "Parent session cancelled",
          notifyParent: opts.notifyParent ?? false,
        }),
      );
    }
    return results;
  }

  /** Removes in-memory delegation records linked to deleted parent or child sessions. */
  forgetSessions(sessionIds: Iterable<string>): void {
    const removed = new Set(sessionIds);
    if (removed.size === 0) return;
    const removedTaskIds = new Set<string>();
    for (const [taskId, task] of this.tasks.entries()) {
      if (
        (task.parentSessionId && removed.has(task.parentSessionId)) ||
        (task.childSessionId && removed.has(task.childSessionId))
      ) {
        task.unsubscribe?.();
        task.unsubscribe = undefined;
        this.tasks.delete(taskId);
        removedTaskIds.add(taskId);
      }
    }
    for (const [clientKey, taskId] of this.taskIdByClientKey.entries()) {
      if (removedTaskIds.has(taskId)) {
        this.taskIdByClientKey.delete(clientKey);
      }
    }
    for (const sessionId of removed) {
      this.depthBySessionId.delete(sessionId);
    }
  }

  private async awaitTask(
    task: ManagedDelegatedTask,
    requestedTimeoutMs?: number,
  ): Promise<DelegatedTaskResult> {
    if (isTerminalDelegatedTaskStatus(task.status)) {
      return this.toResult(task);
    }
    const timeoutMs = Math.min(
      MAX_DELEGATE_WAIT_TIMEOUT_MS,
      Math.max(100, requestedTimeoutMs ?? DEFAULT_DELEGATE_WAIT_TIMEOUT_MS),
    );
    let timedOut = false;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, timeoutMs);
      void task.settled.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return this.toResult(task, timedOut && !isTerminalDelegatedTaskStatus(task.status));
  }

  private onChildEvent(task: ManagedDelegatedTask, event: GatewayEvent): void {
    if (isTerminalDelegatedTaskStatus(task.status)) return;

    const chunk = extractTextChunk(event);
    if (chunk !== null) {
      task.chunks.push(chunk);
      return;
    }

    if (event.type === "turn_ended") {
      const summary = task.chunks.join("").trim() || null;
      if (event.stopReason === "cancelled") {
        this.settleTask(task, "cancelled", summary, "Child turn was cancelled");
      } else if (event.stopReason === "error") {
        this.settleTask(task, "failed", summary, "Child harness turn ended with error");
      } else {
        this.settleTask(task, "completed", summary, null);
      }
      return;
    }

    if (event.type === "error") {
      const summary = task.chunks.join("").trim() || null;
      this.settleTask(task, "failed", summary, event.message);
      return;
    }

    if (event.type === "status" && (event.status === "failed" || event.status === "closed")) {
      const summary = task.chunks.join("").trim() || null;
      this.settleTask(
        task,
        event.status === "failed" ? "failed" : "cancelled",
        summary,
        event.message ?? `Child session ${event.status}`,
      );
    }
  }

  private settleTask(
    task: ManagedDelegatedTask,
    status: "completed" | "failed" | "cancelled",
    summary: string | null,
    error: string | null,
    opts: { notifyParent?: boolean } = {},
  ): void {
    if (isTerminalDelegatedTaskStatus(task.status)) return;
    task.status = status;
    task.summary = summary;
    task.error = error;
    task.completedAt = new Date().toISOString();
    task.unsubscribe?.();
    task.unsubscribe = undefined;
    task.resolveSettled();

    // Notify live parent session (mirrors T3 Code's parent completion awareness).
    if (opts.notifyParent !== false && task.parentSessionId) {
      const parent = this.deps.sessions.findLive(task.parentSessionId);
      if (parent) {
        const rawPreview = (summary || error || status).replace(/\s+/g, " ").trim();
        const preview =
          rawPreview.length > 240
            ? `${rawPreview.slice(0, 239).replace(/\s+\S*$/, "").trimEnd()}…`
            : rawPreview;
        parent.postNotice(
          `Delegated task "${task.title}" (${task.agentLabel}, ${task.taskId}) ${status}: ${preview}`,
          status === "failed" ? "warning" : "info",
        );
      }
    }
  }

  private resolveInheritedConfig(
    parentSessionId: string | null,
    targetAgentId: string,
    target: DelegateTaskInput["target"],
  ): {
    initialModeId?: string;
    initialConfigOptions?: Record<string, string | boolean>;
  } {
    const inheritedConfig: Record<string, string | boolean> = {};
    let inheritedModeId: string | undefined;

    if (parentSessionId) {
      const parentRun = this.deps.sessions.findLive(parentSessionId);
      const parentConfig =
        parentRun && typeof parentRun.config === "function" ? parentRun.config() : null;
      if (parentConfig) {
        let parentAgentId: string | null = null;
        try {
          parentAgentId = this.deps.sessions.summary(parentSessionId).agentId ?? null;
        } catch {
          parentAgentId = null;
        }
        const isSameHarness = parentAgentId !== null && parentAgentId === targetAgentId;

        if (isSameHarness && parentConfig.modes?.currentModeId) {
          inheritedModeId = parentConfig.modes.currentModeId;
        }

        for (const opt of parentConfig.configOptions) {
          if (opt.currentValue === undefined) continue;
          const isModel = opt.category === "model" || opt.id === "model";
          const isEffort =
            opt.category === "thought_level" || opt.id === "effort" || opt.id === "thought_level";
          if (isSameHarness) {
            inheritedConfig[opt.id] = opt.currentValue;
          } else if (isModel && typeof opt.currentValue === "string") {
            // For cross-harness delegation, pass canonical `"model"` key so the child resolves it by category.
            // Prefer a choice's value, or its human-readable name if the value is an opaque identifier.
            let candidate = opt.currentValue;
            if (opt.type === "select" && /^[0-9]+$/.test(candidate.trim())) {
              const flatChoices = opt.options.flatMap((entry) => ("group" in entry ? entry.options : [entry]));
              const activeChoice = flatChoices.find((c) => c.value === candidate);
              if (activeChoice?.name) candidate = activeChoice.name;
            }
            inheritedConfig.model = candidate;
          } else if (isEffort && typeof opt.currentValue === "string") {
            inheritedConfig.thought_level = opt.currentValue;
          }
        }
      }
    }

    const mergedConfig: Record<string, string | boolean> = {
      ...inheritedConfig,
      ...(target.configOptions ?? {}),
      ...(target.model && !target.configOptions?.model ? { model: target.model } : {}),
    };
    const finalModeId = target.modeId ?? inheritedModeId;

    return {
      ...(finalModeId ? { initialModeId: finalModeId } : {}),
      ...(Object.keys(mergedConfig).length > 0 ? { initialConfigOptions: mergedConfig } : {}),
    };
  }

  private toResult(task: ManagedDelegatedTask, waitTimedOut = false): DelegatedTaskResult {
    const terminal = isTerminalDelegatedTaskStatus(task.status);
    return {
      taskId: task.taskId,
      parentSessionId: task.parentSessionId,
      childSessionId: task.childSessionId,
      projectId: task.projectId,
      agentId: task.agentId,
      agentLabel: task.agentLabel,
      title: task.title,
      role: task.role,
      status: task.status,
      workState: terminal ? "result_available" : "working",
      summary: task.summary,
      error: task.error,
      ...(waitTimedOut ? { waitTimedOut: true } : {}),
      createdAt: task.createdAt,
      completedAt: task.completedAt,
    };
  }
}

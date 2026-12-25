import {
  client,
  methods,
  PROTOCOL_VERSION,
  type ClientConnection,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import type { AgentSpec } from "./agents.js";
import { DEFAULT_TITLE_GEN_DELAY_MS, DEFAULT_TITLE_GEN_TIMEOUT_MS } from "./config.js";
import {
  GATEWAY_VERSION,
  readReopenCapabilities,
  type AgentConnector,
  type AgentLink,
} from "./session.js";
import { buildTitlePrompt, sanitizeGeneratedTitle, type TitlePromptTurn } from "./titles.js";

export const TITLE_COLLECT_MAX_BYTES = 4_096;
export const TITLE_DELETE_CLEANUP_TIMEOUT_MS = 2_000;
export const MAX_CONCURRENT_TITLE_JOBS = 2;

export type TitleJobReason = "initial" | "refinement" | "regenerate";

export interface ActiveTitleJob {
  sessionId: string;
  generationId: number;
  reason: TitleJobReason;
  controller: AbortController;
  delayTimer: NodeJS.Timeout | null;
  startedAtMs: number;
}

export type TitleGenerationFailureCode =
  | "timeout"
  | "aborted"
  | "failed"
  | "invalid_output"
  | "sandbox_not_running";

export type TitleGenerationOutcome =
  | { ok: true; title: string; durationMs: number }
  | { ok: false; code: TitleGenerationFailureCode; message: string; durationMs: number };

export interface GenerateTitleRequest {
  sessionId: string;
  spec: AgentSpec;
  cwd: string;
  turns: readonly TitlePromptTurn[];
  reason: TitleJobReason;
  sandboxName?: string | null;
  delayMs?: number;
  timeoutMs?: number;
}

export interface TitleGeneratorOptions {
  connector: AgentConnector;
  /** Execute an ephemeral agent inside an already-running Docker sandbox (fail-closed). */
  sandboxExec?: (spec: AgentSpec, cwd: string, sandboxName: string) => Promise<AgentLink>;
  defaultDelayMs?: number;
  defaultTimeoutMs?: number;
  maxConcurrent?: number;
  /** Structured observability logger; receives metadata only (never raw prompts or titles). */
  log?: (message: string, details: Record<string, unknown>) => void;
}

export class SandboxNotRunningError extends Error {
  readonly code = "sandbox_not_running" as const;
}

function invokeConnector(connector: AgentConnector, spec: AgentSpec, cwd: string): AgentLink | Promise<AgentLink> {
  return typeof connector === "function" ? connector(spec, cwd) : connector.connect(spec, cwd);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSandboxNotRunningError(error: unknown): boolean {
  if (error instanceof SandboxNotRunningError) return true;
  if (error !== null && typeof error === "object" && (error as { code?: unknown }).code === "sandbox_not_running") {
    return true;
  }
  return false;
}

interface SemaphoreWaiter {
  resolve: () => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

/**
 * Isolated, bounded background title generator (research R2, data-model.md §3).
 * Runs one ephemeral ACP process per job with empty capabilities, zero MCP servers,
 * auto-cancelled permissions/elicitations, 4 KiB output cap, global concurrency cap,
 * best-effort `session/delete` cleanup, and unconditional process disposal.
 */
export class TitleGenerator {
  private readonly activeJobs = new Map<string, ActiveTitleJob>();
  private readonly generationSeq = new Map<string, number>();
  private readonly waitQueue: SemaphoreWaiter[] = [];
  private runningCount = 0;
  private readonly defaultDelayMs: number;
  private readonly defaultTimeoutMs: number;
  private readonly maxConcurrent: number;

  constructor(private readonly options: TitleGeneratorOptions) {
    this.defaultDelayMs = options.defaultDelayMs ?? DEFAULT_TITLE_GEN_DELAY_MS;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TITLE_GEN_TIMEOUT_MS;
    this.maxConcurrent = options.maxConcurrent ?? MAX_CONCURRENT_TITLE_JOBS;
  }

  hasActiveJob(sessionId: string): boolean {
    return this.activeJobs.has(sessionId);
  }

  currentGeneration(sessionId: string): number {
    return this.generationSeq.get(sessionId) ?? 0;
  }

  /** Cancel any pending grace timer or in-flight helper for `sessionId` and advance its generationId. */
  cancel(sessionId: string): number {
    const nextGen = (this.generationSeq.get(sessionId) ?? 0) + 1;
    this.generationSeq.set(sessionId, nextGen);
    const existing = this.activeJobs.get(sessionId);
    if (existing) {
      if (existing.delayTimer) {
        clearTimeout(existing.delayTimer);
        existing.delayTimer = null;
      }
      this.activeJobs.delete(sessionId);
      existing.controller.abort();
    }
    return nextGen;
  }

  /** Abort all pending and running jobs (used during gateway shutdown). */
  cancelAll(): void {
    for (const sessionId of [...this.activeJobs.keys()]) {
      this.cancel(sessionId);
    }
  }

  /** Schedule an asynchronous background title job (after grace delay) with a completion callback. */
  schedule(
    request: GenerateTitleRequest,
    onComplete: (result: TitleGenerationOutcome, generationId: number) => void,
  ): ActiveTitleJob {
    const generationId = this.cancel(request.sessionId);
    const job: ActiveTitleJob = {
      sessionId: request.sessionId,
      generationId,
      reason: request.reason,
      controller: new AbortController(),
      delayTimer: null,
      startedAtMs: Date.now(),
    };
    this.activeJobs.set(request.sessionId, job);

    const delayMs = request.delayMs ?? this.defaultDelayMs;
    const launch = () => {
      job.delayTimer = null;
      if (job.controller.signal.aborted || this.currentGeneration(request.sessionId) !== generationId) return;
      void this.executeJob(job, request).then((result) => {
        if (this.currentGeneration(request.sessionId) !== generationId) return;
        onComplete(result, generationId);
      });
    };

    if (delayMs > 0) {
      job.delayTimer = setTimeout(launch, delayMs);
      job.delayTimer.unref?.();
    } else {
      launch();
    }
    return job;
  }

  /** Run an immediate (0 ms delay) isolated title generation job and await its outcome. */
  async generateNow(request: GenerateTitleRequest): Promise<TitleGenerationOutcome> {
    const generationId = this.cancel(request.sessionId);
    const job: ActiveTitleJob = {
      sessionId: request.sessionId,
      generationId,
      reason: request.reason,
      controller: new AbortController(),
      delayTimer: null,
      startedAtMs: Date.now(),
    };
    this.activeJobs.set(request.sessionId, job);
    return this.executeJob(job, { ...request, delayMs: 0 });
  }

  private acquireSlot(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new Error("aborted"));
    if (this.runningCount < this.maxConcurrent) {
      this.runningCount += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = this.waitQueue.indexOf(waiter);
        if (idx >= 0) this.waitQueue.splice(idx, 1);
        reject(new Error("aborted"));
      };
      const waiter: SemaphoreWaiter = {
        resolve: () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        },
        reject: (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
        cleanup: () => signal.removeEventListener("abort", onAbort),
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.waitQueue.push(waiter);
    });
  }

  private releaseSlot(): void {
    const next = this.waitQueue.shift();
    if (next) {
      next.resolve();
      return;
    }
    this.runningCount = Math.max(0, this.runningCount - 1);
  }

  private async executeJob(job: ActiveTitleJob, request: GenerateTitleRequest): Promise<TitleGenerationOutcome> {
    const startedAtMs = Date.now();
    const timeoutMs = request.timeoutMs ?? this.defaultTimeoutMs;
    const isSandboxed = Boolean(request.sandboxName);
    const runController = new AbortController();
    let timedOut = false;

    const onJobAbort = () => runController.abort();
    if (job.controller.signal.aborted) {
      runController.abort();
    } else {
      job.controller.signal.addEventListener("abort", onJobAbort, { once: true });
    }

    const deadlineTimer = setTimeout(() => {
      timedOut = true;
      runController.abort();
    }, timeoutMs);
    deadlineTimer.unref?.();

    let acquired = false;
    let link: AgentLink | null = null;
    let connection: ClientConnection | null = null;
    let acpSessionId: string | null = null;
    let canDelete = false;
    let result: TitleGenerationOutcome;

    try {
      if (isSandboxed && !this.options.sandboxExec) {
        result = {
          ok: false,
          code: "sandbox_not_running",
          message: "Sandboxed title generation is unavailable.",
          durationMs: Date.now() - startedAtMs,
        };
        return result;
      }

      await this.acquireSlot(runController.signal);
      acquired = true;

      if (runController.signal.aborted) {
        result = {
          ok: false,
          code: timedOut ? "timeout" : "aborted",
          message: timedOut ? `Timed out after ${timeoutMs} ms` : "Cancelled",
          durationMs: Date.now() - startedAtMs,
        };
        return result;
      }

      const rawLink = request.sandboxName
        ? await this.options.sandboxExec!(request.spec, request.cwd, request.sandboxName)
        : await invokeConnector(this.options.connector, request.spec, request.cwd);
      link = rawLink;

      let collectedText = "";
      let collectedBytes = 0;

      const app = client({ name: "speckit-acp-title" })
        .onNotification(methods.client.session.update, (ctx) => {
          const { update } = ctx.params as SessionNotification;
          if (update.sessionUpdate !== "agent_message_chunk") return;
          if (update.content.type !== "text") return;
          if (collectedBytes >= TITLE_COLLECT_MAX_BYTES) return;
          const chunk = update.content.text;
          const chunkBytes = Buffer.byteLength(chunk, "utf8");
          if (collectedBytes + chunkBytes <= TITLE_COLLECT_MAX_BYTES) {
            collectedText += chunk;
            collectedBytes += chunkBytes;
          } else {
            const remaining = TITLE_COLLECT_MAX_BYTES - collectedBytes;
            collectedText += Buffer.from(chunk, "utf8").subarray(0, remaining).toString("utf8");
            collectedBytes = TITLE_COLLECT_MAX_BYTES;
          }
        })
        .onRequest(methods.client.session.requestPermission, () => ({
          outcome: { outcome: "cancelled" as const },
        }))
        .onRequest(methods.client.elicitation.create, () => ({
          action: "cancel" as const,
        }));

      connection = link.kind === "stream" ? app.connect(link.stream) : app.connect(link.agent);
      const activeConn = connection;

      const raceWithAbort = <T>(promise: Promise<T>): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          if (runController.signal.aborted) {
            reject(new Error(timedOut ? "timeout" : "aborted"));
            return;
          }
          const abortHandler = () => {
            if (acpSessionId) {
              void activeConn.agent
                .notify(methods.agent.session.cancel, { sessionId: acpSessionId })
                .catch(() => {});
            }
            reject(new Error(timedOut ? "timeout" : "aborted"));
          };
          runController.signal.addEventListener("abort", abortHandler, { once: true });
          promise.then(
            (value) => {
              runController.signal.removeEventListener("abort", abortHandler);
              resolve(value);
            },
            (err) => {
              runController.signal.removeEventListener("abort", abortHandler);
              reject(err);
            },
          );
        });

      const init = await raceWithAbort(
        activeConn.agent.request(methods.agent.initialize, {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: { name: "speckit-acp", title: "Spec Kit Studio", version: GATEWAY_VERSION },
        }),
      );
      canDelete = readReopenCapabilities(init.agentCapabilities).canDelete;

      const created = await raceWithAbort(
        activeConn.agent.request(methods.agent.session.new, {
          cwd: request.cwd,
          mcpServers: [],
        }),
      );
      acpSessionId = created.sessionId;

      const promptText = buildTitlePrompt(request.turns);
      await raceWithAbort(
        activeConn.agent.request(methods.agent.session.prompt, {
          sessionId: acpSessionId,
          prompt: [{ type: "text", text: promptText }],
        }),
      );

      if (runController.signal.aborted) {
        result = {
          ok: false,
          code: timedOut ? "timeout" : "aborted",
          message: timedOut ? `Timed out after ${timeoutMs} ms` : "Cancelled",
          durationMs: Date.now() - startedAtMs,
        };
        return result;
      }

      const sanitized = sanitizeGeneratedTitle(collectedText);
      if (!sanitized) {
        result = {
          ok: false,
          code: "invalid_output",
          message: "Agent returned unusable title output.",
          durationMs: Date.now() - startedAtMs,
        };
        return result;
      }

      result = { ok: true, title: sanitized, durationMs: Date.now() - startedAtMs };
      return result;
    } catch (error) {
      const durationMs = Date.now() - startedAtMs;
      if (isSandboxNotRunningError(error)) {
        result = { ok: false, code: "sandbox_not_running", message: describeError(error), durationMs };
      } else if (timedOut) {
        result = { ok: false, code: "timeout", message: `Timed out after ${timeoutMs} ms`, durationMs };
      } else if (runController.signal.aborted || job.controller.signal.aborted) {
        result = { ok: false, code: "aborted", message: "Cancelled", durationMs };
      } else {
        result = { ok: false, code: "failed", message: describeError(error), durationMs };
      }
      return result;
    } finally {
      clearTimeout(deadlineTimer);
      job.controller.signal.removeEventListener("abort", onJobAbort);

      if (connection && acpSessionId && canDelete && !runController.signal.aborted) {
        let cleanupTimer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            connection.agent.request(methods.agent.session.delete, { sessionId: acpSessionId }),
            new Promise<void>((resolve) => {
              cleanupTimer = setTimeout(resolve, TITLE_DELETE_CLEANUP_TIMEOUT_MS);
              cleanupTimer.unref?.();
            }),
          ]);
        } catch {
          // Best-effort cleanup only; never fail a completed title because delete failed.
        } finally {
          clearTimeout(cleanupTimer);
        }
      }

      connection?.close();
      link?.dispose();
      if (acquired) this.releaseSlot();
      if (this.activeJobs.get(request.sessionId)?.generationId === job.generationId) {
        this.activeJobs.delete(request.sessionId);
      }

      // Structured log excludes raw prompt text and title contents (Constitution Principle VI).
      this.options.log?.("title_generation", {
        sessionId: request.sessionId,
        agentId: request.spec.id,
        reason: request.reason,
        outcome: result!.ok ? "ok" : result!.code,
        durationMs: result!.durationMs,
        sandboxed: isSandboxed,
      });
    }
  }
}

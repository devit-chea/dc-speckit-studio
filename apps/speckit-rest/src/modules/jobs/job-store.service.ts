import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import type { Envelope } from "@speckit-studio/specify-cli";

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "timeout" | "interrupted";

const FINISHED: ReadonlySet<JobStatus> = new Set(["succeeded", "failed", "cancelled", "timeout", "interrupted"]);

export interface JobControl {
  signal: AbortSignal;
  log: (stream: "stdout" | "stderr", text: string) => void;
  markRunning: () => void;
}

export interface JobView {
  id: string;
  command: string;
  project?: string;
  status: JobStatus;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  result?: Envelope;
  log?: string;
  /** True when the job executed inside a Docker Sandbox. */
  sandboxed?: boolean;
  /** Throwaway sandbox name. */
  sandboxName?: string;
}

interface Job {
  view: JobView;
  log: string;
  abort: AbortController;
  emitter: EventEmitter;
}

interface PersistedJob {
  view: JobView;
  log: string;
}

@Injectable()
export class JobStore implements OnApplicationShutdown {
  private jobs = new Map<string, Job>();
  private readonly persistPath: string | undefined;

  constructor(
    private readonly maxJobs = 200,
    private readonly maxLogChars = 1024 * 1024,
    persistPath?: string,
  ) {
    this.persistPath = persistPath ? path.resolve(persistPath) : undefined;
    if (this.persistPath) this.load();
  }

  onApplicationShutdown(): void {
    this.cancelAll();
  }

  private load(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.persistPath, "utf8")) as PersistedJob[];
      if (!Array.isArray(raw)) return;
      const now = new Date().toISOString();
      let dirty = false;
      for (const item of raw.slice(-this.maxJobs)) {
        if (!item?.view?.id) continue;
        const view: JobView = { ...item.view };
        if (!FINISHED.has(view.status)) {
          view.status = "interrupted";
          view.finishedAt = now;
          dirty = true;
        }
        const emitter = new EventEmitter();
        emitter.setMaxListeners(50);
        this.jobs.set(view.id, {
          view,
          log: typeof item.log === "string" ? item.log.slice(-this.maxLogChars) : "",
          abort: new AbortController(),
          emitter,
        });
      }
      if (dirty) this.save();
    } catch {
      /* ignore corrupt persisted state rather than blocking startup */
    }
  }

  private save(): void {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true, mode: 0o700 });
      const payload: PersistedJob[] = [...this.jobs.values()].map((j) => ({
        view: j.view,
        log: j.log.slice(-64 * 1024),
      }));
      const tmp = `${this.persistPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 });
      fs.renameSync(tmp, this.persistPath);
    } catch {
      /* best-effort persistence */
    }
  }

  create(
    meta: { command: string; project?: string; sandboxed?: boolean; sandboxName?: string },
    work: (ctl: JobControl) => Promise<Envelope>,
  ): JobView {
    const id = crypto.randomUUID();
    const job: Job = {
      view: {
        id,
        command: meta.command,
        ...(meta.project ? { project: meta.project } : {}),
        ...(meta.sandboxed !== undefined ? { sandboxed: meta.sandboxed } : {}),
        ...(meta.sandboxName ? { sandboxName: meta.sandboxName } : {}),
        status: "queued",
        createdAt: new Date().toISOString(),
      },
      log: "",
      abort: new AbortController(),
      emitter: new EventEmitter(),
    };
    job.emitter.setMaxListeners(50);
    this.jobs.set(id, job);
    this.evict();
    this.save();

    const ctl: JobControl = {
      signal: job.abort.signal,
      log: (stream, text) => {
        job.log += text;
        if (job.log.length > this.maxLogChars) job.log = job.log.slice(-this.maxLogChars);
        job.emitter.emit("log", { stream, text });
      },
      markRunning: () => {
        if (job.view.status !== "queued") return;
        job.view.status = "running";
        job.view.startedAt = new Date().toISOString();
        this.save();
        job.emitter.emit("status", this.snapshot(job, false));
      },
    };

    // Start on a later tick so the caller can respond with the queued view first.
    setImmediate(() => {
      work(ctl).then(
        (env) => this.finish(job, env),
        (err: unknown) =>
          this.finish(job, {
            ok: false,
            command: meta.command,
            argv: [],
            exitCode: null,
            format: "text",
            durationMs: 0,
            error: { code: "internal_error", message: err instanceof Error ? err.message : String(err) },
          }),
      );
    });
    return this.snapshot(job, false);
  }

  private finish(job: Job, env: Envelope): void {
    const code = env.error?.code;
    job.view.status = env.ok
      ? "succeeded"
      : code === "cancelled"
        ? "cancelled"
        : code === "timeout"
          ? "timeout"
          : "failed";
    job.view.finishedAt = new Date().toISOString();
    job.view.exitCode = env.exitCode;
    job.view.result = env;
    this.save();
    job.emitter.emit("done", this.snapshot(job, false));
  }

  private snapshot(job: Job, withLog: boolean): JobView {
    return { ...job.view, ...(withLog ? { log: job.log } : {}) };
  }

  private evict(): void {
    if (this.jobs.size <= this.maxJobs) return;
    for (const [id, job] of this.jobs) {
      if (this.jobs.size <= this.maxJobs) break;
      if (FINISHED.has(job.view.status)) this.jobs.delete(id);
    }
  }

  get(id: string, withLog = true): JobView | undefined {
    const job = this.jobs.get(id);
    return job ? this.snapshot(job, withLog) : undefined;
  }

  list(limit = 50): JobView[] {
    return [...this.jobs.values()]
      .map((j) => this.snapshot(j, false))
      .reverse()
      .slice(0, limit);
  }

  isFinished(id: string): boolean {
    const j = this.jobs.get(id);
    return !j || FINISHED.has(j.view.status);
  }

  /** Request cancellation. Returns false if the job is unknown or already finished. */
  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job || FINISHED.has(job.view.status)) return false;
    job.abort.abort();
    return true;
  }

  cancelAll(): void {
    for (const job of this.jobs.values()) {
      if (!FINISHED.has(job.view.status)) job.abort.abort();
    }
  }

  /** Subscribe to live events; returns an unsubscribe function. */
  subscribe(
    id: string,
    handlers: {
      log: (e: { stream: "stdout" | "stderr"; text: string }) => void;
      status: (v: JobView) => void;
      done: (v: JobView) => void;
    },
  ): (() => void) | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    job.emitter.on("log", handlers.log);
    job.emitter.on("status", handlers.status);
    job.emitter.on("done", handlers.done);
    return () => {
      job.emitter.off("log", handlers.log);
      job.emitter.off("status", handlers.status);
      job.emitter.off("done", handlers.done);
    };
  }
}

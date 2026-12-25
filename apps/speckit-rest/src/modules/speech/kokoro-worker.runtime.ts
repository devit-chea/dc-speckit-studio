import fs from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import {
  REQUIRED_KOKORO_MODEL_FILES,
  SPEECH_DEFAULT_SPEED,
  SPEECH_DEFAULT_VOICE,
  SPEECH_DTYPE,
  SPEECH_MAX_PENDING_JOBS,
  SPEECH_PROBE_TIMEOUT_MS,
  SPEECH_SAMPLE_RATE,
  SPEECH_SYNTHESIS_TIMEOUT_MS,
  SpeechRuntimeError,
  type KokoroSpeechAudio,
  type KokoroSpeechProbe,
  type KokoroSpeechRuntime,
} from "./speech.runtime.js";
import { modelGuidance } from "./speech-errors.js";
import type { KokoroWorkerInit, KokoroWorkerRequest, KokoroWorkerResponse } from "./kokoro.worker.js";

export interface SpeechWorkerLike {
  on(event: "message", listener: (message: unknown) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  on(event: "exit", listener: (code: number) => void): void;
  postMessage(message: unknown, transfer?: readonly unknown[]): void;
  terminate(): Promise<number> | number | void;
}

export type SpeechWorkerFactory = (url: URL, init: KokoroWorkerInit) => SpeechWorkerLike;

export interface KokoroWorkerRuntimeOptions {
  modelDir: string;
  workerFactory?: SpeechWorkerFactory;
  probeTimeoutMs?: number;
  synthesisTimeoutMs?: number;
  maxPendingJobs?: number;
}

export function buildKokoroWorkerConfig(modelDir: string): KokoroWorkerInit {
  const resolved = path.resolve(modelDir);
  return {
    modelDir: resolved,
    localModelPath: path.dirname(resolved),
    modelId: path.basename(resolved),
    voice: SPEECH_DEFAULT_VOICE,
    speed: SPEECH_DEFAULT_SPEED,
    dtype: SPEECH_DTYPE,
  };
}

/** Resolve the sibling worker file for both tsx dev (.ts) and tsc build (.js). */
export function resolveKokoroWorkerUrl(moduleUrl: string): URL {
  const url = new URL(moduleUrl);
  const extension = url.pathname.endsWith(".ts") ? ".ts" : ".js";
  url.pathname = url.pathname.replace(/kokoro-worker\.runtime\.(ts|js)$/, `kokoro.worker${extension}`);
  return url;
}

interface PendingJob {
  id: number;
  text: string;
  voice?: string;
  speed?: number;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "timed_out";
  deadlineAt: number;
  timer: NodeJS.Timeout;
  signal?: AbortSignal;
  abortListener?: () => void;
  resolve: (audio: KokoroSpeechAudio) => void;
  reject: (error: Error) => void;
}

const defaultWorkerFactory: SpeechWorkerFactory = (url, init) =>
  new Worker(url, { workerData: init }) as unknown as SpeechWorkerLike;

function toInt16Array(buffer: ArrayBuffer): Int16Array {
  return new Int16Array(buffer);
}

export class KokoroWorkerRuntime implements KokoroSpeechRuntime {
  private readonly init: KokoroWorkerInit;
  private readonly workerFactory: SpeechWorkerFactory;
  private readonly probeTimeoutMs: number;
  private readonly synthesisTimeoutMs: number;
  private readonly maxPendingJobs: number;
  private worker: SpeechWorkerLike | null = null;
  private workerGeneration = 0;
  private running: PendingJob | null = null;
  private readonly queue: PendingJob[] = [];
  private nextJobId = 1;
  private disposed = false;

  constructor(options: KokoroWorkerRuntimeOptions) {
    this.init = buildKokoroWorkerConfig(options.modelDir);
    this.workerFactory = options.workerFactory ?? defaultWorkerFactory;
    this.probeTimeoutMs = options.probeTimeoutMs ?? SPEECH_PROBE_TIMEOUT_MS;
    this.synthesisTimeoutMs = options.synthesisTimeoutMs ?? SPEECH_SYNTHESIS_TIMEOUT_MS;
    this.maxPendingJobs = options.maxPendingJobs ?? SPEECH_MAX_PENDING_JOBS;
  }

  get workerConfig(): KokoroWorkerInit {
    return { ...this.init };
  }

  async probe(options: { signal?: AbortSignal } = {}): Promise<KokoroSpeechProbe> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | null = null;
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener("abort", onExternalAbort, { once: true });
    try {
      const probePromise = this.checkModelFiles(controller.signal);
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new SpeechRuntimeError("speech_unavailable", "probe timeout"));
        }, this.probeTimeoutMs);
        timer.unref?.();
      });
      return await Promise.race([probePromise, timeoutPromise]);
    } catch (error) {
      if (error instanceof SpeechRuntimeError) {
        return { available: false, reason: "speech_unavailable", guidance: modelGuidance(this.init.modelDir) };
      }
      return { available: false, reason: "speech_unavailable", guidance: modelGuidance(this.init.modelDir) };
    } finally {
      if (timer !== null) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  private async checkModelFiles(signal: AbortSignal): Promise<KokoroSpeechProbe> {
    if (signal.aborted) throw new SpeechRuntimeError("speech_unavailable", "probe aborted");
    try {
      const stat = await fs.stat(this.init.modelDir);
      if (!stat.isDirectory()) {
        return { available: false, reason: "speech_model_missing", guidance: modelGuidance(this.init.modelDir) };
      }
    } catch {
      return { available: false, reason: "speech_model_missing", guidance: modelGuidance(this.init.modelDir) };
    }
    for (const relativePath of REQUIRED_KOKORO_MODEL_FILES) {
      if (signal.aborted) throw new SpeechRuntimeError("speech_unavailable", "probe aborted");
      try {
        const fileStat = await fs.stat(path.join(this.init.modelDir, relativePath));
        if (!fileStat.isFile() || fileStat.size <= 0) {
          return { available: false, reason: "speech_model_missing", guidance: modelGuidance(this.init.modelDir) };
        }
      } catch {
        return { available: false, reason: "speech_model_missing", guidance: modelGuidance(this.init.modelDir) };
      }
    }
    return {
      available: true,
      voice: SPEECH_DEFAULT_VOICE,
      speed: SPEECH_DEFAULT_SPEED,
      sampleRate: SPEECH_SAMPLE_RATE,
    };
  }

  synthesize(options: { text: string; signal?: AbortSignal; voice?: string; speed?: number }): Promise<KokoroSpeechAudio> {
    if (this.disposed) {
      return Promise.reject(new SpeechRuntimeError("speech_unavailable", "runtime disposed"));
    }
    if (options.signal?.aborted) {
      return Promise.reject(new SpeechRuntimeError("speech_cancelled", "cancelled"));
    }
    if (this.queue.length >= this.maxPendingJobs) {
      return Promise.reject(new SpeechRuntimeError("speech_busy", "queue full"));
    }
    return new Promise<KokoroSpeechAudio>((resolve, reject) => {
      const job: PendingJob = {
        id: this.nextJobId++,
        text: options.text,
        ...(options.voice !== undefined ? { voice: options.voice } : {}),
        ...(options.speed !== undefined ? { speed: options.speed } : {}),
        status: "queued",
        deadlineAt: Date.now() + this.synthesisTimeoutMs,
        timer: setTimeout(() => {}, 1),
        signal: options.signal,
        resolve,
        reject,
      };
      clearTimeout(job.timer);
      job.timer = setTimeout(() => this.handleTimeout(job), this.synthesisTimeoutMs);
      job.timer.unref?.();
      if (options.signal) {
        job.abortListener = () => this.handleAbort(job);
        options.signal.addEventListener("abort", job.abortListener, { once: true });
      }
      this.queue.push(job);
      this.pump();
    });
  }

  private ensureWorker(): SpeechWorkerLike {
    if (this.worker) return this.worker;
    const generation = ++this.workerGeneration;
    const url = resolveKokoroWorkerUrl(import.meta.url);
    const worker = this.workerFactory(url, { ...this.init });
    this.worker = worker;
    worker.on("message", (raw) => {
      if (generation !== this.workerGeneration) return;
      this.handleWorkerMessage(raw as KokoroWorkerResponse);
    });
    worker.on("error", () => {
      if (generation !== this.workerGeneration) return;
      this.handleWorkerFailure();
    });
    worker.on("exit", (code) => {
      if (generation !== this.workerGeneration) return;
      if (code !== 0) this.handleWorkerFailure();
      else if (this.running) {
        this.worker = null;
        this.handleWorkerFailure();
      }
    });
    return worker;
  }

  private pump(): void {
    if (this.running || this.queue.length === 0 || this.disposed) return;
    const job = this.queue.shift()!;
    job.status = "running";
    job.deadlineAt = Date.now() + this.synthesisTimeoutMs;
    this.running = job;
    try {
      const worker = this.ensureWorker();
      const request: KokoroWorkerRequest = {
        id: job.id,
        type: "synthesize",
        text: job.text,
        ...(job.voice !== undefined ? { voice: job.voice } : {}),
        ...(job.speed !== undefined ? { speed: job.speed } : {}),
      };
      worker.postMessage(request);
    } catch {
      this.settleFailure(job, new SpeechRuntimeError("speech_unavailable", "worker start failed"));
    }
  }

  private handleWorkerMessage(message: KokoroWorkerResponse): void {
    const job = this.running;
    if (!job || !message || message.id !== job.id) return;
    if (message.type === "result") {
      const audio: KokoroSpeechAudio = {
        pcm: toInt16Array(message.pcm),
        sampleRate: message.sampleRate,
        durationMs: message.durationMs,
      };
      job.status = "succeeded";
      this.finishJob(job);
      job.resolve(audio);
      this.pump();
      return;
    }
    const error =
      message.code === "speech_unavailable"
        ? new SpeechRuntimeError("speech_unavailable", "worker unavailable")
        : new SpeechRuntimeError("speech_failed", "worker failed");
    this.settleFailure(job, error);
  }

  private handleWorkerFailure(): void {
    this.worker = null;
    const job = this.running;
    if (job) {
      this.settleFailure(job, new SpeechRuntimeError("speech_failed", "worker crashed"));
    }
  }

  private settleFailure(job: PendingJob, error: SpeechRuntimeError): void {
    const wasRunning = this.running === job;
    job.status = error.code === "speech_timeout" ? "timed_out" : error.code === "speech_cancelled" ? "cancelled" : "failed";
    this.finishJob(job);
    job.reject(error);
    if (wasRunning) this.pump();
  }

  private finishJob(job: PendingJob): void {
    clearTimeout(job.timer);
    if (job.signal && job.abortListener) {
      job.signal.removeEventListener("abort", job.abortListener);
    }
    if (this.running === job) this.running = null;
  }

  private async killWorker(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    this.workerGeneration += 1;
    if (worker) {
      try {
        await Promise.resolve(worker.terminate());
      } catch {
        // Worker already gone; nothing else to clean up.
      }
    }
  }

  private handleTimeout(job: PendingJob): void {
    if (job.status !== "queued" && job.status !== "running") return;
    const isRunning = this.running === job;
    if (job.status === "queued") {
      const index = this.queue.indexOf(job);
      if (index >= 0) this.queue.splice(index, 1);
    }
    if (isRunning) {
      this.running = null;
      void this.killWorker();
    }
    job.status = "timed_out";
    this.finishJob(job);
    job.reject(new SpeechRuntimeError("speech_timeout", "synthesis timeout"));
    this.pump();
  }

  private handleAbort(job: PendingJob): void {
    if (job.status !== "queued" && job.status !== "running") return;
    const isRunning = this.running === job;
    if (job.status === "queued") {
      const index = this.queue.indexOf(job);
      if (index >= 0) this.queue.splice(index, 1);
    }
    if (isRunning) {
      this.running = null;
      void this.killWorker();
    }
    job.status = "cancelled";
    this.finishJob(job);
    job.reject(new SpeechRuntimeError("speech_cancelled", "cancelled"));
    this.pump();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const jobs = [...(this.running ? [this.running] : []), ...this.queue.splice(0)];
    this.running = null;
    for (const job of jobs) {
      if (job.status !== "queued" && job.status !== "running") continue;
      job.status = "cancelled";
      this.finishJob(job);
      job.reject(new SpeechRuntimeError("speech_cancelled", "runtime disposed"));
    }
    await this.killWorker();
  }
}

export interface SpeechAudioSink {
  /** Create/resume the AudioContext synchronously inside the user activation window. */
  unlock(): Promise<void>;
  playSegment(pcm: Int16Array, sampleRate: number, signal: AbortSignal): Promise<"ended" | "stopped">;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): void;
  dispose(): void;
  /**
   * Attempt to start audio without a user gesture (used when restoring playback after a
   * page reload). Resolves false when the browser keeps the context suspended.
   */
  tryAutoResume?(): Promise<boolean>;
}

export function isWebAudioSupported(): boolean {
  if (typeof window === "undefined") return false;
  const audioWindow = window as unknown as {
    AudioContext?: unknown;
    webkitAudioContext?: unknown;
    AudioBuffer?: unknown;
  };
  return typeof (audioWindow.AudioContext ?? audioWindow.webkitAudioContext) === "function" && typeof audioWindow.AudioBuffer === "function";
}

function audioError(message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code: "audio_output_unavailable" });
}

type AudioContextCtor = new () => AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const audioWindow = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const ctor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  return typeof ctor === "function" ? ctor : null;
}

export class WebAudioSink implements SpeechAudioSink {
  private context: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private currentResolve: ((result: "ended" | "stopped") => void) | null = null;
  private generation = 0;
  private disposed = false;

  private ensureContext(): AudioContext {
    if (this.disposed) throw audioError("Audio output is not available");
    if (this.context && this.context.state !== "closed") return this.context;
    const Ctor = getAudioContextCtor();
    if (!Ctor) throw audioError("Web Audio is not supported in this browser");
    try {
      const context = new Ctor();
      this.context = context;
      context.addEventListener?.("statechange", () => {
        if (context.state === "closed" && !this.disposed) {
          this.resolveCurrent("stopped");
        }
      });
      return context;
    } catch {
      throw audioError("Audio output is not available");
    }
  }

  unlock(): Promise<void> {
    // Context creation/resume must begin synchronously in the click handler before any await.
    let context: AudioContext;
    try {
      context = this.ensureContext();
    } catch (error) {
      return Promise.reject(error);
    }
    if (context.state === "suspended") {
      return context.resume().catch(() => {
        throw audioError("Audio output is not available");
      });
    }
    return Promise.resolve();
  }

  async tryAutoResume(): Promise<boolean> {
    let context: AudioContext;
    try {
      context = this.ensureContext();
    } catch {
      return false;
    }
    if (context.state === "running") return true;
    if (context.state !== "suspended" && context.state !== "interrupted") return false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        context.resume().catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 150);
          timer.unref?.();
        }),
      ]);
    } catch {
      return false;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    return (context.state as string) === "running";
  }

  async playSegment(pcm: Int16Array, sampleRate: number, signal: AbortSignal): Promise<"ended" | "stopped"> {
    const context = this.ensureContext();
    if (signal.aborted) return "stopped";
    if (context.state === "suspended" || context.state === "interrupted") {
      await context.resume().catch(() => {
        throw audioError("Audio output is not available");
      });
    }
    if (this.disposed) return "stopped";
    const length = pcm.length;
    if (length === 0) return "ended";
    const buffer = context.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      channel[index] = (pcm[index] ?? 0) / 32768;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const generation = ++this.generation;
    return new Promise<"ended" | "stopped">((resolve, reject) => {
      let settled = false;
      const finish = (result: "ended" | "stopped") => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        if (this.currentSource === source) {
          this.currentSource = null;
          this.currentResolve = null;
        }
        try {
          source.disconnect();
        } catch {
          // Source already disconnected.
        }
        resolve(result);
      };
      const onAbort = () => {
        try {
          source.stop();
        } catch {
          // Source already stopped or not started.
        }
        finish("stopped");
      };
      signal.addEventListener("abort", onAbort, { once: true });
      source.onended = () => finish(this.generation === generation ? "ended" : "stopped");
      this.currentSource = source;
      this.currentResolve = (result) => finish(result);
      try {
        source.start();
      } catch {
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(audioError("Could not start audio playback"));
      }
    });
  }

  async pause(): Promise<void> {
    const context = this.context;
    if (!context || context.state === "closed") return;
    if (context.state === "running") {
      try {
        await context.suspend();
      } catch {
        throw audioError("Could not pause audio playback");
      }
    }
  }

  async resume(): Promise<void> {
    const context = this.ensureContext();
    if (context.state === "suspended" || context.state === "interrupted") {
      try {
        await context.resume();
      } catch {
        throw audioError("Could not resume audio playback");
      }
    }
  }

  private resolveCurrent(result: "ended" | "stopped"): void {
    const resolve = this.currentResolve;
    this.currentSource = null;
    this.currentResolve = null;
    resolve?.(result);
  }

  stop(): void {
    this.generation += 1;
    const source = this.currentSource;
    this.currentSource = null;
    const resolve = this.currentResolve;
    this.currentResolve = null;
    if (source) {
      try {
        source.stop();
      } catch {
        // Source already stopped.
      }
      try {
        source.disconnect();
      } catch {
        // Source already disconnected.
      }
    }
    resolve?.("stopped");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    const context = this.context;
    this.context = null;
    if (context) {
      void context.close().catch(() => {});
    }
  }
}

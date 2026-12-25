import type {
  DictationCapability,
  DictationModelCatalog,
  DictationModelInfo,
  HexDictationFinishResult,
  HexDictationLevel,
  HexDictationRecording,
  HexDictationRuntime,
} from "../src/modules/dictation/hex-dictation.runtime.js";
import { capabilityAvailable } from "../src/modules/dictation/dictation-errors.js";

class Deferred<T> {
  promise: Promise<T>;
  resolve!: (value: T) => void;
  reject!: (reason?: unknown) => void;
  constructor() {
    this.promise = new Promise<T>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
  }
}

export class FakeHexDictationRecording implements HexDictationRecording {
  finishCalls = 0;
  cancelCalls = 0;
  readonly levels: AsyncIterable<HexDictationLevel>;
  private readonly finishDeferred = new Deferred<HexDictationFinishResult>();
  private readonly queue: HexDictationLevel[] = [];
  private readonly waiters: Array<() => void> = [];
  private ended = false;

  constructor() {
    this.levels = {
      [Symbol.asyncIterator]: () => (async function* () {
        // Iteration is driven by pushLevel/endLevels below.
        return;
      })(),
    };
    // Replace with an iterator that actually yields queued samples.
    const self = this;
    const iterable: AsyncIterable<HexDictationLevel> = {
      [Symbol.asyncIterator]: () => ({
        next: async (): Promise<IteratorResult<HexDictationLevel>> => {
          for (;;) {
            const next = self.queue.shift();
            if (next !== undefined) return { value: next, done: false };
            if (self.ended) return { value: undefined, done: true };
            await new Promise<void>((resolve) => self.waiters.push(resolve));
          }
        },
        return: async () => ({ value: undefined, done: true }),
      }),
    };
    Object.defineProperty(this, "levels", { value: iterable, enumerable: true });
  }

  pushLevel(sample: HexDictationLevel): void {
    this.queue.push(sample);
    this.wake();
  }

  resolveFinish(result: HexDictationFinishResult): void {
    this.finishDeferred.resolve(result);
  }

  rejectFinish(reason: unknown): void {
    this.finishDeferred.reject(reason);
  }

  finish(): Promise<HexDictationFinishResult> {
    this.finishCalls += 1;
    return this.finishDeferred.promise;
  }

  async cancel(): Promise<void> {
    this.cancelCalls += 1;
    this.ended = true;
    this.wake();
  }

  private wake(): void {
    const waiters = this.waiters.splice(0);
    for (const resolve of waiters) resolve();
  }
}

export class FakeHexDictationRuntime implements HexDictationRuntime {
  probeCalls = 0;
  startCalls = 0;
  listModelsCalls = 0;
  selectModelCalls: Array<{ model: string }> = [];
  lastSource: string | undefined;
  probeResult: DictationCapability | undefined;
  probeError: unknown;
  startError: unknown;
  modelsError: unknown;
  selectModelError: unknown;
  readonly recordings: FakeHexDictationRecording[] = [];
  current: FakeHexDictationRecording | null = null;
  catalog: DictationModelCatalog = {
    models: [
      {
        id: "parakeet_unified_en",
        name: "Parakeet Unified English",
        installed: true,
        selected: true,
        languages: ["en"],
        size: "731 MB",
        source: "hex",
      },
      {
        id: "cohere_transcribe",
        name: "Cohere Transcribe",
        installed: true,
        selected: false,
        languages: ["en", "es"],
        size: "900 MB",
        source: "download",
      },
      {
        id: "parakeet_v3",
        name: "Parakeet v3",
        installed: false,
        selected: false,
        languages: ["en", "es", "auto"],
        size: "739 MB",
        source: "download",
        supportsLanguageDetection: true,
      },
    ],
    selected: { model: "parakeet_unified_en", name: "Parakeet Unified English", language: "en" },
    canSelect: true,
    busy: false,
    preparing: false,
  };

  async probe(): Promise<DictationCapability> {
    this.probeCalls += 1;
    if (this.probeError !== undefined) throw this.probeError;
    return this.probeResult ?? capabilityAvailable();
  }

  async start(options: { source: string; signal?: AbortSignal }): Promise<HexDictationRecording> {
    this.startCalls += 1;
    this.lastSource = options.source;
    if (this.startError !== undefined) throw this.startError;
    const recording = new FakeHexDictationRecording();
    this.recordings.push(recording);
    this.current = recording;
    return recording;
  }

  async listModels(): Promise<DictationModelCatalog> {
    this.listModelsCalls += 1;
    if (this.modelsError !== undefined) throw this.modelsError;
    return this.catalog;
  }

  async selectModel(options: { model: string; signal?: AbortSignal }): Promise<DictationModelCatalog> {
    this.selectModelCalls.push({ model: options.model });
    if (this.selectModelError !== undefined) throw this.selectModelError;
    const selectedModel = this.catalog.models.find((model: DictationModelInfo) => model.id === options.model);
    if (!selectedModel) throw new Error("missing fake model");
    const models = this.catalog.models.map((model) => ({
      ...model,
      selected: model.id === options.model,
    }));
    this.catalog = {
      ...this.catalog,
      models,
      selected: {
        model: selectedModel.id,
        name: selectedModel.name,
        language: selectedModel.languages[0] ?? "en",
      },
    };
    return this.catalog;
  }
}

export function deferred<T>(): Deferred<T> {
  return new Deferred<T>();
}

export async function waitFor(predicate: () => boolean, timeoutMs = 1_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

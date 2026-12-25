import { parentPort, workerData } from "node:worker_threads";
import { env } from "@huggingface/transformers";
import { KokoroTTS, type GenerateOptions } from "kokoro-js";
import {
  configureKokoroEnvironment,
  SPEECH_DEFAULT_SPEED,
  SPEECH_DEFAULT_VOICE,
  SPEECH_DTYPE,
  SPEECH_SAMPLE_RATE,
} from "./speech.runtime.js";

export interface KokoroWorkerInit {
  modelDir: string;
  localModelPath: string;
  modelId: string;
  voice: NonNullable<GenerateOptions["voice"]>;
  speed: number;
  dtype: "q8";
}

export interface KokoroWorkerRequest {
  id: number;
  type: "synthesize";
  text: string;
  voice?: string;
  speed?: number;
}

export type KokoroWorkerResponse =
  | { id: number; type: "result"; pcm: ArrayBuffer; sampleRate: number; durationMs: number }
  | { id: number; type: "error"; code: "speech_unavailable" | "speech_failed" };

if (!parentPort) {
  throw new Error("Kokoro speech worker must run inside a worker thread");
}

const port = parentPort;
const rawInit = (workerData ?? {}) as Partial<KokoroWorkerInit>;
const init: KokoroWorkerInit = {
  modelDir: rawInit.modelDir ?? "",
  localModelPath: rawInit.localModelPath ?? "",
  modelId: rawInit.modelId ?? "",
  voice: rawInit.voice ?? SPEECH_DEFAULT_VOICE,
  speed: rawInit.speed ?? SPEECH_DEFAULT_SPEED,
  dtype: rawInit.dtype ?? SPEECH_DTYPE,
};

// Configure Transformers.js for local-only model loading before kokoro-js loads anything.
// The model files must already exist in the user-provisioned directory; no remote fallback exists.
configureKokoroEnvironment(env, init.localModelPath);

let ttsPromise: Promise<KokoroTTS> | null = null;

function loadTts(): Promise<KokoroTTS> {
  if (!ttsPromise) {
    ttsPromise = KokoroTTS.from_pretrained(init.modelId, {
      dtype: init.dtype,
      device: "cpu",
    }).catch((error: unknown) => {
      ttsPromise = null;
      throw error;
    });
  }
  return ttsPromise;
}

function encodePcm16(floatSamples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(floatSamples.length * 2);
  const view = new DataView(buffer);
  for (let index = 0; index < floatSamples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, floatSamples[index] ?? 0));
    const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
    view.setInt16(index * 2, int16, true);
  }
  return buffer;
}

port.on("message", (message: KokoroWorkerRequest) => {
  if (!message || message.type !== "synthesize") return;
  void (async () => {
    try {
      const tts = await loadTts();
      const audio = await tts.generate(message.text, {
        voice: (message.voice ?? init.voice) as GenerateOptions["voice"],
        speed: message.speed ?? init.speed,
      });
      const samples = audio.audio;
      const sampleRate = audio.sampling_rate || SPEECH_SAMPLE_RATE;
      const pcm = encodePcm16(samples);
      const durationMs = Math.round((samples.length / sampleRate) * 1000);
      const response: KokoroWorkerResponse = { id: message.id, type: "result", pcm, sampleRate, durationMs };
      port.postMessage(response, [pcm]);
    } catch {
      // Never include input text, phonemes, audio, or raw model errors in worker messages/logs.
      const response: KokoroWorkerResponse = { id: message.id, type: "error", code: "speech_failed" };
      port.postMessage(response);
    }
  })();
});

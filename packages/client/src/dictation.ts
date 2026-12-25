import type {
  DictationCancelResponse,
  DictationCapabilities,
  DictationErrorCode,
  DictationEvent,
  DictationEventHandlers,
  DictationStartResponse,
  DictationStopResponse,
} from "./types.js";

export const DICTATION_MAX_TRANSCRIPT_BYTES = 256 * 1024;
export const DICTATION_MAX_SSE_BUFFER_CHARS = 1024 * 1024;
const DICTATION_SESSION_ID_RE = /^[0-9a-f]{32}$/;

const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set<DictationErrorCode>([
  "dictation_busy",
  "dictation_unavailable",
  "microphone_unavailable",
  "dictation_timeout",
  "dictation_failed",
  "transcription_timeout",
  "transcript_too_large",
  "dictation_session_not_found",
  "dictation_session_ended",
  "invalid_model",
  "model_not_installed",
  "model_switch_failed",
  "invalid_request",
  "unauthorized",
  "bad_origin",
  "read_only_mode",
  "rate_limited",
  "dictation_unreachable",
  "dictation_protocol_error",
]);

export function isDictationSessionId(value: string): boolean {
  return DICTATION_SESSION_ID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function decodeDictationEvent(value: unknown): DictationEvent | null {
  if (!isRecord(value)) return null;
  switch (value.type) {
    case "state": {
      if (value.state === "cancelled") return { type: "state", state: "cancelled" };
      if (value.state !== "recording" && value.state !== "transcribing") return null;
      if (
        !isFiniteNumber(value.startedAt) ||
        !isFiniteNumber(value.maxDurationMs) ||
        !isFiniteNumber(value.stopTimeoutMs)
      ) {
        return null;
      }
      if (value.autoStopped !== undefined && typeof value.autoStopped !== "boolean") return null;
      return {
        type: "state",
        state: value.state,
        startedAt: value.startedAt,
        maxDurationMs: value.maxDurationMs,
        stopTimeoutMs: value.stopTimeoutMs,
        ...(value.autoStopped === true ? { autoStopped: true } : {}),
      };
    }
    case "level": {
      if (!isFiniteNumber(value.rmsDb) || !isFiniteNumber(value.peakDb)) return null;
      return { type: "level", rmsDb: value.rmsDb, peakDb: value.peakDb };
    }
    case "result": {
      if (typeof value.transcript !== "string") return null;
      if (!isFiniteNumber(value.durationMs) || value.durationMs < 0) return null;
      if (typeof value.autoStopped !== "boolean") return null;
      if (utf8ByteLength(value.transcript) > DICTATION_MAX_TRANSCRIPT_BYTES) return null;
      return {
        type: "result",
        transcript: value.transcript,
        durationMs: value.durationMs,
        autoStopped: value.autoStopped,
      };
    }
    case "error": {
      if (typeof value.code !== "string" || !KNOWN_ERROR_CODES.has(value.code)) return null;
      if (typeof value.message !== "string") return null;
      if (value.guidance !== undefined && typeof value.guidance !== "string") return null;
      return {
        type: "error",
        code: value.code as DictationErrorCode,
        message: value.message,
        ...(typeof value.guidance === "string" ? { guidance: value.guidance } : {}),
      };
    }
    default:
      return null;
  }
}

export interface DictationStreamRequestOptions {
  url: string;
  headers: Record<string, string>;
  fetchImpl: typeof fetch;
  makeError(status: number, code: string, message: string, body?: unknown): Error;
}

function abortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("Dictation request was aborted");
  error.name = "AbortError";
  return error;
}

function parseErrorBody(text: string): { code?: string; message?: string; body?: unknown } {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (isRecord(parsed) && isRecord(parsed.error)) {
      return {
        code: typeof parsed.error.code === "string" ? parsed.error.code : undefined,
        message: typeof parsed.error.message === "string" ? parsed.error.message : undefined,
        body: parsed,
      };
    }
    return { body: parsed };
  } catch {
    return { body: text || undefined };
  }
}

export async function streamDictationEventsRequest(
  request: DictationStreamRequestOptions,
  handlers: DictationEventHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const response = await request.fetchImpl(request.url, {
    method: "GET",
    headers: request.headers,
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    const parsed = parseErrorBody(text);
    throw request.makeError(
      response.status,
      parsed.code ?? "sse_failed",
      parsed.message ?? `Failed to stream dictation (HTTP ${response.status})`,
      parsed.body,
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal = false;
  const deliver = (event: DictationEvent): boolean => {
    if (event.type === "state") {
      if (event.state === "cancelled") {
        handlers.onCancelled?.();
        return true;
      }
      handlers.onState?.(event);
      return false;
    }
    if (event.type === "level") {
      handlers.onLevel?.(event);
      return false;
    }
    if (event.type === "result") {
      handlers.onResult?.(event);
      return true;
    }
    handlers.onError?.(event);
    return true;
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (signal?.aborted) throw abortError(signal);
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");
      if (buffer.length > DICTATION_MAX_SSE_BUFFER_CHARS) {
        throw request.makeError(
          502,
          "dictation_protocol_error",
          "The dictation stream sent an oversized event.",
        );
      }
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const dataLines: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).replace(/^ /, ""));
          }
        }
        if (dataLines.length > 0) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(dataLines.join("\n"));
          } catch {
            parsed = undefined;
          }
          const event = decodeDictationEvent(parsed);
          if (event !== null && !terminal) {
            terminal = deliver(event);
            if (terminal) {
              await reader.cancel().catch(() => {});
              return;
            }
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
    if (signal?.aborted) throw abortError(signal);
    if (!terminal) {
      throw request.makeError(
        502,
        "dictation_protocol_error",
        "The dictation stream ended before a terminal result.",
      );
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader already released/cancelled.
    }
  }
}

export type { DictationCapabilities, DictationStartResponse, DictationStopResponse, DictationCancelResponse };

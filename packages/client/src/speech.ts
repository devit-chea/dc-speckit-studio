import type { SpeechCapabilities, SpeechPlaybackResponse, SpeechReleaseResponse } from "./types.js";

export const SPEECH_MAX_REQUEST_CHARS = 2_000;
export const SPEECH_MAX_AUDIO_BYTES = 16 * 1024 * 1024;
export const SPEECH_PLAYBACK_ID_RE = /^[0-9a-f]{32}$/;

export function isSpeechPlaybackId(value: string): boolean {
  return SPEECH_PLAYBACK_ID_RE.test(value);
}

interface SpeechRequestOptions {
  url: string;
  fetchImpl: typeof fetch;
  makeError(status: number, code: string, message: string, body?: unknown): Error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function abortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("Speech request was aborted");
  error.name = "AbortError";
  return error;
}

function parseErrorEnvelope(text: string): { code?: string; message?: string; body?: unknown } {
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

export interface SpeechJsonRequestOptions extends SpeechRequestOptions {
  method: "GET" | "POST";
  apiKey: string;
  body?: unknown;
  keepalive?: boolean;
  signal?: AbortSignal;
}

export async function speechJsonRequest<T>(options: SpeechJsonRequestOptions): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    Accept: "application/json",
  };
  const init: RequestInit = { method: options.method, headers };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  if (options.keepalive) init.keepalive = true;
  if (options.signal) init.signal = options.signal;
  let res: Response;
  try {
    res = await options.fetchImpl(options.url, init);
  } catch (error) {
    if (options.signal?.aborted) throw abortError(options.signal);
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw options.makeError(0, "speech_unreachable", "Couldn't reach Studio's speech service.");
  }
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    const envelope = parseErrorEnvelope(text);
    throw options.makeError(
      res.status,
      envelope.code ?? `http_${res.status}`,
      envelope.message ?? `Speech request failed (HTTP ${res.status})`,
      envelope.body,
    );
  }
  if (parsed === undefined) {
    throw options.makeError(502, "speech_protocol_error", "Speech service returned an empty response");
  }
  return parsed as T;
}

export interface SpeechSynthesisRequestOptions extends SpeechRequestOptions {
  playbackId: string;
  text: string;
  apiKey: string;
  signal?: AbortSignal;
  voice?: string;
  speed?: number;
}

export async function synthesizeSpeechRequest(options: SpeechSynthesisRequestOptions): Promise<ArrayBuffer> {
  if (!isSpeechPlaybackId(options.playbackId)) {
    throw options.makeError(400, "speech_protocol_error", "Invalid speech playback id");
  }
  if (options.text.trim().length === 0 || options.text.length > SPEECH_MAX_REQUEST_CHARS) {
    throw options.makeError(400, "speech_protocol_error", "Invalid speech segment text");
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    Accept: "audio/L16, application/json",
    "Content-Type": "application/json",
    "x-speech-playback-id": options.playbackId,
  };
  const payload: { text: string; voice?: string; speed?: number } = { text: options.text };
  if (options.voice !== undefined) payload.voice = options.voice;
  if (options.speed !== undefined) payload.speed = options.speed;
  let res: Response;
  try {
    res = await options.fetchImpl(options.url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted) throw abortError(options.signal);
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw options.makeError(0, "speech_unreachable", "Couldn't reach Studio's speech service.");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const envelope = parseErrorEnvelope(text);
    throw options.makeError(
      res.status,
      envelope.code ?? `http_${res.status}`,
      envelope.message ?? `Speech synthesis failed (HTTP ${res.status})`,
      envelope.body,
    );
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("audio/l16")) {
    throw options.makeError(502, "speech_protocol_error", "Speech service returned an unexpected content type");
  }
  const declaredLength = Number(res.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > SPEECH_MAX_AUDIO_BYTES) {
    throw options.makeError(502, "speech_protocol_error", "Speech audio segment is too large");
  }
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > SPEECH_MAX_AUDIO_BYTES) {
    throw options.makeError(502, "speech_protocol_error", "Speech audio segment has an invalid size");
  }
  return buffer;
}

export type { SpeechCapabilities, SpeechPlaybackResponse, SpeechReleaseResponse };

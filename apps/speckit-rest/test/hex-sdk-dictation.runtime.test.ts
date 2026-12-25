import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@kitlangton/hex", () => ({ connect: vi.fn() }));

import { connect } from "@kitlangton/hex";
import {
  HexSdkDictationRuntime,
  resolveHexDiscoveryPath,
} from "../src/modules/dictation/hex-sdk-dictation.runtime.js";
import {
  DictationRuntimeError,
  type DictationCapability,
} from "../src/modules/dictation/hex-dictation.runtime.js";

const connectMock = vi.mocked(connect);

function fakeClient(overrides: Record<string, unknown> = {}) {
  return {
    capabilities: vi.fn(async () => ({ serviceCapture: true, audioFormats: ["audio/wav"] })),
    dictation: {
      start: vi.fn(async () => ({
        id: 1,
        ownerToken: "secret-owner-token",
        sampleRate: 16_000,
        levels: (async function* () {
          yield { rmsDb: -20, peakDb: -4 };
        })(),
        finish: vi.fn(async () => ({ transcript: "hello", durationMs: 250 })),
        cancel: vi.fn(async () => {}),
      })),
    },
    ...overrides,
  };
}

describe("HexSdkDictationRuntime", () => {
  it("resolves the current per-platform Hex discovery file instead of the legacy SDK default", () => {
    const darwin = { platform: "darwin" as const, homedir: "/Users/test", env: {} as NodeJS.ProcessEnv };
    expect(resolveHexDiscoveryPath({ ...darwin, fileExists: () => false })).toBe(
      "/Users/test/Library/Application Support/hex/local-api.json",
    );
    expect(resolveHexDiscoveryPath({ ...darwin, fileExists: (p) => p.endsWith("voice-control/local-api.json") })).toBe(
      "/Users/test/Library/Application Support/voice-control/local-api.json",
    );
    expect(
      resolveHexDiscoveryPath({
        ...darwin,
        env: { HEX_APPLICATION_SUPPORT_DIR: "/custom/hex" } as NodeJS.ProcessEnv,
        fileExists: () => false,
      }),
    ).toBe("/custom/hex/local-api.json");
    expect(
      resolveHexDiscoveryPath({
        platform: "linux",
        homedir: "/home/test",
        env: { XDG_DATA_HOME: "/data" } as NodeJS.ProcessEnv,
        fileExists: () => false,
      }),
    ).toBe("/data/hex/local-api.json");
    expect(
      resolveHexDiscoveryPath({
        platform: "win32",
        homedir: "C:\\Users\\test",
        env: { APPDATA: "C:\\Users\\test\\AppData\\Roaming" } as NodeJS.ProcessEnv,
        fileExists: () => false,
      }),
    ).toBe(path.join("C:\\Users\\test\\AppData\\Roaming", "hex", "local-api.json"));
  });

  it("probes desktop capture availability and maps unavailable results", async () => {
    const runtime = new HexSdkDictationRuntime();

    connectMock.mockResolvedValueOnce(fakeClient() as never);
    const available: DictationCapability = await runtime.probe();
    expect(available).toEqual({ available: true, maxDurationMs: 300_000, stopTimeoutMs: 55_000 });

    connectMock.mockResolvedValueOnce({
      capabilities: vi.fn(async () => ({ serviceCapture: false })),
    } as never);
    expect(await runtime.probe()).toMatchObject({
      available: false,
      reason: "capture_unavailable",
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });

    connectMock.mockRejectedValueOnce({ name: "HexError", code: "startup-failed", message: "secret path" });
    const missing = await runtime.probe();
    expect(missing).toMatchObject({ available: false, reason: "hex_not_running" });
    expect(missing.message).not.toContain("secret path");

    connectMock.mockRejectedValueOnce({ name: "HexError", code: "incompatible-api" });
    expect(await runtime.probe()).toMatchObject({ available: false, reason: "hex_incompatible" });
  });

  it("starts via connect().dictation.start, forwards source/signal, and hides owner tokens", async () => {
    const runtime = new HexSdkDictationRuntime();
    const handle = {
      id: 7,
      ownerToken: "secret-owner-token",
      sampleRate: 16_000,
      levels: (async function* () {
        yield { rmsDb: -22, peakDb: -3 };
      })(),
      finish: vi.fn(async () => ({ transcript: "hello", durationMs: 250 })),
      cancel: vi.fn(async () => {}),
    };
    const client = {
      capabilities: vi.fn(),
      dictation: { start: vi.fn(async () => handle) },
    };
    connectMock.mockResolvedValueOnce(client as never);
    const controller = new AbortController();
    const recording = await runtime.start({ source: "speckit-studio", signal: controller.signal });

    expect(connectMock).toHaveBeenLastCalledWith({
      signal: controller.signal,
      discoveryPath: expect.stringMatching(/local-api\.json$/),
    });
    expect(client.dictation.start).toHaveBeenCalledWith({ source: "speckit-studio" });
    expect(JSON.stringify(recording)).not.toContain("secret-owner-token");
    expect(recording.levels).toBe(handle.levels);

    const result = await recording.finish();
    expect(result).toEqual({ transcript: "hello", durationMs: 250 });
    await recording.cancel();
    expect(handle.cancel).toHaveBeenCalledTimes(1);
  });

  it("maps start and finish SDK errors to DictationRuntimeError without raw messages", async () => {
    const runtime = new HexSdkDictationRuntime();

    connectMock.mockResolvedValueOnce({
      capabilities: vi.fn(),
      dictation: {
        start: vi.fn(async () => {
          throw { name: "HexError", code: "request-failed", remoteCode: "dictation-busy", message: "raw" };
        }),
      },
    } as never);
    await expect(runtime.start({ source: "speckit-studio" })).rejects.toMatchObject({
      name: "DictationRuntimeError",
      failure: { code: "dictation_busy", status: 409 },
    });

    connectMock.mockRejectedValueOnce({ name: "HexError", code: "incompatible-api", message: "raw" });
    await expect(runtime.start({ source: "speckit-studio" })).rejects.toMatchObject({
      failure: { code: "dictation_unavailable", status: 503, reason: "hex_incompatible" },
    });

    const handle = {
      id: 1,
      ownerToken: "secret",
      sampleRate: 16_000,
      levels: (async function* () {})(),
      finish: vi.fn(async () => {
        throw { name: "HexError", code: "request-failed", remoteCode: "microphone-lost", message: "raw" };
      }),
      cancel: vi.fn(async () => {}),
    };
    connectMock.mockResolvedValueOnce({
      capabilities: vi.fn(),
      dictation: { start: vi.fn(async () => handle) },
    } as never);
    const recording = await runtime.start({ source: "speckit-studio" });
    const error = await recording.finish().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(DictationRuntimeError);
    expect((error as DictationRuntimeError).failure).toMatchObject({
      code: "microphone_unavailable",
      status: 503,
    });
    expect((error as DictationRuntimeError).message).not.toContain("raw");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("lists and selects models through the running Hex control endpoint without exposing its token", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hex-control-test-"));
    fs.writeFileSync(
      path.join(dir, "local-api.json"),
      JSON.stringify({ port: 45678, token: "secret-control-token", apiVersion: "2", pid: 99 }),
    );
    vi.stubEnv("HEX_APPLICATION_SUPPORT_DIR", dir);
    const commands: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      expect(String(input)).toBe("http://127.0.0.1:45678/control");
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer secret-control-token");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      commands.push(body);
      if (body.command === "model-list") {
        return new Response(
          JSON.stringify({
            version: 6,
            status: "models",
            models: [
              {
                id: "parakeet_unified_en",
                name: "Parakeet Unified English",
                installed: true,
                selected: false,
                languages: ["en"],
                size: "731 MB",
                source: "hex",
              },
              {
                id: "cohere_transcribe",
                name: "Cohere Transcribe",
                installed: true,
                selected: true,
                languages: ["en", "es"],
                size: "900 MB",
                source: "download",
                supports_language_detection: false,
                architecture: "cohere_asr",
              },
              {
                id: "parakeet_v3",
                name: "Parakeet v3",
                installed: false,
                selected: false,
                languages: ["en", "es", "auto"],
                source: "download",
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (body.command === "status") {
        return new Response(
          JSON.stringify({
            version: 6,
            status: "status",
            capture: { state: "idle", recording: null, pending_jobs: 0 },
            model: { id: "cohere_transcribe", name: "Cohere Transcribe", language: "en", preparing: null },
          }),
          { status: 200 },
        );
      }
      if (body.command === "model-use") {
        return new Response(JSON.stringify({ version: 6, status: "done", message: "Using Parakeet", changed: true }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ version: 6, status: "error", code: "unknown", message: "?" }), {
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const runtime = new HexSdkDictationRuntime();
    const catalog = await runtime.listModels();
    expect(catalog).toMatchObject({
      selected: { model: "cohere_transcribe", name: "Cohere Transcribe", language: "en" },
      canSelect: true,
      busy: false,
      preparing: false,
    });
    expect(catalog.models).toHaveLength(3);
    expect(catalog.models[0]).toMatchObject({
      id: "parakeet_unified_en",
      installed: true,
      size: "731 MB",
      languages: ["en"],
    });
    expect(catalog.models[2]).toMatchObject({ id: "parakeet_v3", installed: false });
    expect(JSON.stringify(catalog)).not.toContain("secret-control-token");

    const switched = await runtime.selectModel({ model: "parakeet_unified_en" });
    expect(switched.selected?.model).toBe("cohere_transcribe");
    expect(commands.some((c) => c.command === "model-use" && c.model === "parakeet_unified_en")).toBe(true);
    expect(commands.every((c) => c.version === 6)).toBe(true);

    fetchMock.mockImplementationOnce(async () => {
      return new Response(JSON.stringify({ version: 6, status: "error", code: "not-installed", message: "no" }), {
        status: 200,
      });
    });
    await expect(runtime.selectModel({ model: "parakeet_v3" })).rejects.toMatchObject({
      failure: { code: "model_not_installed", status: 409 },
    });

    fetchMock.mockImplementationOnce(async () => {
      return new Response(JSON.stringify({ version: 6, status: "error", code: "busy", message: "recording" }), {
        status: 200,
      });
    });
    await expect(runtime.selectModel({ model: "parakeet_unified_en" })).rejects.toMatchObject({
      failure: { code: "dictation_busy", status: 409 },
    });

    fs.rmSync(dir, { recursive: true, force: true });
  });
});

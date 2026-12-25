import path from "node:path";
import { describe, expect, it } from "vitest";
import { childEnv, runProcess, statusFor, stripAnsi, toEnvelope } from "../src/index.js";

const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");

describe("runner, childEnv & envelopes", () => {
  it("strips ANSI escape codes and scrubs SPECKIT_REST_* env vars by default", () => {
    expect(stripAnsi("\u001b[32mok\u001b[0m")).toBe("ok");
    const env = childEnv({
      PATH: "/usr/bin",
      SPECKIT_REST_API_KEY: "sk_secret",
      SPECKIT_REST_API_KEYS: "default:sk_secret",
      SPECKIT_REST_TOKEN: "secret",
      SPECKIT_REST_HOST: "127.0.0.1",
      CUSTOM_SECRET: "keep",
    });
    expect(env.SPECKIT_REST_API_KEY).toBeUndefined();
    expect(env.SPECKIT_REST_API_KEYS).toBeUndefined();
    expect(env.SPECKIT_REST_TOKEN).toBeUndefined();
    expect(env.SPECKIT_REST_HOST).toBeUndefined();
    expect(env.CUSTOM_SECRET).toBe("keep");
    expect(env.NO_COLOR).toBe("1");

    const customScrub = childEnv({ CUSTOM_SECRET: "hide", KEEP: "yes" }, { scrubPrefixes: ["CUSTOM_"] });
    expect(customScrub.CUSTOM_SECRET).toBeUndefined();
    expect(customScrub.KEEP).toBe("yes");
  });

  it("executes fake-specify cleanly and parses JSON envelopes", async () => {
    const res = await runProcess({
      bin: FAKE,
      args: ["version", "--json"],
      cwd: process.cwd(),
      timeoutMs: 5000,
      maxOutputBytes: 64 * 1024,
    });
    expect(res.exitCode).toBe(0);
    const env = toEnvelope("version", ["version", "--json"], true, res);
    expect(env.ok).toBe(true);
    expect(env.format).toBe("json");
    expect((env.data as { cli_version: string }).cli_version).toBe("1.4.6");
    expect(statusFor(env)).toBe(200);
  });

  it("enforces timeout, abort cancellation, truncation, and spawn_failed status mapping", async () => {
    const timed = await runProcess({
      bin: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      cwd: process.cwd(),
      timeoutMs: 80,
      maxOutputBytes: 1024,
    });
    expect(timed.timedOut).toBe(true);
    const timedEnv = toEnvelope("sleep", [], false, timed);
    expect(timedEnv.error?.code).toBe("timeout");
    expect(statusFor(timedEnv)).toBe(504);

    const ac = new AbortController();
    const abortPromise = runProcess({
      bin: process.execPath,
      args: ["-e", "setTimeout(() => {}, 5000)"],
      cwd: process.cwd(),
      timeoutMs: 5000,
      maxOutputBytes: 1024,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 50);
    const aborted = await abortPromise;
    expect(aborted.aborted).toBe(true);
    expect(statusFor(toEnvelope("sleep", [], false, aborted))).toBe(499);

    const trunc = await runProcess({
      bin: process.execPath,
      args: ["-e", "process.stdout.write('x'.repeat(200))"],
      cwd: process.cwd(),
      timeoutMs: 5000,
      maxOutputBytes: 32,
    });
    expect(trunc.truncated).toBe(true);
    expect(trunc.stdout.length).toBe(32);

    const badBin = await runProcess({
      bin: "/nonexistent/specify-binary-does-not-exist",
      args: ["version"],
      cwd: process.cwd(),
      timeoutMs: 5000,
      maxOutputBytes: 1024,
    });
    const spawnEnv = toEnvelope("version", ["version"], true, badBin);
    expect(spawnEnv.error?.code).toBe("spawn_failed");
    expect(statusFor(spawnEnv)).toBe(502);
  });
});

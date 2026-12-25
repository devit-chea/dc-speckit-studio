import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { childEnv, toEnvelope } from "@speckit-studio/specify-cli";
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { jobSandboxName, runInSandbox, sweepOrphanJobSandboxes } from "../src/modules/verify/sandbox-executor.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const tmpDirs: string[] = [];

function makeTmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sbx-exec-test-"));
  const projDir = path.join(dir, "proj");
  fs.mkdirSync(projDir, { recursive: true });
  tmpDirs.push(dir);
  return { dir, projDir, logPath: path.join(dir, "sbx.jsonl"), statePath: path.join(dir, "state.json") };
}

function readLog(logPath: string): { args: string[] }[] {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { args: string[] });
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("SandboxExecutor (US5, T075)", () => {
  it("should create speckit-job-<id>, stream chunks, map exit code to envelope, apply denyNetwork, and rm --force in finally", async () => {
    const { projDir, logPath, statePath } = makeTmp();
    const env = { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath };
    const cli = new SbxCli({ bin: FAKE_SBX, env });
    const name = jobSandboxName("abcdef0123456789");
    expect(name).toBe("speckit-job-abcdef012345");

    const chunks: { stream: string; text: string }[] = [];
    const result = await runInSandbox({
      cli,
      sandboxName: name,
      projectDir: projDir,
      denyNetwork: ["blocked.example"],
      bin: process.execPath,
      args: ["-e", 'process.stdout.write("hello-out\\n"); process.stderr.write("hello-err\\n");'],
      cwd: projDir,
      timeoutMs: 10_000,
      maxOutputBytes: 64 * 1024,
      env: childEnv(),
      sbxEnv: env,
      onChunk: (stream, text) => chunks.push({ stream, text }),
    });

    const envelope = toEnvelope("verify test", ["node", "-e", "..."], false, result);
    expect(envelope.ok).toBe(true);
    expect(envelope.exitCode).toBe(0);
    expect(envelope.stdout).toBe("hello-out");
    expect(chunks.some((c) => c.stream === "stdout" && c.text.includes("hello-out"))).toBe(true);
    expect(chunks.some((c) => c.stream === "stderr" && c.text.includes("hello-err"))).toBe(true);

    const calls = readLog(logPath);
    const createCall = calls.find((c) => c.args.includes("create"))!;
    expect(createCall.args).toContain("--deny-network");
    expect(createCall.args).toContain("blocked.example");
    expect(calls.some((c) => c.args.includes("rm") && c.args.includes("--force") && c.args.includes(name))).toBe(true);
    expect(await cli.list()).toEqual([]);
  });

  it("should kill process group and still rm --force on cancel and failure", async () => {
    const { projDir, logPath, statePath } = makeTmp();
    const env = { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath };
    const cli = new SbxCli({ bin: FAKE_SBX, env });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);

    const res = await runInSandbox({
      cli,
      sandboxName: "speckit-job-cancel000001",
      projectDir: projDir,
      bin: process.execPath,
      args: ["-e", "setTimeout(() => {}, 10000)"],
      cwd: projDir,
      timeoutMs: 10_000,
      maxOutputBytes: 64 * 1024,
      env: childEnv(),
      sbxEnv: env,
      signal: ac.signal,
    });
    expect(res.aborted).toBe(true);
    expect(await cli.list()).toEqual([]);
  });

  it("should sweep only speckit-job-* sandboxes at startup without touching speckit-acp-* or user sandboxes", async () => {
    const { projDir, logPath, statePath } = makeTmp();
    const env = { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath };
    const cli = new SbxCli({ bin: FAKE_SBX, env });
    await cli.create({ name: "speckit-job-orphan000001", kit: "shell", workspaces: [projDir] });
    await cli.create({ name: "speckit-acp-live00000001", kit: "shell", workspaces: [projDir] });
    await cli.create({ name: "user-box", kit: "shell", workspaces: [projDir] });

    const removed = await sweepOrphanJobSandboxes(cli);
    expect(removed).toEqual(["speckit-job-orphan000001"]);
    const remaining = (await cli.list()).map((s) => s.name).sort();
    expect(remaining).toEqual(["speckit-acp-live00000001", "user-box"]);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { redactStderr, SandboxSdk, SbxCli, SbxCliError } from "../src/index.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const tmpDirs: string[] = [];

function makeTmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sandbox-sdk-test-"));
  tmpDirs.push(dir);
  const logPath = path.join(dir, "sbx.jsonl");
  const statePath = path.join(dir, "sbx.state.json");
  return { dir, logPath, statePath };
}

function readLog(logPath: string): { args: string[]; stdinLength?: number }[] {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { args: string[]; stdinLength?: number });
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("@speckit-studio/sandbox-sdk", () => {
  it("should manage sandbox lifecycle, inspect, exec, spawnExec, cp, ports, and prune", async () => {
    const tmp = makeTmp();
    const sdk = new SandboxSdk({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_LOG: tmp.logPath, FAKE_SBX_STATE: tmp.statePath },
    });

    expect(await sdk.sandboxes.version()).toBe("v0.54.1");

    await sdk.sandboxes.create({
      name: "demo-sbx",
      kit: "claude",
      workspaces: ["/repo", "/bundle:ro"],
      denyNetwork: ["evil.test"],
    });

    const list = await sdk.sandboxes.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "demo-sbx", status: "running", agent: "claude" });

    const info = await sdk.sandboxes.inspect("demo-sbx");
    expect(info.name).toBe("demo-sbx");
    expect(info.raw.inspected).toBe(true);

    const execRes = await sdk.sandboxes.exec("demo-sbx", [process.execPath, "-e", "process.stdout.write('ok-exec')"]);
    expect(execRes.stdout).toBe("ok-exec");

    const spawned = sdk.sandboxes.spawnExec("demo-sbx", [process.execPath, "-e", "process.stdout.write('ok-spawn')"]);
    const spawnOut = await new Promise<string>((resolve, reject) => {
      let buf = "";
      spawned.stdout.setEncoding("utf8");
      spawned.stdout.on("data", (d: string) => { buf += d; });
      spawned.once("error", reject);
      spawned.once("exit", () => resolve(buf));
    });
    expect(spawnOut).toBe("ok-spawn");

    await sdk.sandboxes.cp("/host/file", "demo-sbx:/tmp/file", { followLink: true });
    const published = await sdk.sandboxes.portsPublish("demo-sbx", ["3000:8080"]);
    expect(published[0]).toMatchObject({ hostPort: 3000, sandboxPort: 8080 });
    expect(await sdk.sandboxes.portsList("demo-sbx")).toHaveLength(1);
    await sdk.sandboxes.portsUnpublish("demo-sbx", ["3000:8080"]);
    expect(await sdk.sandboxes.portsList("demo-sbx")).toEqual([]);

    await sdk.sandboxes.stop("demo-sbx");
    const dryPrune = await sdk.sandboxes.prune({ dryRun: true });
    expect(dryPrune.removed).toEqual(["demo-sbx"]);
    expect(await sdk.sandboxes.list()).toHaveLength(1);

    const pruned = await sdk.sandboxes.prune({ force: true });
    expect(pruned.removed).toEqual(["demo-sbx"]);
    expect(await sdk.sandboxes.list()).toEqual([]);
  });

  it("should manage policy rules, pipe secrets strictly via stdin (never argv), and manage settings", async () => {
    const tmp = makeTmp();
    const sdk = new SandboxSdk({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_LOG: tmp.logPath, FAKE_SBX_STATE: tmp.statePath },
    });

    expect(await sdk.policy.getGlobalPreset()).toBe("allow-all");
    expect((await sdk.policy.list()).length).toBeGreaterThan(0);
    await sdk.policy.allowNetwork("localhost:8765", { sandbox: "s1" });
    await sdk.policy.denyNetwork("ads.example.test", { sandbox: "s1", protocol: "tcp" });
    await sdk.policy.removeNetwork({ sandbox: "s1", id: "rule-1" });

    const secretVal = "super-secret-value-never-in-argv";
    await sdk.secrets.set("anthropic", secretVal);
    await sdk.secrets.setCustom(secretVal, { hosts: ["api.example.test"], envName: "CUSTOM_KEY" });
    const listedSecrets = await sdk.secrets.list();
    expect(listedSecrets).toHaveLength(2);
    await sdk.secrets.remove("anthropic");
    expect(await sdk.secrets.list()).toHaveLength(1);

    // Secret value must NEVER appear in CLI argv logs
    const rawLog = fs.readFileSync(tmp.logPath, "utf8");
    expect(rawLog).not.toContain(secretVal);
    const secretCalls = readLog(tmp.logPath).filter((c) => c.args.includes("secret") && (c.args.includes("set") || c.args.includes("set-custom")));
    expect(secretCalls.every((c) => c.stdinLength === secretVal.length)).toBe(true);

    expect(await sdk.settings.list()).toHaveLength(1);
    await sdk.settings.set("proxy", "http://proxy.local:3128");
    const got = await sdk.settings.get("proxy");
    expect(got?.value).toBe("http://proxy.local:3128");
    await sdk.settings.unset("proxy");
    expect(await sdk.settings.get("proxy")).toBeNull();
  });

  it("should classify errors, redact secrets in stderrTail, and expose SbxCli compatibility facade", async () => {
    const tmp = makeTmp();
    const cli = new SbxCli({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_LOG: tmp.logPath, FAKE_SBX_FAIL: "create" },
    });

    await expect(cli.create({ name: "x", kit: "claude", workspaces: ["/repo"] })).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SbxCliError &&
        err.code === "sbx_failed" &&
        !err.stderrTail.includes("sk-ant-leaked-secret") &&
        err.stderrTail.includes("ANTHROPIC_API_KEY=[REDACTED]"),
    );

    const missing = new SandboxSdk({ bin: "/nonexistent/sbx-binary", runtimeCacheTtlMs: 0 });
    expect((await missing.runtime.get()).isInstalled).toBe(false);

    const signedOut = new SandboxSdk({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_FAIL: "login" },
      runtimeCacheTtlMs: 0,
    });
    const st = await signedOut.runtime.get();
    expect(st.isInstalled).toBe(true);
    expect(st.isSignedIn).toBe(false);

    expect(redactStderr("TOKEN=abc123 ok")).toBe("TOKEN=[REDACTED] ok");
  });
});

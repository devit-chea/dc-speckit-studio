import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openRegistryDatabase, type RegistryDatabase } from "../src/registry/database.js";
import { SessionRegistry } from "../src/registry/session-registry.js";
import { SandboxReaper } from "../src/sandbox/reaper.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const dbs: RegistryDatabase[] = [];
const tmpDirs: string[] = [];

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reaper-test-"));
  const repoDir = path.join(dir, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  execFileSync("git", ["-C", repoDir, "init", "-b", "main"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "config", "user.email", "dev@example.com"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "config", "user.name", "Dev"], { stdio: "pipe" });
  fs.writeFileSync(path.join(repoDir, "README.md"), "init\n");
  execFileSync("git", ["-C", repoDir, "add", "README.md"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "commit", "-m", "init"], { stdio: "pipe" });
  tmpDirs.push(dir);
  const db = openRegistryDatabase(null);
  dbs.push(db);
  return {
    dir,
    repoDir,
    logPath: path.join(dir, "sbx.jsonl"),
    statePath: path.join(dir, "state.json"),
    registry: new SessionRegistry(db.db),
  };
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("SandboxReaper", () => {
  it("should remove unregistered speckit-acp sandboxes, stop registered non-live shared & clone sandboxes for resume, and never touch speckit-job-* or user sandboxes", async () => {
    const { repoDir, logPath, statePath, registry } = makeEnv();
    const cli = new SbxCli({ bin: FAKE_SBX, env: { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath } });
    const at = new Date().toISOString();

    const sharedId = crypto.randomUUID();
    const cloneId = crypto.randomUUID();
    const sharedName = "speckit-acp-shared000001";
    const cloneName = "speckit-acp-clone0000002";
    const rogueName = "speckit-acp-unregistered";
    const jobName = "speckit-job-active000003";
    const userName = "my-personal-sandbox";

    await cli.create({ name: sharedName, kit: "shell", workspaces: [repoDir] });
    await cli.create({ name: cloneName, kit: "shell", workspaces: [repoDir], clone: true });
    await cli.exec(cloneName, [process.execPath, "-e", 'require("fs").writeFileSync("dirty.txt", "unsaved")']);
    await cli.create({ name: rogueName, kit: "shell", workspaces: [repoDir] });
    await cli.create({ name: jobName, kit: "shell", workspaces: [repoDir] });
    await cli.create({ name: userName, kit: "shell", workspaces: [repoDir] });

    registry.insert({
      id: sharedId,
      projectId: "demo",
      agentId: "claude",
      agentSessionId: "s1",
      cwd: repoDir,
      canLoad: true,
      canResume: true,
      canDelete: false,
      createdAt: at,
      updatedAt: at,
      lastActivityAt: at,
      sandboxName: sharedName,
      sandboxMode: "shared",
      sandboxStatus: "running",
    });
    registry.insert({
      id: cloneId,
      projectId: "demo",
      agentId: "claude",
      agentSessionId: "s2",
      cwd: repoDir,
      canLoad: true,
      canResume: true,
      canDelete: false,
      createdAt: at,
      updatedAt: at,
      lastActivityAt: at,
      sandboxName: cloneName,
      sandboxMode: "clone",
      sandboxStatus: "running",
    });

    const logs: string[] = [];
    const reaper = new SandboxReaper({
      cli,
      registry,
      isLiveSession: () => false,
      log: (msg) => logs.push(msg),
    });

    const report = await reaper.runOnce();
    expect(report.removed).toEqual([rogueName]);
    expect(report.stopped.sort()).toEqual([cloneName, sharedName].sort());
    expect(report.skipped).toContain(jobName);
    expect(report.skipped).toContain(userName);

    const remaining = (await cli.list()).map((s) => ({ name: s.name, status: s.status }));
    expect(remaining).toEqual(
      expect.arrayContaining([
        { name: sharedName, status: "stopped" },
        { name: cloneName, status: "stopped" },
        { name: jobName, status: "running" },
        { name: userName, status: "running" },
      ]),
    );
    expect(remaining.some((s) => s.name === rogueName)).toBe(false);
    expect(logs.length).toBeGreaterThanOrEqual(3);
  });

  it("should no-op with a single warning when sbx binary is missing", async () => {
    const { registry } = makeEnv();
    const missingCli = new SbxCli({ bin: "/nonexistent/sbx-reaper-missing" });
    const logs: string[] = [];
    const reaper = new SandboxReaper({
      cli: missingCli,
      registry,
      isLiveSession: () => false,
      log: (msg) => logs.push(msg),
    });
    await reaper.runOnce();
    await reaper.runOnce();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/sbx is not installed/i);
  });
});

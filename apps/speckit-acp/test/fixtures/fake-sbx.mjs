#!/usr/bin/env node
/**
 * Deterministic fake `sbx` CLI for automated gateway and REST tests (research.md R15).
 * Implements: version, create, exec, ls --json, stop, rm, policy ls --json, policy allow network.
 * Controlled via env vars:
 *   FAKE_SBX_LOG        - path to JSONL file recording every invocation
 *   FAKE_SBX_STATE      - path to JSON file storing active sandboxes (defaults next to FAKE_SBX_LOG)
 *   FAKE_SBX_FAIL       - comma-separated modes: create|exec|login|policy|timeout|ls|rm|stop
 *   FAKE_SBX_POLICY     - allow-all (default) | balanced | deny-all | uninitialized | unknown | bad-json
 *   FAKE_SBX_LS_JSON    - raw JSON string returned verbatim by `ls --json`
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rawArgs = process.argv.slice(2);
const failModes = new Set((process.env.FAKE_SBX_FAIL ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const logPath = process.env.FAKE_SBX_LOG;
const statePath = process.env.FAKE_SBX_STATE || (logPath ? `${logPath}.state.json` : null);

function appendLog(entry) {
  if (!logPath) return;
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, JSON.stringify(entry) + "\n", "utf8");
}

function loadState() {
  if (!statePath || !fs.existsSync(statePath)) return { sandboxes: {} };
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return { sandboxes: {} };
  }
}

function saveState(state) {
  if (!statePath) return;
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), "utf8");
}

appendLog({ args: rawArgs, cwd: process.cwd() });

// Strip global flags (--no-input, -D, --debug)
const args = [];
for (const a of rawArgs) {
  if (a === "--no-input" || a === "-D" || a === "--debug") continue;
  args.push(a);
}

const cmd = args[0];

if (cmd === "version") {
  process.stdout.write("sbx version v0.54.1 fake\n");
  process.exit(0);
}

if (failModes.has("login")) {
  process.stderr.write("error: docker login required: invalid_grant (run `sbx login`)\n");
  process.exit(1);
}

if (cmd === "policy") {
  const sub = args[1];
  if (sub === "ls") {
    if (failModes.has("policy")) {
      process.stderr.write("error: policy daemon unavailable\n");
      process.exit(1);
    }
    const mode = process.env.FAKE_SBX_POLICY || "allow-all";
    if (mode === "bad-json") {
      process.stdout.write("not json\n");
      process.exit(0);
    }
    if (mode === "unknown") {
      process.stdout.write(JSON.stringify({ unexpected: true }) + "\n");
      process.exit(0);
    }
    if (mode === "uninitialized") {
      process.stderr.write("error: policy not initialized; run `sbx policy init allow-all`\n");
      process.exit(1);
    }
    const rules = [];
    if (mode === "allow-all") {
      rules.push({
        id: "default-allow-all",
        name: "default-allow-all",
        scope: "global",
        applies_to: "all",
        resource_type: "network",
        decision: "allow",
        resources: ["**"],
        status: "active",
      });
    } else if (mode === "balanced") {
      rules.push({
        id: "balanced-allow-registry",
        name: "balanced-allow-registry",
        scope: "global",
        applies_to: "all",
        resource_type: "network",
        decision: "allow",
        resources: ["registry.npmjs.org:443", "github.com:443"],
        status: "active",
      });
    }
    rules.push({
      id: "default-deny-all",
      name: "default-deny-all",
      scope: "global",
      applies_to: "all",
      resource_type: "network",
      decision: "deny",
      resources: ["**"],
      status: "active",
    });
    process.stdout.write(JSON.stringify({ rules }) + "\n");
    process.exit(0);
  }
  if (sub === "allow") {
    if (failModes.has("policy")) {
      process.stderr.write("error: failed to add network policy rule\n");
      process.exit(1);
    }
    process.stdout.write("Added rule fake-rule\n");
    process.exit(0);
  }
  process.stderr.write(`unknown policy subcommand: ${sub}\n`);
  process.exit(1);
}

if (cmd === "ls") {
  if (failModes.has("ls")) {
    process.stderr.write("error: failed to list sandboxes\n");
    process.exit(1);
  }
  if (process.env.FAKE_SBX_LS_JSON !== undefined) {
    process.stdout.write(process.env.FAKE_SBX_LS_JSON + "\n");
    process.exit(0);
  }
  const state = loadState();
  const list = Object.values(state.sandboxes).map((s) => ({
    name: s.name,
    id: s.id,
    agent: s.agent,
    status: s.status,
    mounts: s.mounts,
    workspaces: s.workspaces,
    created_at: s.created_at,
  }));
  process.stdout.write(JSON.stringify(list) + "\n");
  process.exit(0);
}

if (cmd === "create") {
  if (failModes.has("timeout")) {
    setTimeout(() => {}, 600_000);
  } else {
    if (failModes.has("create")) {
      process.stderr.write("error: create failed: ANTHROPIC_API_KEY=sk-ant-secret123456\n");
      process.exit(1);
    }
    let name = `sandbox-${Date.now()}`;
    let isClone = false;
    const denyNetwork = [];
    const kits = [];
    const positionals = [];
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      if (a === "--name") { name = args[++i]; }
      else if (a === "--clone") { isClone = true; }
      else if (a === "--no-progress") { /* ignore */ }
      else if (a === "--deny-network") { denyNetwork.push(args[++i]); }
      else if (a === "--kit") { kits.push(args[++i]); }
      else if (a === "-e" || a === "--env" || a === "-t" || a === "--template") { i++; }
      else if (!a.startsWith("-")) { positionals.push(a); }
    }
    const agent = positionals[0] || "shell";
    const workspaceArg = positionals[1] || process.cwd();
    const hostWorkspace = workspaceArg.replace(/:ro$/, "");
    let cloneDir = null;
    if (isClone) {
      cloneDir = fs.mkdtempSync(path.join(os.tmpdir(), `fake-sbx-clone-${name}-`));
      try {
        execFileSync("git", ["clone", "--quiet", hostWorkspace, cloneDir], { stdio: "pipe" });
        execFileSync("git", ["-C", hostWorkspace, "remote", "add", `sandbox-${name}`, cloneDir], { stdio: "pipe" });
      } catch (err) {
        process.stderr.write(`error: clone failed: ${err instanceof Error ? err.message : String(err)}\n`);
        process.exit(1);
      }
    }
    const state = loadState();
    state.sandboxes[name] = {
      name,
      id: `fake-${name}`,
      agent,
      status: "running",
      mounts: positionals.slice(1),
      workspaces: [hostWorkspace],
      cloneDir,
      hostWorkspace,
      denyNetwork,
      kits,
      created_at: new Date().toISOString(),
    };
    saveState(state);
    process.stdout.write(`Created sandbox ${name}\n`);
    process.exit(0);
  }
}

if (cmd === "stop") {
  if (failModes.has("stop")) {
    process.stderr.write("error: stop failed\n");
    process.exit(1);
  }
  const name = args[1];
  const state = loadState();
  if (state.sandboxes[name]) {
    state.sandboxes[name].status = "stopped";
    saveState(state);
  }
  process.exit(0);
}

if (cmd === "rm") {
  if (failModes.has("rm")) {
    process.stderr.write("error: rm failed\n");
    process.exit(1);
  }
  const name = args.filter((a) => !a.startsWith("-"))[1];
  const state = loadState();
  const entry = state.sandboxes[name];
  if (entry) {
    if (entry.cloneDir) {
      try {
        execFileSync("git", ["-C", entry.hostWorkspace, "remote", "remove", `sandbox-${name}`], { stdio: "pipe" });
      } catch { /* remote may already be gone */ }
      fs.rmSync(entry.cloneDir, { recursive: true, force: true });
    }
    delete state.sandboxes[name];
    saveState(state);
  }
  process.exit(0);
}

if (cmd === "cp") {
  process.exit(0);
}

if (cmd === "exec") {
  if (failModes.has("timeout")) {
    setTimeout(() => {}, 600_000);
  } else {
    if (failModes.has("exec")) {
      process.stderr.write("error: sbx exec failed to attach\n");
      process.exit(125);
    }
    let workdir = null;
    const envOverrides = {};
    let idx = 1;
    while (idx < args.length && args[idx].startsWith("-")) {
      const flag = args[idx];
      if (flag === "-w" || flag === "--workdir") { workdir = args[++idx]; }
      else if (flag === "-e" || flag === "--env") {
        const kv = args[++idx];
        const eq = kv.indexOf("=");
        if (eq > 0) envOverrides[kv.slice(0, eq)] = kv.slice(eq + 1);
      }
      else if (flag === "--env-file") {
        const envPath = args[++idx];
        const lines = fs.readFileSync(envPath, "utf8").split("\n").filter(Boolean);
        for (const line of lines) {
          const eq = line.indexOf("=");
          if (eq > 0) envOverrides[line.slice(0, eq)] = line.slice(eq + 1);
        }
      }
      // -i, -t, -u handled
      else if (flag === "-u" || flag === "--user") { idx++; }
      idx++;
    }
    const name = args[idx++];
    const targetBin = args[idx++];
    const targetArgs = args.slice(idx);
    if (!name || !targetBin) {
      process.stderr.write("usage: sbx exec <sandbox> <cmd> [args...]\n");
      process.exit(125);
    }
    const state = loadState();
    const entry = state.sandboxes[name];
    if (entry && entry.status === "stopped") {
      entry.status = "running";
      saveState(state);
    }
    const runCwd = entry?.cloneDir ?? workdir ?? entry?.hostWorkspace ?? process.cwd();
    const child = spawn(targetBin, targetArgs, {
      cwd: runCwd,
      env: { ...process.env, ...envOverrides },
      stdio: ["inherit", "inherit", "inherit"],
    });
    child.on("error", (err) => {
      process.stderr.write(`fake-sbx exec spawn error: ${err.message}\n`);
      process.exit(127);
    });
    child.on("exit", (code, signal) => {
      if (signal) process.kill(process.pid, signal);
      process.exit(code ?? 1);
    });
  }
}

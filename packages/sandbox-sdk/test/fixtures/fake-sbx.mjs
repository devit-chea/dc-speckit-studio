#!/usr/bin/env node
/** Deterministic fake `sbx` CLI for `@speckit-studio/sandbox-sdk` unit tests. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rawArgs = process.argv.slice(2);
const failModes = new Set((process.env.FAKE_SBX_FAIL ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const logPath = process.env.FAKE_SBX_LOG;
const statePath = process.env.FAKE_SBX_STATE || (logPath ? `${logPath}.state.json` : null);

function readStdinIfPiped() {
  if (process.stdin.isTTY) return "";
  try {
    return fs.readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function appendLog(entry) {
  if (!logPath) return;
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, JSON.stringify(entry) + "\n", "utf8");
}

function loadState() {
  if (!statePath || !fs.existsSync(statePath)) {
    return { sandboxes: {}, secrets: [], settings: { "browser.enabled": { key: "browser.enabled", value: true, type: "bool", source: "default" } }, ports: {} };
  }
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

function saveState(state) {
  if (!statePath) return;
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), "utf8");
}

const args = rawArgs.filter((a) => a !== "--no-input" && a !== "--cloud" && a !== "-D" && a !== "--debug");
const cmd = args[0];

if (cmd === "version") {
  appendLog({ args: rawArgs });
  process.stdout.write("sbx version v0.54.1 fake\n");
  process.exit(0);
}

if (failModes.has("login")) {
  appendLog({ args: rawArgs });
  process.stderr.write("error: docker login required: invalid_grant (run `sbx login`)\n");
  process.exit(1);
}

if (cmd === "policy") {
  appendLog({ args: rawArgs });
  const sub = args[1];
  if (sub === "ls") {
    const mode = process.env.FAKE_SBX_POLICY || "allow-all";
    if (mode === "uninitialized") {
      process.stderr.write("error: policy not initialized; run `sbx policy init allow-all`\n");
      process.exit(1);
    }
    const rules = [];
    if (mode === "allow-all") {
      rules.push({ id: "default-allow-all", scope: "global", resource_type: "network", decision: "allow", resources: ["**"], status: "active" });
    } else if (mode === "balanced") {
      rules.push({ id: "balanced-allow", scope: "global", resource_type: "network", decision: "allow", resources: ["github.com:443"], status: "active" });
    }
    rules.push({ id: "default-deny-all", scope: "global", resource_type: "network", decision: "deny", resources: ["**"], status: "active" });
    process.stdout.write(JSON.stringify({ rules }) + "\n");
    process.exit(0);
  }
  if (sub === "allow" || sub === "deny" || sub === "rm") {
    process.stdout.write("ok\n");
    process.exit(0);
  }
}

if (cmd === "ls") {
  appendLog({ args: rawArgs });
  const state = loadState();
  process.stdout.write(JSON.stringify(Object.values(state.sandboxes)) + "\n");
  process.exit(0);
}

if (cmd === "inspect") {
  appendLog({ args: rawArgs });
  const name = args[1];
  const state = loadState();
  const sb = state.sandboxes[name];
  if (!sb) {
    process.stderr.write(`error: sandbox ${name} not found\n`);
    process.exit(1);
  }
  process.stdout.write(JSON.stringify({ ...sb, inspected: true }) + "\n");
  process.exit(0);
}

if (cmd === "create") {
  appendLog({ args: rawArgs });
  if (failModes.has("create")) {
    process.stderr.write("error: create failed ANTHROPIC_API_KEY=sk-ant-leaked-secret\n");
    process.exit(1);
  }
  let name = "sandbox";
  const pos = [];
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--name") name = args[++i];
    else if (a === "--deny-network" || a === "--kit" || a === "-e" || a === "--env") i++;
    else if (!a.startsWith("-")) pos.push(a);
  }
  const state = loadState();
  state.sandboxes[name] = {
    name,
    id: `id-${name}`,
    agent: pos[0] || "shell",
    status: "running",
    workspaces: pos.slice(1),
    mounts: pos.slice(1),
    created_at: new Date().toISOString(),
  };
  saveState(state);
  process.stdout.write(`Created ${name}\n`);
  process.exit(0);
}

if (cmd === "stop") {
  appendLog({ args: rawArgs });
  const name = args[1];
  const state = loadState();
  if (state.sandboxes[name]) {
    state.sandboxes[name].status = "stopped";
    saveState(state);
  }
  process.exit(0);
}

if (cmd === "rm") {
  appendLog({ args: rawArgs });
  const name = args.filter((a) => !a.startsWith("-"))[1];
  const state = loadState();
  delete state.sandboxes[name];
  saveState(state);
  process.exit(0);
}

if (cmd === "prune") {
  appendLog({ args: rawArgs });
  const isDry = args.includes("--dry-run");
  const state = loadState();
  const stopped = Object.values(state.sandboxes).filter((s) => s.status === "stopped").map((s) => s.name);
  if (!isDry) {
    for (const n of stopped) delete state.sandboxes[n];
    saveState(state);
  }
  process.stdout.write(JSON.stringify(stopped) + "\n");
  process.exit(0);
}

if (cmd === "cp") {
  appendLog({ args: rawArgs });
  process.exit(0);
}

if (cmd === "port") {
  appendLog({ args: rawArgs });
  const sub = args[1];
  const name = args[2];
  const state = loadState();
  if (sub === "ls") {
    process.stdout.write(JSON.stringify(state.ports[name] ?? []) + "\n");
    process.exit(0);
  }
  if (sub === "publish") {
    const specs = args.slice(3).filter((a) => !a.startsWith("-"));
    const mapped = specs.map((spec) => ({ host_ip: "127.0.0.1", host_port: 3000, sandbox_port: Number(spec.split(":").pop()) || 8080, protocol: "tcp4" }));
    state.ports[name] = mapped;
    saveState(state);
    process.stdout.write(JSON.stringify(mapped) + "\n");
    process.exit(0);
  }
  if (sub === "unpublish") {
    delete state.ports[name];
    saveState(state);
    process.exit(0);
  }
}

if (cmd === "secret") {
  const sub = args[1];
  const stdinVal = sub === "set" || sub === "set-custom" ? readStdinIfPiped() : "";
  appendLog({ args: rawArgs, stdinLength: stdinVal.length });
  const state = loadState();
  if (sub === "ls") {
    process.stdout.write(JSON.stringify(state.secrets) + "\n");
    process.exit(0);
  }
  if (sub === "set") {
    const service = args[2];
    state.secrets.push({ service, scope: args.includes("--sandbox") ? "sandbox" : "global" });
    saveState(state);
    process.exit(0);
  }
  if (sub === "set-custom") {
    const envIdx = args.indexOf("--env");
    const hostIdx = args.indexOf("--host");
    state.secrets.push({ env_name: envIdx > -1 ? args[envIdx + 1] : "", host: hostIdx > -1 ? args[hostIdx + 1] : "", scope: "global" });
    saveState(state);
    process.exit(0);
  }
  if (sub === "rm") {
    const service = args[2];
    state.secrets = state.secrets.filter((s) => s.service !== service);
    saveState(state);
    process.exit(0);
  }
}

if (cmd === "settings") {
  appendLog({ args: rawArgs });
  const sub = args[1];
  const state = loadState();
  if (sub === "ls") {
    process.stdout.write(JSON.stringify(Object.values(state.settings)) + "\n");
    process.exit(0);
  }
  if (sub === "get") {
    const key = args.filter((a) => !a.startsWith("-"))[2];
    process.stdout.write(JSON.stringify(state.settings[key] ?? null) + "\n");
    process.exit(0);
  }
  if (sub === "set") {
    const key = args[2];
    const value = args[3];
    state.settings[key] = { key, value, source: "user" };
    saveState(state);
    process.exit(0);
  }
  if (sub === "unset") {
    delete state.settings[args[2]];
    saveState(state);
    process.exit(0);
  }
}

if (cmd === "exec") {
  appendLog({ args: rawArgs });
  if (failModes.has("exec")) {
    process.stderr.write("error: exec failed\n");
    process.exit(125);
  }
  let idx = 1;
  while (idx < args.length && args[idx].startsWith("-")) {
    const f = args[idx];
    if (f === "-w" || f === "-u" || f === "-e" || f === "--env-file") idx++;
    idx++;
  }
  idx++; // skip sandbox name
  const target = args[idx++];
  const targetArgs = args.slice(idx);
  const child = spawn(target, targetArgs, { stdio: "inherit", shell: false });
  child.on("exit", (code) => process.exit(code ?? 1));
}

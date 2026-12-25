import { ndJsonStream } from "@agentclientprotocol/sdk";
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import type { AgentSpec } from "./agents.js";
import type { AgentConnector } from "./session.js";

const STDERR_TAIL_CHARS = 4_000;
const KILL_GRACE_MS = 3_000;

/** Never leak the gateway's own Spec Kit credentials into third-party agent processes. */
const STRIPPED_ENV_KEYS = [
  "SPECKIT_REST_API_KEY",
  "SPECKIT_REST_API_KEYS",
  "SPECKIT_REST_API_KEY_FILE",
  "SPECKIT_REST_TOKEN",
  "SPECKIT_REST_TOKEN_FILE",
  "SPECKIT_REST_TOKENS_FILE",
];

function agentEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...(extra ?? {}) };
  for (const key of STRIPPED_ENV_KEYS) delete env[key];
  return env;
}

/** Spawns an ACP agent over stdio (newline-delimited JSON-RPC) in the project directory. */
export const spawnAgentProcess: AgentConnector = (spec: AgentSpec, cwd: string) => {
  const child = spawn(spec.command, spec.args, { cwd, env: agentEnv(spec.env), stdio: ["pipe", "pipe", "pipe"] });

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS);
  });

  const exited = new Promise<string>((resolve) => {
    child.once("error", (error) => resolve(error.message));
    child.once("exit", (code, signal) => resolve(signal ? `signal ${signal}` : `exit code ${code}`));
  });

  const stream = ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );

  const dispose = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    const forceKill = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }, KILL_GRACE_MS);
    forceKill.unref();
  };

  return { kind: "stream", stream, dispose, exited, stderrTail: () => stderr };
};

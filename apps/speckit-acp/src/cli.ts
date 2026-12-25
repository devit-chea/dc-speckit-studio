#!/usr/bin/env node
import { SbxCli } from "@speckit-studio/sandbox-sdk";
import path from "node:path";
import { parseArgs } from "node:util";
import { AgentAvailabilityCache, loadAgentSpecs } from "./agents.js";
import { RestTokenVerifier } from "./auth.js";
import { loadConfig } from "./config.js";
import { spawnAgentProcess } from "./process.js";
import { RestProjectResolver } from "./projects.js";
import { REGISTRY_FILE } from "./registry/database.js";
import { DockerSandboxConnector } from "./sandbox/sandbox-connector.js";
import { buildGateway } from "./server.js";
import { GATEWAY_VERSION } from "./session.js";

const SHUTDOWN_DEADLINE_MS = 5_000;

const HELP = `speckit-acp ${GATEWAY_VERSION} - Agent Client Protocol gateway for Spec Kit Studio

Runs ACP agent harnesses (installed from the ACP Registry, added as local commands,
or supplied via --agents) in registered Spec Kit projects and streams them over HTTP + SSE.
Authenticates with the same bearer tokens as speckit-rest.

Usage: speckit-acp [options]

Options:
  --port <port>        Port to listen on (default: 8766)
  --rest-url <url>     speckit-rest base URL (default: http://127.0.0.1:8765)
  --agents <file>      JSON file defining initial agent specs
  --state-dir <dir>    Where sessions are stored (default: $XDG_STATE_HOME/speckit-acp)
  -h, --help           Show this help

Environment:
  SPECKIT_ACP_HOST, SPECKIT_ACP_PORT, SPECKIT_REST_URL, SPECKIT_ERD_URL, SPECKIT_SYSTEM_DESIGN_URL,
  SPECKIT_ACP_ALLOWED_ORIGINS, SPECKIT_ACP_AGENTS_FILE, SPECKIT_ACP_MAX_SESSIONS, SPECKIT_ACP_STATE_DIR,
  SPECKIT_MCP_CLI ("" disables Spec Kit tools)
`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      port: { type: "string" },
      "rest-url": { type: "string" },
      agents: { type: "string" },
      "state-dir": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return;
  }

  const config = loadConfig(process.env, {
    ...(values.port ? { port: Number(values.port) } : {}),
    ...(values["rest-url"] ? { restUrl: values["rest-url"].replace(/\/+$/, "") } : {}),
    ...(values.agents ? { agentsFile: values.agents } : {}),
    ...(values["state-dir"] ? { stateDir: path.resolve(values["state-dir"]) } : {}),
  });
  const agents = loadAgentSpecs(config.agentsFile);
  const sbxCli = new SbxCli({ bin: config.sbxBin });
  const sandboxRuntime = sbxCli.sdk.runtime;
  const connector = new DockerSandboxConnector({
    cli: sbxCli,
    runtimeStatus: sandboxRuntime,
    restUrl: config.restUrl,
    mcpSandboxDir: config.mcpSandboxDir,
    startTimeoutMs: config.sandboxStartTimeoutMs,
    fallbackConnector: spawnAgentProcess,
  });
  const { app, reaper, catalog } = buildGateway({
    config,
    agents,
    verifier: new RestTokenVerifier(config.restUrl),
    projects: new RestProjectResolver(config.restUrl, fetch, config.erdUrl, config.systemDesignUrl),
    connector,
    sbxCli,
    sandboxRuntime,
    logger: true,
  });
  reaper.start(config.reaperIntervalMs);

  const shutdown = () => {
    // Never hang on shutdown: agent processes are already stopped in preClose.
    setTimeout(() => process.exit(1), SHUTDOWN_DEADLINE_MS).unref();
    void app.close().then(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await app.listen({ host: config.host, port: config.port });
  const configured = await new AgentAvailabilityCache().list(catalog.listSpecs({ includeDisabled: true }));
  const available =
    configured.length > 0
      ? configured
          .map((a) => `${a.id}${a.enabled === false ? " (disabled)" : a.isAvailable ? "" : " (not installed)"}`)
          .join(", ")
      : "(none — install from ACP Registry in Settings)";
  process.stderr.write(
    `speckit-acp ${GATEWAY_VERSION} on http://${config.host}:${config.port} -> ${config.restUrl}\n` +
      `agents: ${available}\n` +
      `sessions: ${config.stateDir ? path.join(config.stateDir, REGISTRY_FILE) : "(in-memory)"}\n` +
      `spec kit tools: ${config.mcpCliPath ?? "disabled (build apps/speckit-mcp or set SPECKIT_MCP_CLI)"}\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`speckit-acp error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});

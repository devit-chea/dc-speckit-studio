#!/usr/bin/env node
import { SandboxSdk } from "@speckit-studio/sandbox-sdk";
import { parseArgs } from "node:util";
import { RestTokenVerifier } from "./auth.js";
import { loadConfig } from "./config.js";
import { buildSandboxServer } from "./server.js";

const SHUTDOWN_DEADLINE_MS = 5_000;
const VERSION = "0.1.0";

const HELP = `speckit-sandbox ${VERSION} - Docker Sandboxes HTTP service & CLI for Spec Kit Studio

Usage:
  speckit-sandbox [serve] [--port 8767] [--rest-url http://127.0.0.1:8765]
  speckit-sandbox status [--json]
  speckit-sandbox ls [--json]
  speckit-sandbox inspect <name>
  speckit-sandbox stop <name>
  speckit-sandbox rm <name>
  speckit-sandbox prune [--dry-run]

Environment:
  SPECKIT_SANDBOX_HOST, SPECKIT_SANDBOX_PORT, SPECKIT_REST_URL,
  SPECKIT_SANDBOX_ALLOWED_ORIGINS, SPECKIT_SBX_BIN
`;

async function runServe(rawArgs: string[]): Promise<void> {
  const { values } = parseArgs({
    args: rawArgs,
    options: {
      port: { type: "string" },
      "rest-url": { type: "string" },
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
  });
  const { app } = buildSandboxServer({
    config,
    verifier: new RestTokenVerifier(config.restUrl),
    logger: true,
  });

  const shutdown = () => {
    setTimeout(() => process.exit(1), SHUTDOWN_DEADLINE_MS).unref();
    void app.close().then(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await app.listen({ host: config.host, port: config.port });
  process.stderr.write(`speckit-sandbox ${VERSION} listening on http://${config.host}:${config.port}\n`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const sub = argv[0];

  if (sub === "-h" || sub === "--help") {
    process.stdout.write(HELP);
    return;
  }
  if (!sub || sub === "serve" || sub.startsWith("-")) {
    await runServe(sub === "serve" ? argv.slice(1) : argv);
    return;
  }

  const sdk = new SandboxSdk({ bin: process.env.SPECKIT_SBX_BIN || "sbx" });
  const rest = argv.slice(1);
  const asJson = rest.includes("--json");

  switch (sub) {
    case "status": {
      const st = await sdk.runtime.get({ refresh: true });
      process.stdout.write(
        asJson
          ? `${JSON.stringify(st, null, 2)}\n`
          : `installed=${st.isInstalled} version=${st.version ?? "-"} signedIn=${st.isSignedIn} policy=${st.globalPreset}\n`,
      );
      return;
    }
    case "ls": {
      const list = await sdk.sandboxes.list();
      if (asJson) {
        process.stdout.write(`${JSON.stringify(list, null, 2)}\n`);
      } else if (list.length === 0) {
        process.stdout.write("No sandboxes.\n");
      } else {
        for (const sb of list) {
          process.stdout.write(`${sb.name}\t${sb.status}\t${sb.agent ?? "-"}\t${sb.workspaces.join(", ")}\n`);
        }
      }
      return;
    }
    case "inspect": {
      const name = rest.find((a) => !a.startsWith("-"));
      if (!name) throw new Error("Usage: speckit-sandbox inspect <name>");
      const info = await sdk.sandboxes.inspect(name);
      process.stdout.write(`${JSON.stringify(info, null, 2)}\n`);
      return;
    }
    case "stop": {
      const name = rest.find((a) => !a.startsWith("-"));
      if (!name) throw new Error("Usage: speckit-sandbox stop <name>");
      await sdk.sandboxes.stop(name);
      process.stdout.write(`Stopped ${name}\n`);
      return;
    }
    case "rm": {
      const name = rest.find((a) => !a.startsWith("-"));
      if (!name) throw new Error("Usage: speckit-sandbox rm <name>");
      await sdk.sandboxes.remove(name);
      process.stdout.write(`Removed ${name}\n`);
      return;
    }
    case "prune": {
      const dryRun = rest.includes("--dry-run");
      const res = await sdk.sandboxes.prune({ dryRun, force: !dryRun });
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      return;
    }
    default:
      throw new Error(`Unknown subcommand "${sub}". Run speckit-sandbox --help for usage.`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`speckit-sandbox: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

#!/usr/bin/env node
// Fake `specify` used by the test suite. Behaviour is selected by the first positional
// (the value after `--`), so tests can trigger failures, hangs, etc.
import fs from "node:fs";

const args = process.argv.slice(2);
const dd = args.indexOf("--");
const positionals = dd === -1 ? [] : args.slice(dd + 1);
const first = positionals[0];
const json = args.includes("--json");

if (args[0] === "mcp") {
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { echoMethod: msg.method } }) + "\n");
      }
    }
  });
  process.stdin.resume();
  await new Promise(() => {});
}

if (args[0] === "version" && json) {
  process.stdout.write(JSON.stringify({ cli_version: process.env.FAKE_SPECIFY_VERSION || "1.4.6" }));
  process.exit(0);
}

if (args[0] === "init") {
  const sleepInit = (ms) => new Promise((r) => setTimeout(r, ms));
  const mode = process.env.FAKE_SPECIFY_INIT_MODE || "ok";
  const integIdx = args.indexOf("--integration");
  const integ = integIdx !== -1 ? args[integIdx + 1] : undefined;
  if (mode === "fail" || integ === "fail-init") {
    process.stderr.write("simulated specify init failure\n");
    process.exit(1);
  }
  if (mode === "timeout" || integ === "hang-init") {
    process.stdout.write("initializing...\n");
    await sleepInit(60_000);
  }
  const cwd = process.cwd();
  fs.mkdirSync(`${cwd}/.specify/memory`, { recursive: true });
  fs.writeFileSync(`${cwd}/.specify/memory/constitution.md`, "# Group Constitution\n");
  fs.writeFileSync(`${cwd}/.specify/init-options.json`, JSON.stringify({ integration: integ || "default" }) + "\n");
  process.stdout.write(`Initialized Spec Kit in ${cwd}\n`);
  process.exit(0);
}

if (args[0] === "integration" && args[1] === "install") {
  const key = args[args.length - 1];
  if (key === "fail-install") {
    process.stderr.write("simulated integration install failure\n");
    process.exit(1);
  }
  const cwd = process.cwd();
  fs.mkdirSync(`${cwd}/.specify/integrations`, { recursive: true });
  fs.writeFileSync(`${cwd}/.specify/integrations/${key}.json`, JSON.stringify({ key }) + "\n");
  process.stdout.write(`Installed integration ${key}\n`);
  process.exit(0);
}

const info = {
  argv: args,
  cwd: process.cwd(),
  env: {
    NO_COLOR: process.env.NO_COLOR,
    hasRestToken: Boolean(process.env.SPECKIT_REST_API_KEY || process.env.SPECKIT_REST_TOKEN),
    SPECIFY_FEATURE: process.env.SPECIFY_FEATURE ?? null,
    SPECIFY_FEATURE_DIRECTORY: process.env.SPECIFY_FEATURE_DIRECTORY ?? null,
  },
  workflowYaml: null,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (first === "fail") {
  process.stderr.write(JSON.stringify({ error: "boom" }));
  process.exit(1);
}
if (first === "notproject") {
  process.stderr.write(JSON.stringify({ error: "Not a Spec Kit project (no .specify/ directory)" }));
  process.exit(1);
}
if (first === "hang") {
  process.stdout.write("started\n");
  await sleep(60_000);
}
if (first === "slow") {
  process.stdout.write(`start ${Date.now()}\n`);
  await sleep(300);
  process.stdout.write(`end ${Date.now()}\n`);
}
if (first === "ansi") {
  process.stdout.write("\u001b[31mred\u001b[0m text\n");
  process.exit(0);
}

if (args[0] === "workflow" && args[1] === "run") {
  if (first && fs.existsSync(first)) {
    info.workflowYaml = fs.readFileSync(first, "utf8");
  }
  process.stderr.write("step 1\n");
  await sleep(50);
}

if (json) process.stdout.write(JSON.stringify(info));
else process.stdout.write(`ok ${JSON.stringify(args)}\n`);

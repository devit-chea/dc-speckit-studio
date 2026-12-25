// pm2 process file for running the built studio locally (`pnpm pm2:start`).
// Runs the same four services as `pnpm start`, from their build output, so
// `pnpm build` must run first (the pm2:start script does this).
// Logs go to .run/pm2/ (gitignored).
const fs = require("node:fs");
const path = require("node:path");

const LOG_DIR = path.join(__dirname, ".run", "pm2");
fs.mkdirSync(LOG_DIR, { recursive: true });

/**
 * Prefer the unversioned `node` symlink on PATH (e.g. `/opt/homebrew/bin/node`)
 * over `process.execPath` (which resolves to a versioned Cellar path like
 * `/opt/homebrew/Cellar/node/26.15.0/bin/node` and breaks on `brew upgrade node`).
 */
function resolveNodeBinary() {
  const binName = process.platform === "win32" ? "node.exe" : "node";
  const pathDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = path.join(dir, binName);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // continue searching PATH
    }
  }
  return process.execPath;
}

const NODE_BIN = resolveNodeBinary();

/**
 * Spawn `node <entry>` as a plain binary (interpreter "none") instead of pm2's
 * default fork wrapper. The wrapper rewrites process.argv[1], which breaks the
 * entry-point guards in apps/speckit-acp and apps/speckit-sandbox.
 */
function defineService({ name, cwd, entry, args = [] }) {
  return {
    name,
    cwd: path.join(__dirname, cwd),
    script: NODE_BIN,
    args: [entry, ...args],
    interpreter: "none",
    autorestart: true,
    exp_backoff_restart_delay: 200,
    // Keep min_uptime * max_restarts (50s) above the ~23s cumulative backoff of
    // 10 crashes so max_restarts actually trips instead of looping forever in
    // `waiting restart`.
    min_uptime: 5000,
    max_restarts: 10,
    kill_timeout: 5000,
    time: true,
    out_file: path.join(LOG_DIR, `${name}.out.log`),
    error_file: path.join(LOG_DIR, `${name}.err.log`),
  };
}

module.exports = {
  apps: [
    defineService({ name: "speckit-rest", cwd: "apps/speckit-rest", entry: "dist/main.js" }),
    defineService({ name: "speckit-acp", cwd: "apps/speckit-acp", entry: "dist/cli.js" }),
    defineService({ name: "speckit-sandbox", cwd: "apps/speckit-sandbox", entry: "dist/cli.js" }),
    defineService({ name: "speckit-erd", cwd: "apps/speckit-erd", entry: "dist/main.js" }),
    defineService({ name: "speckit-system-design", cwd: "apps/speckit-system-design", entry: "dist/main.js" }),
    defineService({ name: "speckit-ide", cwd: "apps/speckit-ide", entry: "dist/main.js" }),
    // `vite preview` serves the web build on 127.0.0.1:4173 and proxies /v1 to the services above.
    defineService({
      name: "speckit-web",
      cwd: "apps/speckit-web",
      entry: "node_modules/vite/bin/vite.js",
      args: ["preview"],
    }),
  ],
};

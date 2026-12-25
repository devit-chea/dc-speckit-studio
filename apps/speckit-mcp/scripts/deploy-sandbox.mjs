#!/usr/bin/env node
/**
 * Assembles a self-contained, read-only-mountable production bundle of `speckit-mcp`
 * in `apps/speckit-mcp/sandbox-bundle/` with zero broken symlinks and zero network access required.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(pkgDir, "sandbox-bundle");
const outModules = path.join(outDir, "node_modules");

if (fs.existsSync(outDir)) {
  for (const entry of fs.readdirSync(outDir)) {
    fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
  }
}
fs.mkdirSync(outModules, { recursive: true });

// Copy speckit-mcp dist, bundled Agent Skills, and package.json
fs.cpSync(path.join(pkgDir, "dist"), path.join(outDir, "dist"), { recursive: true });
const skillsSrc = path.join(pkgDir, "skills");
if (fs.existsSync(skillsSrc)) {
  fs.cpSync(skillsSrc, path.join(outDir, "skills"), { recursive: true });
}
fs.copyFileSync(path.join(pkgDir, "package.json"), path.join(outDir, "package.json"));

// Recursively copy production dependencies (dereferencing symlinks) into outModules
const copied = new Set();

function resolvePkgDir(name, fromDir) {
  let cur = fromDir;
  for (;;) {
    const candidate = path.join(cur, "node_modules", name);
    if (fs.existsSync(candidate)) return fs.realpathSync(candidate);
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

function copyDepTree(pkgName, fromDir) {
  if (copied.has(pkgName)) return;
  const realDir = resolvePkgDir(pkgName, fromDir);
  if (!realDir) return;
  copied.add(pkgName);

  const dest = path.join(outModules, pkgName);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(realDir, dest, {
    recursive: true,
    dereference: true,
    filter: (src) => {
      const rel = path.relative(realDir, src);
      if (!rel) return true;
      return !rel.split(path.sep).includes("node_modules");
    },
  });

  const pkgJsonPath = path.join(realDir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) return;
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  const deps = { ...(pkgJson.dependencies ?? {}), ...(pkgJson.optionalDependencies ?? {}) };
  for (const depName of Object.keys(deps)) {
    copyDepTree(depName, realDir);
  }
}

const rootPkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
for (const depName of Object.keys(rootPkg.dependencies ?? {})) {
  copyDepTree(depName, pkgDir);
}

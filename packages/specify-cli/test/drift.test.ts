import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMMANDS, EXCLUDED_COMMANDS, EXCLUDED_OPTIONS } from "../src/index.js";

interface Param {
  name: string;
  kind: "argument" | "option";
  opts: string[];
  flag: boolean;
  multiple: boolean;
  required: boolean;
}
interface Leaf {
  path: string[];
  params: Param[];
}

/** Compare the registry against a CLI command tree; returns human-readable problems. */
export function checkDrift(tree: Leaf[]): string[] {
  const problems: string[] = [];
  const leaves = new Map(tree.map((l) => [l.path.join(" "), l]));

  for (const spec of COMMANDS) {
    const key = spec.cli.join(" ");
    const leaf = leaves.get(key);
    if (!leaf) {
      problems.push(`registry command "${spec.id}" maps to "${key}", which the CLI no longer has`);
      continue;
    }
    const cliFlags = new Set(
      leaf.params.filter((p) => p.kind === "option").map((p) => p.opts.find((o) => o.startsWith("--"))!),
    );
    for (const p of spec.params) {
      if (p.flag && !cliFlags.has(p.flag)) problems.push(`"${spec.id}" exposes ${p.flag}, unknown to "${key}"`);
    }
    for (const f of spec.fixedArgs ?? []) {
      if (f.startsWith("--") && !cliFlags.has(f)) problems.push(`"${spec.id}" fixes ${f}, unknown to "${key}"`);
    }
    if (spec.json && !cliFlags.has("--json")) problems.push(`"${spec.id}" requests --json, unsupported by "${key}"`);
    const cliPositionals = leaf.params.filter((p) => p.kind === "argument").length;
    const specPositionals = spec.params.filter((p) => !p.flag).length;
    if (specPositionals > cliPositionals) {
      problems.push(`"${spec.id}" has ${specPositionals} positionals, CLI "${key}" accepts ${cliPositionals}`);
    }
  }

  for (const [key, leaf] of leaves) {
    if (EXCLUDED_COMMANDS[key]) continue;
    const specs = COMMANDS.filter((s) => s.cli.join(" ") === key);
    if (specs.length === 0) {
      problems.push(`CLI command "${key}" is not exposed (add it to the registry or EXCLUDED_COMMANDS)`);
      continue;
    }
    const exposedFlags = new Set<string>();
    for (const s of specs) {
      for (const p of s.params) if (p.flag) exposedFlags.add(p.flag);
      for (const f of s.fixedArgs ?? []) exposedFlags.add(f);
    }
    for (const p of leaf.params) {
      if (p.kind !== "option") continue;
      const flag = p.opts.find((o) => o.startsWith("--"))!;
      if (flag === "--json") {
        if (!specs.every((s) => s.json)) problems.push(`"${key}" supports --json but a registry entry does not use it`);
        continue;
      }
      if (EXCLUDED_OPTIONS[`${key} ${flag}`]) continue;
      if (!exposedFlags.has(flag)) problems.push(`option ${flag} of "${key}" is not exposed`);
    }
    const cliPositionals = leaf.params.filter((p) => p.kind === "argument").length;
    const best = Math.max(...specs.map((s) => s.params.filter((p) => !p.flag).length));
    if (best < cliPositionals) problems.push(`"${key}" has ${cliPositionals} positionals but the registry exposes at most ${best}`);
  }
  return problems;
}

const root = path.resolve(import.meta.dirname, "..");

describe("registry vs CLI snapshot (tools/cli-tree.json)", () => {
  const tree = JSON.parse(readFileSync(path.join(root, "tools", "cli-tree.json"), "utf8")) as Leaf[];

  it("exposes every CLI command and option", () => {
    expect(checkDrift(tree)).toEqual([]);
  });

  it("uses unique ids and unique method+route pairs", () => {
    const ids = new Set<string>();
    const routes = new Set<string>();
    for (const c of COMMANDS) {
      expect(ids.has(c.id), `duplicate id ${c.id}`).toBe(false);
      ids.add(c.id);
      const k = `${c.method} ${c.scope} ${c.route}`;
      expect(routes.has(k), `duplicate route ${k}`).toBe(false);
      routes.add(k);
    }
  });

  it("has a path param for every :segment backed by a positional spec param", () => {
    for (const c of COMMANDS) {
      for (const m of c.route.matchAll(/:([A-Za-z_]+)/g)) {
        const p = c.params.find((x) => x.name === m[1]);
        expect(p, `${c.id}: route param :${m[1]} has no matching param`).toBeDefined();
        expect(p!.flag, `${c.id}: :${m[1]} must be positional`).toBeUndefined();
      }
    }
  });
});

// Optional: compare against the *installed* CLI. Set SPECIFY_PYTHON to the python that has
// specify_cli installed (e.g. the venv python) to enable.
const livePython = process.env.SPECIFY_PYTHON;
describe.skipIf(!livePython)("registry vs live CLI", () => {
  it("has no drift", () => {
    const out = execFileSync(livePython!, [path.join(root, "tools", "dump_cli.py")], { encoding: "utf8" });
    expect(checkDrift(JSON.parse(out) as Leaf[])).toEqual([]);
  });
});

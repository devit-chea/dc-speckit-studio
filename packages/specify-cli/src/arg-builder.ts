import fs from "node:fs/promises";
import path from "node:path";
import { invalidRequest, policyForbidden } from "./errors.js";
import type { CommandSpec, ParamSpec } from "./types.js";

/** Names handled by higher-level route/orchestration layers, never forwarded to the CLI. */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(["confirm", "async"]);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,127}$/;
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const MAX_STR = 2048;
const MAX_VALUE = 8192;

export interface BuildContext {
  /** Return true when `absPath` resolves inside an allowed workspace/project root. */
  isPathAllowed: (absPath: string) => boolean | Promise<boolean>;
  /** Directory used to resolve relative paths. */
  baseDir: string;
  allowTrust: boolean;
}

function within(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function realpathLoose(p: string): Promise<string> {
  const abs = path.resolve(p);
  const tail: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      const real = await fs.realpath(cur);
      return path.join(real, ...tail.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

/**
 * Create a symlink-safe `isPathAllowed` predicate confined to the given allowed root directories.
 * Useful for standalone consumers that do not use a ProjectRegistry.
 */
export function createRootPathChecker(roots: readonly string[]): (absPath: string) => Promise<boolean> {
  let cachedRoots: Promise<string[]> | undefined;
  const getRealRoots = (): Promise<string[]> => {
    if (!cachedRoots) {
      cachedRoots = Promise.all(roots.map((r) => realpathLoose(r)));
    }
    return cachedRoots;
  };
  return async (absPath: string): Promise<boolean> => {
    const resolved = await realpathLoose(absPath);
    const realRoots = await getRealRoots();
    return realRoots.some((root) => within(root, resolved));
  };
}

export function toBool(name: string, v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    if (/^(true|1|yes|on)$/i.test(v)) return true;
    if (/^(false|0|no|off|)$/i.test(v)) return false;
  }
  throw invalidRequest(`"${name}" must be a boolean`);
}

function toStr(name: string, v: unknown, max = MAX_STR): string {
  if (typeof v !== "string") throw invalidRequest(`"${name}" must be a string`);
  if (v.includes("\0")) throw invalidRequest(`"${name}" contains a NUL byte`);
  if (v.length > max) throw invalidRequest(`"${name}" is too long (max ${max})`);
  return v;
}

function toInt(name: string, v: unknown): string {
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw invalidRequest(`"${name}" must be an integer`);
  return String(n);
}

function toId(name: string, v: unknown): string {
  const s = toStr(name, v, 128);
  if (!ID_RE.test(s) || s.split("/").includes("..")) {
    throw invalidRequest(`"${name}" is not a valid identifier`);
  }
  return s;
}

function toUrl(name: string, v: unknown): string {
  const s = toStr(name, v);
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw invalidRequest(`"${name}" must be a valid URL`);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    throw invalidRequest(`"${name}" must be an http(s) URL`);
  }
  if (u.username || u.password) {
    throw invalidRequest(`"${name}" must not embed credentials; use the server's environment instead`);
  }
  return u.toString();
}

async function toPath(name: string, v: unknown, ctx: BuildContext): Promise<string> {
  const s = toStr(name, v);
  if (s.trim() === "") throw invalidRequest(`"${name}" must not be empty`);
  const abs = path.resolve(ctx.baseDir, s);
  if (!(await ctx.isPathAllowed(abs))) {
    throw policyForbidden("path_not_allowed", `"${name}" must be inside an allowed project root`);
  }
  return abs;
}

const PATHISH_RE = /[\\/]|\.(ya?ml|json)$/i;

async function toSource(name: string, v: unknown, ctx: BuildContext): Promise<string> {
  const s = toStr(name, v);
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(s)) return toUrl(name, s);
  if (PATHISH_RE.test(s)) return toPath(name, s, ctx);
  return toId(name, s);
}

function toKvList(name: string, v: unknown): string[] {
  const out: string[] = [];
  const add = (k: string, val: unknown) => {
    if (!KEY_RE.test(k)) throw invalidRequest(`"${name}" has an invalid key "${k}"`);
    if (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean") {
      throw invalidRequest(`"${name}.${k}" must be a string, number or boolean`);
    }
    out.push(`${k}=${toStr(`${name}.${k}`, String(val), MAX_VALUE)}`);
  };
  if (Array.isArray(v)) {
    for (const item of v) {
      const s = toStr(name, item, MAX_VALUE);
      const i = s.indexOf("=");
      if (i < 1) throw invalidRequest(`"${name}" entries must look like key=value`);
      add(s.slice(0, i), s.slice(i + 1));
    }
  } else if (v && typeof v === "object") {
    for (const [k, val] of Object.entries(v)) add(k, val);
  } else {
    throw invalidRequest(`"${name}" must be an object or a list of key=value strings`);
  }
  return out;
}

async function convert(p: ParamSpec, v: unknown, ctx: BuildContext): Promise<string[]> {
  switch (p.type) {
    case "id":
      return [toId(p.name, v)];
    case "str":
      return [toStr(p.name, v)];
    case "int":
      return [toInt(p.name, v)];
    case "url":
      return [toUrl(p.name, v)];
    case "path":
      return [await toPath(p.name, v, ctx)];
    case "source":
      return [await toSource(p.name, v, ctx)];
    case "kvmap":
      return toKvList(p.name, v);
    case "bool":
      throw new Error("unreachable");
  }
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);

/** Validate `input` against the command spec and build the argv (without the binary). */
export async function buildArgs(
  spec: CommandSpec,
  input: Record<string, unknown>,
  ctx: BuildContext,
): Promise<string[]> {
  const known = new Set(spec.params.map((p) => p.name));
  for (const key of Object.keys(input)) {
    if (!known.has(key) && !RESERVED_KEYS.has(key)) {
      throw invalidRequest(`Unknown parameter "${key}" for ${spec.cli.join(" ")}`, {
        allowed: [...known],
      });
    }
  }

  const devMode = input["dev"] !== undefined && toBool("dev", input["dev"]);

  const optionArgs: string[] = [...spec.cli];
  const positionals: string[] = [];

  for (const p of spec.params) {
    const raw = input[p.name];
    const present = raw !== undefined && raw !== null;
    if (!present) {
      if (p.required) throw invalidRequest(`Missing required parameter "${p.name}"`);
      continue;
    }

    if (p.type === "bool") {
      if (!toBool(p.name, raw)) continue;
      if (p.trust && !ctx.allowTrust) {
        throw policyForbidden(
          "trust_disabled",
          `"${p.name}" is disabled; enable allowTrust (SPECKIT_REST_ALLOW_TRUST=1) to allow it`,
        );
      }
      optionArgs.push(p.flag!);
      continue;
    }

    const effective: ParamSpec =
      !p.flag && devMode && (p.type === "id" || p.type === "source") ? { ...p, type: "path" } : p;
    const values = p.multiple ? asList(raw) : [raw];
    for (const item of values) {
      for (const out of await convert(effective, item, ctx)) {
        if (p.flag) optionArgs.push(`${p.flag}=${out}`);
        else positionals.push(out);
      }
    }
  }

  const args = [...optionArgs, ...(spec.fixedArgs ?? [])];
  if (spec.json) args.push("--json");
  if (positionals.length > 0) args.push("--", ...positionals);
  return args;
}

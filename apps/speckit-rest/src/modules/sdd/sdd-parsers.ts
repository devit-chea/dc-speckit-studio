import fs from "node:fs/promises";
import path from "node:path";
import { FEATURE_RE, SIMPLE_ID_RE } from "@speckit-studio/specify-cli";
import { ApiError, badRequest, forbidden, notFound } from "../../common/errors.js";

export const MAX_ARGS = 32_768;
export const MAX_FILE_BYTES = 1024 * 1024;

export type JsonObj = Record<string, unknown>;

export function requireBodyObj(body: unknown): JsonObj {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object");
  }
  return body as JsonObj;
}

export function rejectUnknownKeys(obj: JsonObj, allowed: ReadonlySet<string>): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw badRequest(`Unknown parameter "${key}"`, { allowed: [...allowed] });
    }
  }
}

export function requireString(obj: JsonObj, key: string, max = MAX_ARGS): string {
  const v = obj[key];
  if (typeof v !== "string") throw badRequest(`"${key}" must be a string`);
  if (v.includes("\0")) throw badRequest(`"${key}" contains a NUL byte`);
  if (v.length > max) throw badRequest(`"${key}" is too long (max ${max})`);
  return v;
}

export function optionalString(obj: JsonObj, key: string, max = MAX_ARGS): string | undefined {
  const v = obj[key];
  if (v === undefined || v === null) return undefined;
  return requireString(obj, key, max);
}

export function optionalId(obj: JsonObj, key: string): string | undefined {
  const s = optionalString(obj, key, 128);
  if (s === undefined) return undefined;
  if (!SIMPLE_ID_RE.test(s) || s.includes("..")) {
    throw badRequest(`"${key}" is not a valid identifier`);
  }
  return s;
}

export function optionalInt(obj: JsonObj, key: string, min: number, max: number): number | undefined {
  const v = obj[key];
  if (v === undefined || v === null) return undefined;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw badRequest(`"${key}" must be an integer between ${min} and ${max}`);
  }
  return n;
}

export function validateFeatureName(name: string): string {
  if (!FEATURE_RE.test(name) || name === "." || name === "..") {
    throw badRequest(`Invalid feature name "${name}"`);
  }
  return name;
}

export function within(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export async function realpathLoose(p: string): Promise<string> {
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

export async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function requireInitialized(projectDir: string): Promise<void> {
  if (!(await pathExists(path.join(projectDir, ".specify")))) {
    throw new ApiError(409, "not_a_project", "Not a Spec Kit project (no .specify/ directory)");
  }
}

export async function resolveFeatureDir(projectDir: string, feature: string): Promise<string> {
  validateFeatureName(feature);
  const specsRoot = await realpathLoose(path.join(projectDir, "specs"));
  const candidate = path.join(projectDir, "specs", feature);
  const resolved = await realpathLoose(candidate);
  if (!within(specsRoot, resolved) || !(await pathExists(resolved))) {
    throw notFound(`Feature "${feature}" not found in specs/`);
  }
  return resolved;
}

export async function resolveFeatureFile(featureDir: string, relPath: string): Promise<string> {
  const cleaned = relPath.replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("\0")) throw badRequest("Invalid file path");
  const segments = cleaned.split(/[/\\]/);
  if (segments.some((s) => s === "" || s === "." || s === ".." || s.startsWith("."))) {
    throw badRequest("File path must be a clean relative path without hidden or parent segments");
  }
  const baseReal = await realpathLoose(featureDir);
  const target = path.resolve(featureDir, cleaned);
  const targetReal = await realpathLoose(target);
  if (!within(baseReal, targetReal) || targetReal === baseReal) {
    throw forbidden("path_not_allowed", "File path escapes the feature directory");
  }
  return targetReal;
}

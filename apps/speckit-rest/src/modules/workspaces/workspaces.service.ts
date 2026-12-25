import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { ApiError, badRequest, forbidden, notFound } from "../../common/errors.js";
import { KeyedMutex } from "../../common/mutex.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;
const EXT_ID_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;
const MAX_FILE_BYTES = 1024 * 1024;

export const BUG_STAGES = ["assess", "fix", "test"] as const;
export const ASSESS_STAGES = ["intake", "research", "define", "shape", "decide"] as const;

type JsonObj = Record<string, unknown>;

function requireBodyObj(body: unknown): JsonObj {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object");
  }
  return body as JsonObj;
}

function requireContent(body: unknown): string {
  const obj = requireBodyObj(body);
  for (const k of Object.keys(obj)) {
    if (k !== "content") throw badRequest(`Unknown parameter "${k}"`, { allowed: ["content"] });
  }
  const c = obj["content"];
  if (typeof c !== "string") throw badRequest(`"content" must be a string`);
  if (c.includes("\0")) throw badRequest(`"content" contains a NUL byte`);
  if (Buffer.byteLength(c, "utf8") > MAX_FILE_BYTES) {
    throw new ApiError(413, "file_too_large", `"content" exceeds ${MAX_FILE_BYTES} bytes`);
  }
  return c;
}

export function validateSlug(slug: string): string {
  if (!SLUG_RE.test(slug)) {
    throw badRequest(`Invalid slug "${slug}" (expected lowercase letters, digits, and hyphens)`);
  }
  return slug;
}

function within(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function assertNoSymlinkPath(projectDir: string, segments: string[]): Promise<string> {
  const rootReal = await fs.realpath(projectDir);
  let cur = rootReal;
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("/") || seg.includes("\\") || seg.includes("\0")) {
      throw badRequest(`Invalid path segment "${seg}"`);
    }
    cur = path.join(cur, seg);
    try {
      const lst = await fs.lstat(cur);
      if (lst.isSymbolicLink()) {
        throw forbidden("path_not_allowed", `Refusing to follow symlink at "${seg}"`);
      }
      const real = await fs.realpath(cur);
      if (!within(rootReal, real)) {
        throw forbidden("path_not_allowed", "Path escapes the project directory");
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      break;
    }
  }
  const target = path.join(rootReal, ...segments);
  if (!within(rootReal, target)) {
    throw forbidden("path_not_allowed", "Path escapes the project directory");
  }
  return target;
}

async function requireInitialized(projectDir: string): Promise<void> {
  const sp = await assertNoSymlinkPath(projectDir, [".specify"]);
  try {
    const st = await fs.stat(sp);
    if (!st.isDirectory()) throw new Error("not dir");
  } catch {
    throw new ApiError(409, "not_a_project", "Not a Spec Kit project (no .specify/ directory)");
  }
}

async function listCleanFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(cur: string, prefix: string): Promise<void> {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
      const full = path.join(cur, e.name);
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(full, rel);
      else if (e.isFile()) out.push(rel);
    }
  }
  await walk(dir, "");
  return out.sort();
}

async function listSlugs(projectDir: string, subdir: "bugs" | "assessments"): Promise<string[]> {
  const base = await assertNoSymlinkPath(projectDir, [".specify", subdir]);
  try {
    const entries = await fs.readdir(base, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && !e.isSymbolicLink() && SLUG_RE.test(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

function splitCleanRelPath(rel: string): string[] {
  const cleaned = rel.replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("\0")) throw badRequest("Invalid file path");
  const segs = cleaned.split(/[/\\]/);
  if (segs.some((s) => !s || s === "." || s === ".." || s.startsWith("."))) {
    throw badRequest("File path must be a clean relative path without hidden or parent segments");
  }
  return segs;
}

async function readTextOptional(file: string): Promise<string | null> {
  try {
    const st = await fs.lstat(file);
    if (st.isSymbolicLink() || !st.isFile()) return null;
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

@Injectable()
export class WorkspacesService {
  constructor(
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
  ) {}

  async listBugs(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slugs = await listSlugs(projectDir, "bugs");
    const bugs = await Promise.all(
      slugs.map(async (slug) => {
        const dir = await assertNoSymlinkPath(projectDir, [".specify", "bugs", slug]);
        const files = await listCleanFiles(dir);
        return {
          slug,
          directory: `.specify/bugs/${slug}`,
          files,
          stages: {
            assessed: files.includes("assessment.md"),
            fixed: files.includes("fix.md"),
            tested: files.includes("test.md"),
          },
        };
      }),
    );
    return { ok: true, bugs };
  }

  async getBug(projectId: string, rawSlug: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slug = validateSlug(rawSlug);
    const dir = await assertNoSymlinkPath(projectDir, [".specify", "bugs", slug]);
    try {
      if (!(await fs.stat(dir)).isDirectory()) throw notFound(`Bug "${slug}" not found`);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw notFound(`Bug "${slug}" not found`);
    }
    const files = await listCleanFiles(dir);
    return {
      ok: true,
      bug: {
        slug,
        directory: `.specify/bugs/${slug}`,
        files,
        stages: {
          assessed: files.includes("assessment.md"),
          fixed: files.includes("fix.md"),
          tested: files.includes("test.md"),
        },
      },
    };
  }

  async readWorkspaceFile(projectId: string, kind: "bugs" | "assessments", rawSlug: string, rel: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slug = validateSlug(rawSlug);
    const file = await assertNoSymlinkPath(projectDir, [".specify", kind, slug, ...splitCleanRelPath(rel)]);
    try {
      const st = await fs.stat(file);
      if (!st.isFile()) throw notFound(`"${rel}" is not a file`);
      if (st.size > MAX_FILE_BYTES) throw new ApiError(413, "file_too_large", "File too large");
      return { ok: true, slug, path: rel, content: await fs.readFile(file, "utf8") };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      const label = kind === "bugs" ? "bug" : "assessment";
      throw notFound(`File "${rel}" not found in ${label} "${slug}"`);
    }
  }

  async writeWorkspaceFile(
    projectId: string,
    kind: "bugs" | "assessments",
    rawSlug: string,
    rel: string,
    body: unknown,
  ) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slug = validateSlug(rawSlug);
    const file = await assertNoSymlinkPath(projectDir, [".specify", kind, slug, ...splitCleanRelPath(rel)]);
    const content = requireContent(body);
    await this.mutex.run(projectDir, async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, "utf8");
    });
    return { ok: true, slug, path: rel, bytes: Buffer.byteLength(content, "utf8") };
  }

  async listAssessments(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slugs = await listSlugs(projectDir, "assessments");
    const assessments = await Promise.all(
      slugs.map(async (slug) => {
        const dir = await assertNoSymlinkPath(projectDir, [".specify", "assessments", slug]);
        const files = await listCleanFiles(dir);
        return {
          slug,
          directory: `.specify/assessments/${slug}`,
          files,
          stages: {
            intake: files.includes("intake.md"),
            research: files.includes("research.md"),
            defined: files.includes("problem.md"),
            shaped: files.includes("concept.md"),
            decided: files.includes("decision.md"),
          },
        };
      }),
    );
    return { ok: true, assessments };
  }

  async getAssessment(projectId: string, rawSlug: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const slug = validateSlug(rawSlug);
    const dir = await assertNoSymlinkPath(projectDir, [".specify", "assessments", slug]);
    try {
      if (!(await fs.stat(dir)).isDirectory()) throw notFound(`Assessment "${slug}" not found`);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw notFound(`Assessment "${slug}" not found`);
    }
    const files = await listCleanFiles(dir);
    return {
      ok: true,
      assessment: {
        slug,
        directory: `.specify/assessments/${slug}`,
        files,
        stages: {
          intake: files.includes("intake.md"),
          research: files.includes("research.md"),
          defined: files.includes("problem.md"),
          shaped: files.includes("concept.md"),
          decided: files.includes("decision.md"),
        },
      },
    };
  }

  async getProjectConfig(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const parseJson = (s: string | null) => {
      if (!s) return null;
      try {
        return JSON.parse(s) as unknown;
      } catch {
        return s;
      }
    };
    const [initOpts, integration, feature, hooksYaml, catalogsYaml] = await Promise.all([
      readTextOptional(await assertNoSymlinkPath(projectDir, [".specify", "init-options.json"])),
      readTextOptional(await assertNoSymlinkPath(projectDir, [".specify", "integration.json"])),
      readTextOptional(await assertNoSymlinkPath(projectDir, [".specify", "feature.json"])),
      readTextOptional(await assertNoSymlinkPath(projectDir, [".specify", "extensions.yml"])),
      readTextOptional(await assertNoSymlinkPath(projectDir, [".specify", "extension-catalogs.yml"])),
    ]);
    return {
      ok: true,
      initOptions: parseJson(initOpts),
      integration: parseJson(integration),
      feature: parseJson(feature),
      hooksYaml,
      catalogsYaml,
    };
  }

  async readHooks(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const file = await assertNoSymlinkPath(projectDir, [".specify", "extensions.yml"]);
    const content = await readTextOptional(file);
    return { ok: true, path: ".specify/extensions.yml", exists: content !== null, content: content ?? "" };
  }

  async writeHooks(projectId: string, body: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const file = await assertNoSymlinkPath(projectDir, [".specify", "extensions.yml"]);
    const content = requireContent(body);
    await this.mutex.run(projectDir, async () => {
      await fs.writeFile(file, content, "utf8");
    });
    return { ok: true, path: ".specify/extensions.yml", bytes: Buffer.byteLength(content, "utf8") };
  }

  async readExtensionConfig(projectId: string, id: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    if (!EXT_ID_RE.test(id)) throw badRequest(`Invalid extension id "${id}"`);
    const extDir = await assertNoSymlinkPath(projectDir, [".specify", "extensions", id]);
    try {
      if (!(await fs.stat(extDir)).isDirectory()) throw notFound(`Extension "${id}" is not installed`);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw notFound(`Extension "${id}" is not installed`);
    }
    const cfgFile = await assertNoSymlinkPath(projectDir, [".specify", "extensions", id, `${id}-config.yml`]);
    const tplFile = await assertNoSymlinkPath(projectDir, [".specify", "extensions", id, `${id}-config.template.yml`]);
    const [content, template] = await Promise.all([readTextOptional(cfgFile), readTextOptional(tplFile)]);
    return {
      ok: true,
      extension: id,
      path: `.specify/extensions/${id}/${id}-config.yml`,
      exists: content !== null,
      content: content ?? "",
      ...(template !== null ? { template } : {}),
    };
  }

  async writeExtensionConfig(projectId: string, id: string, body: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    if (!EXT_ID_RE.test(id)) throw badRequest(`Invalid extension id "${id}"`);
    const extDir = await assertNoSymlinkPath(projectDir, [".specify", "extensions", id]);
    try {
      if (!(await fs.stat(extDir)).isDirectory()) throw notFound(`Extension "${id}" is not installed`);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw notFound(`Extension "${id}" is not installed`);
    }
    const cfgFile = await assertNoSymlinkPath(projectDir, [".specify", "extensions", id, `${id}-config.yml`]);
    const content = requireContent(body);
    await this.mutex.run(projectDir, async () => {
      await fs.writeFile(cfgFile, content, "utf8");
    });
    return {
      ok: true,
      extension: id,
      path: `.specify/extensions/${id}/${id}-config.yml`,
      bytes: Buffer.byteLength(content, "utf8"),
    };
  }
}

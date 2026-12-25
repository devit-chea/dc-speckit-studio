import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import {
  FEATURE_RE,
  childEnv,
  parseTasksMarkdown,
  runProcess,
  toBool,
  toEnvelope,
  type Envelope,
  type TasksSummary,
} from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest, notFound } from "../../common/errors.js";
import { KeyedMutex } from "../../common/mutex.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import {
  MAX_FILE_BYTES,
  optionalId,
  optionalInt,
  optionalString,
  pathExists,
  realpathLoose,
  rejectUnknownKeys,
  requireBodyObj,
  requireInitialized,
  requireString,
  resolveFeatureDir,
  resolveFeatureFile,
  validateFeatureName,
  within,
} from "./sdd-parsers.js";

const CREATE_FEATURE_KEYS = new Set([
  "description",
  "short_name",
  "number",
  "timestamp",
  "allow_existing_branch",
  "dry_run",
]);
const PREREQ_KEYS = new Set(["require_spec", "require_tasks", "include_tasks", "paths_only", "template"]);

async function readActiveFeature(projectDir: string): Promise<string | null> {
  const fj = path.join(projectDir, ".specify", "feature.json");
  try {
    const parsed = JSON.parse(await fs.readFile(fj, "utf8")) as { feature_directory?: unknown };
    if (typeof parsed.feature_directory !== "string" || !parsed.feature_directory.trim()) return null;
    return path.basename(parsed.feature_directory.replace(/[/\\]+$/, ""));
  } catch {
    return null;
  }
}

async function listRelativeFiles(baseDir: string): Promise<string[]> {
  const baseReal = await realpathLoose(baseDir);
  const out: string[] = [];
  async function walk(dir: string, prefix: string): Promise<void> {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      const real = await realpathLoose(full);
      if (!within(baseReal, real)) continue;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(full, rel);
      else if (e.isFile()) out.push(rel);
    }
  }
  await walk(baseDir, "");
  return out.sort();
}

async function summarizeFeature(projectDir: string, feature: string, active: string | null, includeTaskItems: boolean) {
  const dir = path.join(projectDir, "specs", feature);
  const files = await listRelativeFiles(dir);
  let tasks: TasksSummary | null = null;
  if (files.includes("tasks.md")) {
    try {
      const content = await fs.readFile(path.join(dir, "tasks.md"), "utf8");
      const parsed = parseTasksMarkdown(content);
      tasks = includeTaskItems
        ? parsed
        : { total: parsed.total, completed: parsed.completed, remaining: parsed.remaining, items: [] };
    } catch {
      tasks = null;
    }
  }
  return {
    id: feature,
    directory: `specs/${feature}`,
    active: active === feature,
    files,
    ...(tasks
      ? {
          tasks: includeTaskItems
            ? tasks
            : { total: tasks.total, completed: tasks.completed, remaining: tasks.remaining },
        }
      : { tasks: null }),
  };
}

async function resolveHelperInvocation(
  projectDir: string,
  baseName: string,
  args: string[],
): Promise<{ bin: string; argv: string[]; displayName: string }> {
  const shPath = path.join(projectDir, ".specify", "scripts", "bash", `${baseName}.sh`);
  const psPath = path.join(projectDir, ".specify", "scripts", "powershell", `${baseName}.ps1`);
  const preferPs = process.platform === "win32";

  if (preferPs && (await pathExists(psPath))) {
    return {
      bin: process.env.SPECKIT_POWERSHELL_BIN || "pwsh",
      argv: ["-NoProfile", "-NonInteractive", "-File", psPath, ...args],
      displayName: `${baseName}.ps1`,
    };
  }
  if (await pathExists(shPath)) {
    return { bin: "bash", argv: [shPath, ...args], displayName: `${baseName}.sh` };
  }
  if (await pathExists(psPath)) {
    return {
      bin: process.env.SPECKIT_POWERSHELL_BIN || "pwsh",
      argv: ["-NoProfile", "-NonInteractive", "-File", psPath, ...args],
      displayName: `${baseName}.ps1`,
    };
  }
  throw new ApiError(409, "script_missing", `Helper script ${baseName}.sh / ${baseName}.ps1 not found under .specify/scripts/`);
}

@Injectable()
export class SddFilesService {
  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(KeyedMutex) private readonly mutex: KeyedMutex,
  ) {}

  async getStatus(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    const initialized = await pathExists(path.join(projectDir, ".specify"));
    const constitutionPath = path.join(projectDir, ".specify", "memory", "constitution.md");
    const hasConstitution = await pathExists(constitutionPath);
    const activeFeature = initialized ? await readActiveFeature(projectDir) : null;

    let featureNames: string[] = [];
    try {
      const entries = await fs.readdir(path.join(projectDir, "specs"), { withFileTypes: true });
      featureNames = entries
        .filter((e) => e.isDirectory() && FEATURE_RE.test(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      featureNames = [];
    }
    const features = await Promise.all(featureNames.map((f) => summarizeFeature(projectDir, f, activeFeature, false)));
    return { ok: true, project: projectId, initialized, hasConstitution, activeFeature, features };
  }

  async readConstitution(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const file = path.join(projectDir, ".specify", "memory", "constitution.md");
    try {
      const content = await fs.readFile(file, "utf8");
      return { ok: true, path: ".specify/memory/constitution.md", content };
    } catch {
      throw notFound("constitution.md does not exist yet");
    }
  }

  async writeConstitution(projectId: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, new Set(["content"]));
    const content = requireString(body, "content", MAX_FILE_BYTES);
    const file = path.join(projectDir, ".specify", "memory", "constitution.md");
    await this.mutex.run(projectDir, async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, "utf8");
    });
    return { ok: true, path: ".specify/memory/constitution.md", bytes: Buffer.byteLength(content, "utf8") };
  }

  async listFeatures(projectId: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const active = await readActiveFeature(projectDir);
    let names: string[] = [];
    try {
      names = (await fs.readdir(path.join(projectDir, "specs"), { withFileTypes: true }))
        .filter((e) => e.isDirectory() && FEATURE_RE.test(e.name))
        .map((e) => e.name)
        .sort();
    } catch {
      names = [];
    }
    const features = await Promise.all(names.map((f) => summarizeFeature(projectDir, f, active, false)));
    return { ok: true, activeFeature: active, features };
  }

  async getFeature(projectId: string, feature: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);
    const active = await readActiveFeature(projectDir);
    return { ok: true, feature: await summarizeFeature(projectDir, feature, active, true) };
  }

  async setActiveFeature(projectId: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, new Set(["feature"]));
    const feature = validateFeatureName(requireString(body, "feature", 128));
    await resolveFeatureDir(projectDir, feature);
    const fj = path.join(projectDir, ".specify", "feature.json");
    await this.mutex.run(projectDir, async () => {
      await fs.writeFile(fj, JSON.stringify({ feature_directory: `specs/${feature}` }, null, 2) + "\n", "utf8");
    });
    return { ok: true, activeFeature: feature, feature_directory: `specs/${feature}` };
  }

  async readFeatureFile(projectId: string, feature: string, rel: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const featureDir = await resolveFeatureDir(projectDir, feature);
    const file = await resolveFeatureFile(featureDir, rel);
    try {
      const st = await fs.stat(file);
      if (!st.isFile()) throw notFound(`"${rel}" is not a file`);
      if (st.size > MAX_FILE_BYTES) {
        throw new ApiError(413, "file_too_large", `File exceeds ${MAX_FILE_BYTES} bytes`);
      }
      const content = await fs.readFile(file, "utf8");
      return { ok: true, feature, path: rel, content };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw notFound(`File "${rel}" not found in feature "${feature}"`);
    }
  }

  async writeFeatureFile(projectId: string, feature: string, rel: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const featureDir = await resolveFeatureDir(projectDir, feature);
    const file = await resolveFeatureFile(featureDir, rel);
    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, new Set(["content"]));
    const content = requireString(body, "content", MAX_FILE_BYTES);
    await this.mutex.run(projectDir, async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content, "utf8");
    });
    return { ok: true, feature, path: rel, bytes: Buffer.byteLength(content, "utf8") };
  }

  private async runHelperScript(
    projectDir: string,
    baseName: string,
    args: string[],
    opts: { label: string; feature?: string; noPersist?: boolean; writeLock: boolean },
  ): Promise<Envelope> {
    const resolved = await resolveHelperInvocation(projectDir, baseName, args);
    const exec = async () => {
      const env = childEnv();
      if (opts.feature) {
        env.SPECIFY_FEATURE = opts.feature;
        env.SPECIFY_FEATURE_DIRECTORY = `specs/${opts.feature}`;
      }
      if (opts.noPersist) env.SPECIFY_FEATURE_NO_PERSIST = "1";
      const r = await runProcess({
        bin: resolved.bin,
        args: resolved.argv,
        cwd: projectDir,
        timeoutMs: this.config.timeoutMs,
        maxOutputBytes: this.config.maxOutputBytes,
        env,
      });
      return toEnvelope(opts.label, [resolved.displayName, ...args], true, r);
    };
    return opts.writeLock ? this.mutex.run(projectDir, exec) : exec();
  }

  async resolveTemplate(projectId: string, name: string): Promise<Envelope> {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    if (!FEATURE_RE.test(name)) throw badRequest(`Invalid template name "${name}"`);
    return this.runHelperScript(projectDir, "resolve-template", [name, "--json"], {
      label: "sdd resolve-template",
      noPersist: true,
      writeLock: false,
    });
  }

  async createFeature(
    projectId: string,
    rawBody: unknown,
    assertWritable: () => void | Promise<void>,
  ): Promise<{ env: Envelope; dryRun: boolean }> {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, CREATE_FEATURE_KEYS);

    const dryRun = body["dry_run"] !== undefined && toBool("dry_run", body["dry_run"]);
    if (!dryRun) await assertWritable();

    const description = requireString(body, "description", 4096).trim();
    if (!description) throw badRequest(`"description" must not be empty`);

    const args = ["--json"];
    if (dryRun) args.push("--dry-run");
    if (body["allow_existing_branch"] !== undefined && toBool("allow_existing_branch", body["allow_existing_branch"])) {
      args.push("--allow-existing-branch");
    }
    if (body["timestamp"] !== undefined && toBool("timestamp", body["timestamp"])) {
      args.push("--timestamp");
    }
    const shortName = optionalString(body, "short_name", 64);
    if (shortName !== undefined) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9 -]{0,63}$/.test(shortName)) {
        throw badRequest(`"short_name" may only contain letters, digits, spaces, and hyphens`);
      }
      args.push("--short-name", shortName);
    }
    const num = optionalInt(body, "number", 0, 99999);
    if (num !== undefined) args.push("--number", String(num));
    args.push(description);

    const env = await this.runHelperScript(projectDir, "create-new-feature", args, {
      label: "sdd create-feature",
      writeLock: !dryRun,
    });
    return { env, dryRun };
  }

  async setupPlanOrTasks(projectId: string, feature: string, kind: "setup-plan" | "setup-tasks", rawBody: unknown): Promise<Envelope> {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);
    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, new Set(["persist"]));
    const persist = body["persist"] !== undefined && toBool("persist", body["persist"]);
    return this.runHelperScript(projectDir, kind, ["--json"], {
      label: `sdd ${kind}`,
      feature,
      noPersist: !persist,
      writeLock: true,
    });
  }

  async checkPrerequisites(projectId: string, feature: string, rawQuery: unknown): Promise<Envelope> {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);
    const q = requireBodyObj(rawQuery);
    rejectUnknownKeys(q, PREREQ_KEYS);
    const args = ["--json"];
    if (q["require_spec"] !== undefined && toBool("require_spec", q["require_spec"])) args.push("--require-spec");
    if (q["require_tasks"] !== undefined && toBool("require_tasks", q["require_tasks"])) args.push("--require-tasks");
    if (q["include_tasks"] !== undefined && toBool("include_tasks", q["include_tasks"])) args.push("--include-tasks");
    if (q["paths_only"] !== undefined && toBool("paths_only", q["paths_only"])) args.push("--paths-only");
    const tpl = optionalId(q, "template");
    if (tpl) args.push("--template", tpl);

    return this.runHelperScript(projectDir, "check-prerequisites", args, {
      label: "sdd prerequisites",
      feature,
      noPersist: true,
      writeLock: false,
    });
  }
}

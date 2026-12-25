import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { ApiError, badRequest, forbidden, notFound } from "../../common/errors.js";
import { FOLDER_PICKER } from "../../common/tokens.js";
import { expandHome } from "../projects/project-registry.service.js";

const MAX_ENTRIES = 500;
const PICKER_TIMEOUT_MS = 5 * 60 * 1000;
const PICKER_PROMPT = "Choose a Spec Kit project folder";

export interface FolderEntry {
  name: string;
  path: string;
  hasSpecify: boolean;
}

export interface FolderListing {
  path: string;
  parent: string | null;
  home: string;
  entries: FolderEntry[];
  isTruncated: boolean;
}

export type RunFile = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ code: number; stdout: string; stderr: string }>;

/** Opens the host's own folder dialog. `pick` resolves to the chosen folder, or null on cancel. */
export interface FolderPicker {
  label: string;
  pick(startPath: string): Promise<string | null>;
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function resolveFolder(rawPath: string): Promise<string> {
  const expanded = expandHome(rawPath.trim());
  if (!expanded || expanded.includes("\0") || !path.isAbsolute(expanded)) {
    throw badRequest(`"path" must be an absolute folder path`);
  }
  let real: string;
  try {
    real = await fs.realpath(expanded);
  } catch {
    throw notFound(`Folder "${expanded}" does not exist`);
  }
  if (!(await isDirectory(real))) throw badRequest(`"${expanded}" is not a folder`);
  return real;
}

/** Lists the visible subfolders of a folder (the home folder by default). */
export async function listFolders(rawPath: string | undefined): Promise<FolderListing> {
  const home = await fs.realpath(os.homedir());
  const folder = rawPath === undefined || rawPath === "" ? home : await resolveFolder(rawPath);
  let dirents: fsSync.Dirent[];
  try {
    dirents = await fs.readdir(folder, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") throw forbidden("folder_unreadable", `Cannot read folder "${folder}"`);
    throw err;
  }

  const candidates = dirents.filter((d) => !d.name.startsWith(".") && (d.isDirectory() || d.isSymbolicLink()));
  const checked = await Promise.all(
    candidates.map(async (d): Promise<FolderEntry | null> => {
      const entryPath = path.join(folder, d.name);
      if (d.isSymbolicLink() && !(await isDirectory(entryPath))) return null;
      return { name: d.name, path: entryPath, hasSpecify: await isDirectory(path.join(entryPath, ".specify")) };
    }),
  );
  const entries = checked
    .filter((e): e is FolderEntry => e !== null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const parent = path.dirname(folder);
  return {
    path: folder,
    parent: parent === folder ? null : parent,
    home,
    entries: entries.slice(0, MAX_ENTRIES),
    isTruncated: entries.length > MAX_ENTRIES,
  };
}

const runFile: RunFile = (file, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err && (err as { killed?: boolean }).killed) {
        reject(new ApiError(504, "picker_timeout", "The folder dialog was open too long and was closed"));
        return;
      }
      if (err && typeof err.code !== "number") {
        reject(err);
        return;
      }
      resolve({ code: err ? (err.code as number) : 0, stdout, stderr });
    });
  });

function hasCommandOnPath(command: string, env: NodeJS.ProcessEnv): boolean {
  return (env.PATH ?? "").split(path.delimiter).some((dir) => dir && fsSync.existsSync(path.join(dir, command)));
}

function trimPickedPath(stdout: string): string | null {
  const picked = stdout.replace(/\r?\n$/, "");
  if (!picked) return null;
  return picked.length > 1 ? picked.replace(/\/+$/, "") : picked;
}

const OSASCRIPT_LINES = [
  "on run argv",
  "activate",
  "set chosen to choose folder with prompt (item 1 of argv) default location (POSIX file (item 2 of argv))",
  "return POSIX path of chosen",
  "end run",
];
const OSASCRIPT_CANCELLED = "(-128)";

interface PickerHost {
  platform: NodeJS.Platform;
  run?: RunFile;
  env?: NodeJS.ProcessEnv;
  hasCommand?: (command: string) => boolean;
}

/** The host's native folder picker, or null when it has none. */
export function createNativeFolderPicker(host: PickerHost): FolderPicker | null {
  const run = host.run ?? runFile;
  const env = host.env ?? process.env;
  const hasCommand = host.hasCommand ?? ((command: string) => hasCommandOnPath(command, env));

  if (host.platform === "darwin") {
    return {
      label: "Finder",
      async pick(startPath) {
        const args = OSASCRIPT_LINES.flatMap((line) => ["-e", line]);
        const result = await run("osascript", [...args, PICKER_PROMPT, startPath], PICKER_TIMEOUT_MS);
        if (result.code === 0) return trimPickedPath(result.stdout);
        if (result.stderr.includes(OSASCRIPT_CANCELLED)) return null;
        throw new ApiError(500, "picker_failed", `Folder dialog failed: ${result.stderr.trim() || `exit ${result.code}`}`);
      },
    };
  }

  const hasDisplay = Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
  if (host.platform === "linux" && hasDisplay && hasCommand("zenity")) {
    return {
      label: "system dialog",
      async pick(startPath) {
        const args = ["--file-selection", "--directory", `--title=${PICKER_PROMPT}`, `--filename=${startPath}/`];
        const result = await run("zenity", args, PICKER_TIMEOUT_MS);
        if (result.code === 0) return trimPickedPath(result.stdout);
        if (result.code === 1) return null;
        throw new ApiError(500, "picker_failed", `Folder dialog failed: ${result.stderr.trim() || `exit ${result.code}`}`);
      },
    };
  }

  return null;
}

@Injectable()
export class FoldersService {
  private readonly picker: FolderPicker | null;
  private isPickerOpen = false;

  constructor(@Optional() @Inject(FOLDER_PICKER) pickerOverride?: FolderPicker | null) {
    this.picker =
      pickerOverride === undefined ? createNativeFolderPicker({ platform: process.platform }) : pickerOverride;
  }

  async list(rawPath: string | undefined) {
    const listing = await listFolders(rawPath);
    return { ...listing, nativePicker: this.picker ? { label: this.picker.label } : null };
  }

  async pick(startPathRequested: string | undefined): Promise<string | null> {
    if (!this.picker) throw new ApiError(501, "picker_unavailable", "This server has no native folder dialog");
    if (this.isPickerOpen) throw new ApiError(409, "picker_busy", "A folder dialog is already open on the server");
    const startPath = startPathRequested
      ? await resolveFolder(startPathRequested).catch(() => os.homedir())
      : os.homedir();
    this.isPickerOpen = true;
    try {
      return await this.picker.pick(startPath);
    } finally {
      this.isPickerOpen = false;
    }
  }
}

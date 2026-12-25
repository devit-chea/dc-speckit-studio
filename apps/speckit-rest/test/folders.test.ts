import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { createNativeFolderPicker, type FolderPicker, type RunFile } from "../src/modules/folders/folders.service.js";
import { buildApp, type App, type AppDeps } from "../src/bootstrap.js";

const ADMIN = "a".repeat(48);
const READER = "r".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const auth = (t = ADMIN) => ({ authorization: `Bearer ${t}`, host: "localhost" });

let tmp: string;
let browseRoot: string;
const apps: App[] = [];

async function makeApp(overrides: Partial<Config> = {}, extra: Partial<AppDeps> = {}): Promise<App> {
  const config = loadConfig({}, { roots: [], specifyBin: FAKE, port: 0, stateDir: path.join(tmp, "state"), ...overrides });
  const app = await buildApp({
    config,
    apiKeys: [
      { name: "default", key: ADMIN },
      { name: "reader", key: READER },
    ],
    specifyVersion: "1.4.6",
    folderPicker: null,
    ...extra,
  });
  apps.push(app);
  return app;
}

const call = (app: App, method: string, url: string, payload?: unknown, token = ADMIN) =>
  app.inject({ method: method as "GET", url, headers: auth(token), ...(payload !== undefined ? { payload: payload as object } : {}) });

const folderUrl = (p: string) => `/v1/folders?path=${encodeURIComponent(p)}`;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-folders-")));
  browseRoot = path.join(tmp, "browse");
  fs.mkdirSync(path.join(browseRoot, "beta-app", ".specify"), { recursive: true });
  fs.mkdirSync(path.join(browseRoot, "Alpha"), { recursive: true });
  fs.mkdirSync(path.join(browseRoot, ".hidden"), { recursive: true });
  fs.writeFileSync(path.join(browseRoot, "notes.txt"), "not a folder");
  fs.symlinkSync(path.join(browseRoot, "beta-app"), path.join(browseRoot, "linked-app"));
});

afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("GET /v1/folders", () => {
  it("should list only visible subfolders, sorted, marking those with .specify", async () => {
    const res = await call(await makeApp(), "GET", folderUrl(browseRoot));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.path).toBe(browseRoot);
    expect(body.parent).toBe(tmp);
    expect(body.entries).toEqual([
      { name: "Alpha", path: path.join(browseRoot, "Alpha"), hasSpecify: false },
      { name: "beta-app", path: path.join(browseRoot, "beta-app"), hasSpecify: true },
      { name: "linked-app", path: path.join(browseRoot, "linked-app"), hasSpecify: true },
    ]);
    expect(body.isTruncated).toBe(false);
  });

  it("should start at the home folder when no path is given", async () => {
    const body = (await call(await makeApp(), "GET", "/v1/folders")).json();
    expect(body.path).toBe(fs.realpathSync(os.homedir()));
    expect(body.home).toBe(fs.realpathSync(os.homedir()));
  });

  it("should report whether a native picker is available", async () => {
    const picker: FolderPicker = { label: "Finder", pick: async () => null };
    expect((await call(await makeApp(), "GET", folderUrl(browseRoot))).json().nativePicker).toBeNull();
    expect((await call(await makeApp({}, { folderPicker: picker }), "GET", folderUrl(browseRoot))).json().nativePicker).toEqual({
      label: "Finder",
    });
  });

  it("should reject relative, missing, and non-folder paths", async () => {
    const app = await makeApp();
    expect((await call(app, "GET", folderUrl("relative/dir"))).statusCode).toBe(400);
    expect((await call(app, "GET", folderUrl(path.join(browseRoot, "nope")))).statusCode).toBe(404);
    expect((await call(app, "GET", folderUrl(path.join(browseRoot, "notes.txt")))).statusCode).toBe(400);
  });

  it("should allow any valid API key when not in read-only mode", async () => {
    expect((await call(await makeApp(), "GET", folderUrl(browseRoot), undefined, READER)).statusCode).toBe(200);
  });

  it("should be refused in read-only mode", async () => {
    expect((await call(await makeApp({ readonly: true }), "GET", folderUrl(browseRoot))).statusCode).toBe(403);
  });
});

describe("POST /v1/folders/pick", () => {
  it("should return the folder chosen in the native picker, starting where asked", async () => {
    const starts: string[] = [];
    const picker: FolderPicker = {
      label: "Finder",
      pick: async (start) => {
        starts.push(start);
        return path.join(browseRoot, "beta-app");
      },
    };
    const res = await call(await makeApp({}, { folderPicker: picker }), "POST", "/v1/folders/pick", { startPath: browseRoot });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, path: path.join(browseRoot, "beta-app") });
    expect(starts).toEqual([browseRoot]);
  });

  it("should return a null path when the user cancels", async () => {
    const picker: FolderPicker = { label: "Finder", pick: async () => null };
    const res = await call(await makeApp({}, { folderPicker: picker }), "POST", "/v1/folders/pick", {});
    expect(res.json()).toEqual({ ok: true, path: null });
  });

  it("should return 501 when no native picker is available", async () => {
    const res = await call(await makeApp(), "POST", "/v1/folders/pick", {});
    expect(res.statusCode).toBe(501);
    expect(res.json().error.code).toBe("picker_unavailable");
  });

  it("should return 409 while another picker is already open", async () => {
    let release: (value: string | null) => void = () => {};
    const picker: FolderPicker = { label: "Finder", pick: () => new Promise((resolve) => (release = resolve)) };
    const app = await makeApp({}, { folderPicker: picker });
    const first = call(app, "POST", "/v1/folders/pick", {});
    await new Promise((r) => setTimeout(r, 20));
    const second = await call(app, "POST", "/v1/folders/pick", {});
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("picker_busy");
    release(null);
    expect((await first).statusCode).toBe(200);
  });

  it("should reject unknown body fields", async () => {
    const picker: FolderPicker = { label: "Finder", pick: async () => null };
    const res = await call(await makeApp({}, { folderPicker: picker }), "POST", "/v1/folders/pick", { cmd: "rm" });
    expect(res.statusCode).toBe(400);
  });
});

describe("createNativeFolderPicker", () => {
  it("should run osascript on macOS with the start folder as an argument, never inside the script", async () => {
    const calls: { file: string; args: string[] }[] = [];
    const run: RunFile = async (file, args) => {
      calls.push({ file, args });
      return { code: 0, stdout: "/Users/me/My \"Repo\"/\n", stderr: "" };
    };
    const picker = createNativeFolderPicker({ platform: "darwin", run })!;
    expect(picker.label).toBe("Finder");
    expect(await picker.pick("/Users/me")).toBe('/Users/me/My "Repo"');
    expect(calls[0]!.file).toBe("osascript");
    expect(calls[0]!.args.at(-1)).toBe("/Users/me");
    expect(calls[0]!.args.filter((a) => a.includes("/Users/me"))).toHaveLength(1);
  });

  it("should treat osascript's user-cancelled error as a cancel", async () => {
    const run: RunFile = async () => ({ code: 1, stdout: "", stderr: "execution error: User canceled. (-128)" });
    expect(await createNativeFolderPicker({ platform: "darwin", run })!.pick("/tmp")).toBeNull();
  });

  it("should use zenity on Linux only when it is installed and a display is set", async () => {
    const run: RunFile = async () => ({ code: 0, stdout: "/home/me/app\n", stderr: "" });
    const withZenity = { platform: "linux" as const, run, hasCommand: () => true };
    expect(createNativeFolderPicker({ ...withZenity, env: { DISPLAY: ":0" } })?.label).toBe("system dialog");
    expect(createNativeFolderPicker({ ...withZenity, env: {} })).toBeNull();
    expect(createNativeFolderPicker({ platform: "linux", run, hasCommand: () => false, env: { DISPLAY: ":0" } })).toBeNull();
    expect(await createNativeFolderPicker({ ...withZenity, env: { DISPLAY: ":0" } })!.pick("/home/me")).toBe("/home/me/app");
  });

  it("should not offer a picker on unsupported platforms", () => {
    expect(createNativeFolderPicker({ platform: "win32", run: async () => ({ code: 0, stdout: "", stderr: "" }) })).toBeNull();
  });
});

describe("POST /v1/projects/validate", () => {
  it("should resolve the path and suggest an id for a folder that can be added", async () => {
    const res = await call(await makeApp(), "POST", "/v1/projects/validate", { path: path.join(browseRoot, "linked-app") + "/" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      status: "ready",
      resolvedPath: path.join(browseRoot, "beta-app"),
      id: "beta-app",
    });
  });

  it("should expand ~ to the home folder", async () => {
    const body = (await call(await makeApp(), "POST", "/v1/projects/validate", { path: "~" })).json();
    expect(body.resolvedPath).toBe(fs.realpathSync(os.homedir()));
  });

  it("should explain why a folder cannot be added without failing the request", async () => {
    const body = (await call(await makeApp(), "POST", "/v1/projects/validate", { path: path.join(browseRoot, "Alpha") })).json();
    expect(body).toMatchObject({ ok: true, status: "invalid", resolvedPath: path.join(browseRoot, "Alpha") });
    expect(body.problem.code).toBe("missing_specify_dir");
  });

  it("should report a project that is already added", async () => {
    const app = await makeApp();
    expect((await call(app, "POST", "/v1/projects/register", { path: path.join(browseRoot, "beta-app") })).statusCode).toBe(201);
    const body = (await call(app, "POST", "/v1/projects/validate", { path: path.join(browseRoot, "linked-app") })).json();
    expect(body).toMatchObject({ status: "already_added", id: "beta-app", existing: { id: "beta-app" } });
    await call(app, "DELETE", "/v1/projects/beta-app/registration");
  });

  it("should report an id clash for a custom id", async () => {
    const app = await makeApp();
    await call(app, "POST", "/v1/projects/register", { path: path.join(browseRoot, "beta-app") });
    fs.mkdirSync(path.join(browseRoot, "Alpha", ".specify"));
    try {
      const body = (await call(app, "POST", "/v1/projects/validate", { path: path.join(browseRoot, "Alpha"), id: "beta-app" })).json();
      expect(body).toMatchObject({ status: "invalid", problem: { code: "id_conflict" } });
    } finally {
      fs.rmdirSync(path.join(browseRoot, "Alpha", ".specify"));
      await call(app, "DELETE", "/v1/projects/beta-app/registration");
    }
  });
});

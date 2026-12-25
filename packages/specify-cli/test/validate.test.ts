import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SpecifyCliError,
  buildArgs,
  createRootPathChecker,
  findCommand,
  type BuildContext,
} from "../src/index.js";

let tmp: string;
let ctx: BuildContext;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scli-val-")));
  fs.mkdirSync(path.join(tmp, "alpha", ".specify"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "alpha", "my-ext"), { recursive: true });
  ctx = {
    isPathAllowed: createRootPathChecker([tmp]),
    baseDir: path.join(tmp, "alpha"),
    allowTrust: false,
  };
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const spec = (id: string) => {
  const s = findCommand(id);
  if (!s) throw new Error(`no spec ${id}`);
  return s;
};

const expectCliError = async (p: Promise<unknown>, statusHint: number, code?: string) => {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(SpecifyCliError);
  expect((err as SpecifyCliError).statusHint).toBe(statusHint);
  if (code) expect((err as SpecifyCliError).code).toBe(code);
};

describe("buildArgs", () => {
  it("puts options first, then --json, then positionals after --", async () => {
    const args = await buildArgs(spec("extension.info"), { extension: "jira", versions: "true" }, ctx);
    expect(args).toEqual(["extension", "info", "--versions", "--json", "--", "jira"]);
  });

  it("uses --flag=value so values can never be parsed as options", async () => {
    const args = await buildArgs(spec("extension.search"), { tag: "--force", query: "x" }, ctx);
    expect(args).toEqual(["extension", "search", "--tag=--force", "--", "x"]);
  });

  it("rejects identifiers that start with a dash or contain traversal", async () => {
    await expectCliError(buildArgs(spec("extension.info"), { extension: "--force" }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.info"), { extension: "a/../b" }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.info"), { extension: "a b" }, ctx), 400);
  });

  it("rejects unknown and missing parameters", async () => {
    await expectCliError(buildArgs(spec("extension.info"), { extension: "x", nope: 1 }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.info"), {}, ctx), 400);
  });

  it("allows reserved route-layer keys without forwarding them", async () => {
    const args = await buildArgs(spec("extension.info"), { extension: "x", confirm: true, async: true }, ctx);
    expect(args).not.toContain("--confirm");
  });

  it("validates ints and booleans", async () => {
    await expectCliError(buildArgs(spec("extension.set-priority"), { extension: "x", priority: "abc" }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.list"), { all: "maybe" }, ctx), 400);
    const ok = await buildArgs(spec("extension.set-priority"), { extension: "x", priority: "-3" }, ctx);
    expect(ok).toEqual(["extension", "set-priority", "--", "x", "-3"]);
  });

  it("confines paths to the allowed roots", async () => {
    await expectCliError(buildArgs(spec("bundle.validate"), { path: "/etc" }, ctx), 403, "path_not_allowed");
    await expectCliError(buildArgs(spec("bundle.validate"), { path: "../../.." }, ctx), 403);
    const ok = await buildArgs(spec("bundle.validate"), { path: "my-ext" }, ctx);
    expect(ok).toContain(`--path=${path.join(tmp, "alpha", "my-ext")}`);
  });

  it("blocks symlinks that escape the roots", async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "scli-out-"));
    fs.symlinkSync(outside, path.join(tmp, "alpha", "link"));
    await expectCliError(buildArgs(spec("bundle.validate"), { path: "link" }, ctx), 403);
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it("treats the positional as a local path when dev=true", async () => {
    const args = await buildArgs(spec("extension.add"), { extension: "my-ext", dev: true }, ctx);
    expect(args).toEqual(["extension", "add", "--dev", "--", path.join(tmp, "alpha", "my-ext")]);
    await expectCliError(buildArgs(spec("extension.add"), { extension: "/etc", dev: true }, ctx), 403);
  });

  it("only accepts plain http(s) URLs without credentials", async () => {
    const ok = await buildArgs(spec("extension.add"), { extension: "x", from: "https://example.com/a.zip" }, ctx);
    expect(ok).toContain("--from=https://example.com/a.zip");
    await expectCliError(buildArgs(spec("extension.add"), { from: "file:///etc/passwd" }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.add"), { from: "https://u:p@example.com/a.zip" }, ctx), 400);
  });

  it("renders workflow inputs as repeated --input=k=v and validates keys", async () => {
    const args = await buildArgs(spec("workflow.run"), { source: "wf", input: { a: 1, b: "two", c: true } }, ctx);
    expect(args).toEqual(["workflow", "run", "--input=a=1", "--input=b=two", "--input=c=true", "--json", "--", "wf"]);
    await expectCliError(buildArgs(spec("workflow.run"), { source: "wf", input: { "bad key": 1 } }, ctx), 400);
    const arr = await buildArgs(spec("workflow.run"), { source: "wf", input: ["x=1"] }, ctx);
    expect(arr).toContain("--input=x=1");
  });

  it("classifies workflow sources as url, path or id", async () => {
    const url = await buildArgs(spec("workflow.run"), { source: "https://example.com/wf.yml" }, ctx);
    expect(url.at(-1)).toBe("https://example.com/wf.yml");
    await expectCliError(buildArgs(spec("workflow.run"), { source: "/etc/wf.yml" }, ctx), 403);
    const rel = await buildArgs(spec("workflow.run"), { source: "flows/a.yml" }, ctx);
    expect(rel.at(-1)).toBe(path.join(tmp, "alpha", "flows", "a.yml"));
  });

  it("gates trust options and supports repeated options", async () => {
    await expectCliError(
      buildArgs(spec("integration.install"), { key: "claude", trust_integration: true }, ctx),
      403,
      "trust_disabled",
    );
    const ok = await buildArgs(
      spec("integration.install"),
      { key: "claude", trust_integration: true },
      { ...ctx, allowTrust: true },
    );
    expect(ok).toContain("--trust-integration");
    const multiSpec = {
      ...spec("extension.list"),
      params: [{ name: "tag", flag: "--tag", type: "id" as const, multiple: true }],
    };
    const repeated = await buildArgs(multiSpec, { tag: ["a", "b"] }, ctx);
    expect(repeated).toEqual(["extension", "list", "--tag=a", "--tag=b", "--json"]);
  });

  it("appends fixed args so the CLI never prompts", async () => {
    const args = await buildArgs(spec("extension.remove"), { extension: "x" }, ctx);
    expect(args).toEqual(["extension", "remove", "--force", "--", "x"]);
  });

  it("rejects NUL bytes and oversized strings", async () => {
    await expectCliError(buildArgs(spec("extension.search"), { query: "a\0b" }, ctx), 400);
    await expectCliError(buildArgs(spec("extension.search"), { query: "a".repeat(5000) }, ctx), 400);
  });
});

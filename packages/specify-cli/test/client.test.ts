import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SpecifyCli, SpecifyCliError, createRootPathChecker } from "../src/index.js";

const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
let tmp: string;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scli-facade-")));
  fs.mkdirSync(path.join(tmp, ".specify"), { recursive: true });
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("SpecifyCli facade", () => {
  it("runs version check, typed exec by command id, and MCP bridge end-to-end", async () => {
    const cli = new SpecifyCli({ bin: FAKE, timeoutMs: 5000 });

    await expect(cli.checkVersion("1.0.0", tmp)).resolves.toBe("1.4.6");

    const env = await cli.exec(
      "extension.info",
      { extension: "jira", versions: true },
      { isPathAllowed: createRootPathChecker([tmp]), baseDir: tmp, allowTrust: false },
    );
    expect(env.ok).toBe(true);
    expect(env.format).toBe("json");
    expect((env.data as { argv: string[] }).argv).toEqual([
      "extension",
      "info",
      "--versions",
      "--json",
      "--",
      "jira",
    ]);

    await expect(
      cli.exec("does.not.exist", {}, { isPathAllowed: () => false, baseDir: tmp, allowTrust: false }),
    ).rejects.toBeInstanceOf(SpecifyCliError);

    const bridge = cli.createMcpBridge(tmp);
    try {
      const rpc = await bridge.send({ jsonrpc: "2.0", id: 9, method: "tools/list" });
      expect(rpc).toEqual({ jsonrpc: "2.0", id: 9, result: { echoMethod: "tools/list" } });
    } finally {
      bridge.close();
    }
  });
});

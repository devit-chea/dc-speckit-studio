import path from "node:path";
import { describe, expect, it } from "vitest";
import { SpecifyCliError, checkSpecifyVersion, isVersionAtLeast, parseSemver } from "../src/index.js";

const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");

describe("version compatibility", () => {
  it("parses SemVer triples and compares minimum versions", () => {
    expect(parseSemver("1.4.6.dev0")).toEqual([1, 4, 6]);
    expect(parseSemver("nope")).toBeNull();
    expect(isVersionAtLeast("1.4.6.dev0", "1.0.0")).toBe(true);
    expect(isVersionAtLeast("0.9.9", "1.0.0")).toBe(false);
  });

  it("verifies CLI version via specify version --json and throws structured errors", async () => {
    await expect(checkSpecifyVersion(FAKE, "1.0.0", process.cwd())).resolves.toBe("1.4.6");
    await expect(checkSpecifyVersion(FAKE, "9.0.0", process.cwd())).rejects.toThrow(SpecifyCliError);
    await expect(checkSpecifyVersion(FAKE, "9.0.0", process.cwd())).rejects.toThrow(/Unsupported specify CLI version/);
    await expect(checkSpecifyVersion("/nonexistent/specify-bin", "1.0.0", process.cwd())).rejects.toMatchObject({
      code: "spawn_failed",
    });
  });
});

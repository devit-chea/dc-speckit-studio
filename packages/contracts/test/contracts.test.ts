import { describe, expect, it } from "vitest";
import {
  compareRegistryVersions,
  isRegistryVersionUpdateAvailable,
  SNAPSHOT_LIMITS,
  upgradeRegistryAgentInputSchema,
} from "../src/acp/index.js";
import { createErdProjectSchema, slugifyErdId } from "../src/erd/index.js";
import { SANDBOX_NAME_RE } from "../src/sandbox/index.js";
import { createProjectSchema, SD_ID_RE } from "../src/system-design/index.js";

describe("@speckit-studio/contracts domains", () => {
  it("validates ERD project creation and slugification", () => {
    expect(slugifyErdId("  My Schema!  ")).toBe("my-schema");
    expect(createErdProjectSchema.parse({ name: "Billing" })).toEqual({
      name: "Billing",
      description: "",
    });
  });

  it("validates System Design project creation and ID regex", () => {
    expect(SD_ID_RE.test("payments-v1")).toBe(true);
    expect(SD_ID_RE.test("Invalid ID")).toBe(false);
    expect(createProjectSchema.parse({ name: "Payments" })).toMatchObject({
      name: "Payments",
      description: "",
    });
  });

  it("exports ACP snapshot limits and sandbox validation patterns", () => {
    expect(SNAPSHOT_LIMITS.maxPools).toBeGreaterThan(0);
    expect(SANDBOX_NAME_RE.test("speckit-sbx_1")).toBe(true);
    expect(SANDBOX_NAME_RE.test("-invalid")).toBe(false);
  });

  it("compares ACP Registry versions and validates upgrade input schema", () => {
    expect(compareRegistryVersions("0.4.2", "0.5.0")).toBeLessThan(0);
    expect(compareRegistryVersions("v1.2.0", "1.2.0")).toBe(0);
    expect(compareRegistryVersions("1.0.0-beta.1", "1.0.0")).toBeLessThan(0);
    expect(compareRegistryVersions("1.0.0-rc.2", "1.0.0-rc.10")).toBeLessThan(0);
    expect(compareRegistryVersions("2026-01-01", "2026-02-01")).toBeNull();

    expect(isRegistryVersionUpdateAvailable("0.4.2", "0.5.0")).toBe(true);
    expect(isRegistryVersionUpdateAvailable("0.5.0", "0.5.0")).toBe(false);
    expect(isRegistryVersionUpdateAvailable("v0.5.0", "0.5.0")).toBe(false);
    expect(isRegistryVersionUpdateAvailable("0.6.0", "0.5.0")).toBe(false);
    expect(isRegistryVersionUpdateAvailable(null, "0.5.0")).toBe(true);
    expect(isRegistryVersionUpdateAvailable("build-1", "build-2")).toBe(true);
    expect(isRegistryVersionUpdateAvailable("build-2", "build-2")).toBe(false);

    expect(upgradeRegistryAgentInputSchema.parse({})).toEqual({});
    expect(upgradeRegistryAgentInputSchema.parse({ distribution: "npx", force: true })).toEqual({
      distribution: "npx",
      force: true,
    });
  });
});

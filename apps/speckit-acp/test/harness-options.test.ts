import { describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import {
  applyLaunchOptionsToSpec,
  getLaunchOptionsForAgent,
  InvalidLaunchOptionsError,
  validateLaunchOptions,
} from "../src/harness-options.js";

describe("harness launch options catalog, validation & CLI/ACP mapping", () => {
  const agy: AgentSpec = {
    id: "agy",
    label: "Google Antigravity",
    description: "",
    command: "agy",
    args: ["acp"],
    sandbox: { kit: "sbx/antigravity:latest", command: "agy", args: ["acp"] },
  };
  const claude: AgentSpec = {
    id: "claude",
    label: "Claude Code",
    description: "",
    command: "claude-agent-acp",
    args: [],
    sandbox: { kit: "claude", command: "claude-agent-acp", args: [] },
  };
  const opencode: AgentSpec = {
    id: "opencode",
    label: "opencode",
    description: "",
    command: "opencode",
    args: ["acp"],
    sandbox: { kit: "opencode", command: "opencode", args: ["acp"] },
  };
  const custom: AgentSpec = { id: "custom", label: "Custom", description: "", command: "custom-cli", args: [] };

  it("should expose harness-specific options for agy, claude, opencode and none for unknown harnesses", () => {
    expect(getLaunchOptionsForAgent(agy).map((o) => o.id)).toEqual([
      "dangerouslySkipPermissions",
      "sandbox",
      "disableTelemetry",
      "includeDefaultCustomizations",
    ]);
    expect(getLaunchOptionsForAgent(claude).map((o) => o.id)).toEqual([
      "dangerouslySkipPermissions",
      "allowBypassPermissions",
      "strictMcpConfig",
    ]);
    expect(getLaunchOptionsForAgent(opencode).map((o) => o.id)).toEqual(["pure", "printLogs"]);
    expect(getLaunchOptionsForAgent(custom)).toEqual([]);
  });

  it("should reject unknown keys and non-boolean values strictly", () => {
    expect(() => validateLaunchOptions(agy, { pure: true })).toThrow(InvalidLaunchOptionsError);
    expect(() => validateLaunchOptions(agy, { dangerouslySkipPermissions: "yes" })).toThrow(InvalidLaunchOptionsError);
    expect(() => validateLaunchOptions(agy, ["bad"])).toThrow(InvalidLaunchOptionsError);
    expect(() => validateLaunchOptions(custom, { dangerouslySkipPermissions: true })).toThrow(InvalidLaunchOptionsError);
  });

  it("should map agy options to argv flags on both host and sandbox specs without mutating base spec", () => {
    const validated = validateLaunchOptions(agy, {
      dangerouslySkipPermissions: true,
      sandbox: true,
      disableTelemetry: true,
      includeDefaultCustomizations: false,
    });
    const applied = applyLaunchOptionsToSpec(agy, validated);
    expect(applied.spec.args).toEqual([
      "acp",
      "--dangerously-skip-permissions",
      "--sandbox",
      "--disable-telemetry",
      "--include-default-customizations=false",
    ]);
    expect(applied.spec.sandbox?.args).toEqual(applied.spec.args);
    expect(agy.args).toEqual(["acp"]);
  });

  it("should map claude options to sessionMeta and bypassPermissions initialModeId", () => {
    const bypass = applyLaunchOptionsToSpec(
      claude,
      validateLaunchOptions(claude, { dangerouslySkipPermissions: true, allowBypassPermissions: false, strictMcpConfig: true }),
    );
    expect(bypass.launchOptions?.allowBypassPermissions).toBe(true);
    expect(bypass.initialModeId).toBe("bypassPermissions");
    expect(bypass.sessionMeta).toEqual({ claudeCode: { options: { strictMcpConfig: true } } });

    const restricted = applyLaunchOptionsToSpec(
      claude,
      validateLaunchOptions(claude, { dangerouslySkipPermissions: false, allowBypassPermissions: false }),
    );
    expect(restricted.initialModeId).toBeUndefined();
    expect(restricted.sessionMeta).toEqual({ claudeCode: { options: { allowDangerouslySkipPermissions: false } } });
  });

  it("should map opencode options to --pure and --print-logs", () => {
    const applied = applyLaunchOptionsToSpec(opencode, validateLaunchOptions(opencode, { pure: true, printLogs: true }));
    expect(applied.spec.args).toEqual(["acp", "--pure", "--print-logs"]);
    expect(applied.spec.sandbox?.args).toEqual(["acp", "--pure", "--print-logs"]);
  });
});

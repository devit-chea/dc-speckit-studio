import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentAvailabilityCache, defaultAgents, loadAgentSpecs, type AgentSpec } from "../src/agents.js";

const tmpDirs: string[] = [];

function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acp-agents-test-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("agents & probes", () => {
  it("should return no built-in default agents so harnesses come from the ACP Registry, local commands, or --agents", () => {
    expect(defaultAgents()).toEqual([]);
    expect(loadAgentSpecs(null)).toEqual([]);
  });

  it("should validate optional supportsSteering boolean in custom agents files", () => {
    const dir = makeTmp();
    const validFile = path.join(dir, "steering-valid.json");
    fs.writeFileSync(
      validFile,
      JSON.stringify([
        { id: "steer-on", label: "Steer On", command: "node", args: [], supportsSteering: true },
        { id: "agy", label: "Google Antigravity", command: "agy", args: ["acp"], supportsSteering: false },
      ]),
    );
    const loaded = loadAgentSpecs(validFile);
    expect(loaded.map((a) => a.id)).toEqual(["steer-on", "agy"]);
    expect(loaded.find((a) => a.id === "steer-on")?.supportsSteering).toBe(true);
    expect(loaded.find((a) => a.id === "agy")?.supportsSteering).toBe(false);

    const badFile = path.join(dir, "steering-bad.json");
    fs.writeFileSync(
      badFile,
      JSON.stringify([{ id: "bad-steer", label: "Bad", command: "node", args: [], supportsSteering: "yes" }]),
    );
    expect(() => loadAgentSpecs(badFile)).toThrow(badFile);
  });

  it("should validate probe and sandbox blocks in the agents file and name the source file on error", () => {
    const dir = makeTmp();
    const goodFile = path.join(dir, "good.json");
    fs.writeFileSync(
      goodFile,
      JSON.stringify([
        {
          id: "custom-agent",
          label: "Custom Agent",
          description: "Custom ACP harness",
          command: "goose",
          args: ["acp"],
          probe: { command: "goose", args: ["--version"] },
          sandbox: { kit: "shell", command: "goose", args: ["acp"] },
        },
      ]),
    );
    const loaded = loadAgentSpecs(goodFile);
    expect(loaded.find((a) => a.id === "custom-agent")).toMatchObject({
      probe: { command: "goose", args: ["--version"] },
      sandbox: { kit: "shell", command: "goose", args: ["acp"] },
    });

    const badProbe = path.join(dir, "bad-probe.json");
    fs.writeFileSync(
      badProbe,
      JSON.stringify([{ id: "x", label: "X", command: "node", args: [], probe: { command: "", args: [] } }]),
    );
    expect(() => loadAgentSpecs(badProbe)).toThrow(badProbe);

    const badSandbox = path.join(dir, "bad-sandbox.json");
    fs.writeFileSync(
      badSandbox,
      JSON.stringify([{ id: "x", label: "X", command: "node", args: [], sandbox: { kit: "", command: "c", args: [] } }]),
    );
    expect(() => loadAgentSpecs(badSandbox)).toThrow(badSandbox);
  });

  it("should probe availability, cache results, re-probe on refresh, and treat timeouts/non-zero as unavailable", async () => {
    const dir = makeTmp();
    const countFile = path.join(dir, "count.txt");
    const okSpec: AgentSpec = {
      id: "ok-agent",
      label: "OK",
      description: "",
      command: process.execPath,
      args: [],
      probe: {
        command: process.execPath,
        args: ["-e", `require("fs").appendFileSync(${JSON.stringify(countFile)}, "x")`],
      },
      sandbox: { kit: "shell", command: "node", args: [] },
    };
    const failSpec: AgentSpec = {
      id: "fail-agent",
      label: "Fail",
      description: "",
      command: process.execPath,
      args: [],
      installHint: "Install custom agent",
      probe: { command: process.execPath, args: ["-e", "process.exit(1)"] },
    };
    const slowSpec: AgentSpec = {
      id: "slow-agent",
      label: "Slow",
      description: "",
      command: process.execPath,
      args: [],
      probe: { command: process.execPath, args: ["-e", "setTimeout(()=>{}, 10000)"] },
    };

    const cache = new AgentAvailabilityCache(150);
    const first = await cache.list([okSpec, failSpec, slowSpec]);
    expect(first.find((a) => a.id === "ok-agent")).toMatchObject({ isAvailable: true, canSandbox: true });
    expect(first.find((a) => a.id === "fail-agent")).toMatchObject({
      isAvailable: false,
      canSandbox: false,
      installHint: "Install custom agent",
    });
    expect(first.find((a) => a.id === "slow-agent")).toMatchObject({ isAvailable: false });
    expect(fs.readFileSync(countFile, "utf8")).toBe("x");

    // Second call uses cache (probe does not re-run)
    await cache.list([okSpec]);
    expect(fs.readFileSync(countFile, "utf8")).toBe("x");

    // refresh=true re-runs probe
    await cache.list([okSpec], { refresh: true });
    expect(fs.readFileSync(countFile, "utf8")).toBe("xx");
  });
});

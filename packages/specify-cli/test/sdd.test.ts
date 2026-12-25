import { describe, expect, it } from "vitest";
import {
  SDD_COMMANDS,
  buildInitHereArgs,
  buildIntegrationInstallArgs,
  buildTransientWorkflowYaml,
  extractAssistantText,
  parseTasksMarkdown,
} from "../src/index.js";

describe("SDD & specify CLI helpers", () => {
  it("exposes the 9 core SDD commands in workflow order", () => {
    expect(SDD_COMMANDS.map((c) => c.slug)).toEqual([
      "constitution",
      "specify",
      "clarify",
      "plan",
      "checklist",
      "tasks",
      "analyze",
      "implement",
      "converge",
    ]);
  });

  it("parses tasks.md checkboxes with line numbers and task IDs", () => {
    const md = [
      "# Tasks",
      "- [X] T001 First done task",
      "- [ ] T002 Second pending task",
      "- [x] Unnumbered task",
    ].join("\n");
    const summary = parseTasksMarkdown(md);
    expect(summary).toEqual({
      total: 3,
      completed: 2,
      remaining: 1,
      items: [
        { line: 2, done: true, id: "T001", text: "First done task" },
        { line: 3, done: false, id: "T002", text: "Second pending task" },
        { line: 4, done: true, text: "Unnumbered task" },
      ],
    });
  });

  it("builds safe transient workflow YAML and init/install argument vectors", () => {
    const cmdYaml = buildTransientWorkflowYaml({
      kind: "command",
      command: "speckit.plan",
      integration: "claude",
      model: "claude-sonnet",
      capture: true,
      timeout: 300,
    });
    expect(cmdYaml).toContain('command: "speckit.plan"');
    expect(cmdYaml).toContain('integration: "claude"');
    expect(cmdYaml).toContain("capture: true");
    expect(cmdYaml).toContain("timeout: 300");

    const promptYaml = buildTransientWorkflowYaml({
      kind: "prompt",
      integration: "auto",
      capture: false,
    });
    expect(promptYaml).toContain("type: prompt");

    expect(buildInitHereArgs({ script: "sh", integration: "agy" })).toEqual([
      "init",
      "--here",
      "--force",
      "--non-interactive",
      "--ignore-agent-tools",
      "--script",
      "sh",
      "--integration",
      "agy",
    ]);
    expect(buildIntegrationInstallArgs("claude", { script: "sh" })).toEqual([
      "integration",
      "install",
      "--force",
      "--script",
      "sh",
      "claude",
    ]);

    expect(
      extractAssistantText({
        ok: true,
        command: "sdd",
        argv: [],
        exitCode: 0,
        format: "json",
        data: { output: "  hello  " },
        durationMs: 1,
      }),
    ).toBe("hello");
  });
});

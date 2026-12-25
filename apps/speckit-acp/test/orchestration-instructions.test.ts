import { describe, expect, it } from "vitest";
import {
  buildOrchestrationInstructions,
  stripOrchestrationInstructions,
  wrapPromptWithOrchestrationInstructions,
} from "../src/orchestration-instructions.js";

describe("orchestration-instructions", () => {
  it("builds split parent routing instructions by default", () => {
    const text = buildOrchestrationInstructions();
    expect(text).toContain("Spec Kit Studio orchestration");
    expect(text).toContain("use your native subagent tool");
    expect(text).toContain("delegate_task");
    expect(text).toContain("orchestrator_capabilities");
  });

  it("builds strict delegate_task-only instructions when nativeSubagents is false", () => {
    const text = buildOrchestrationInstructions({ nativeSubagents: false });
    expect(text).toContain("use `delegate_task` for all subagents");
    expect(text).not.toContain("use your native subagent tool");
  });

  it("builds compact child instructions when isChildSession is true", () => {
    const text = buildOrchestrationInstructions({ isChildSession: true });
    expect(text).toContain("delegated subagent");
    expect(text).toContain("Do not spawn subagents or call `delegate_task`");
  });

  it("wraps normal prompts and strips them back cleanly", () => {
    const prompt = "Inspect auth.ts and summarize findings.\n\nKeep it concise.";
    const wrapped = wrapPromptWithOrchestrationInstructions(prompt);
    expect(wrapped).toContain("<speckit_orchestration_instructions>");
    expect(wrapped).toContain("<user_request>");
    expect(wrapped).toContain(prompt);
    expect(stripOrchestrationInstructions(wrapped)).toBe(prompt);
    // Idempotent when already wrapped
    expect(wrapPromptWithOrchestrationInstructions(wrapped)).toBe(wrapped);
  });

  it("leaves slash commands and blank prompts untouched", () => {
    expect(wrapPromptWithOrchestrationInstructions("/speckit.plan design auth")).toBe(
      "/speckit.plan design auth",
    );
    expect(wrapPromptWithOrchestrationInstructions("   ")).toBe("   ");
    expect(stripOrchestrationInstructions("plain user prompt")).toBe("plain user prompt");
  });

  it("includes configured delegate_task harnesses when provided", () => {
    const text = buildOrchestrationInstructions({
      availableHarnesses: [
        { id: "claude", label: "Claude Code" },
        { id: "opencode", label: "OpenCode" },
      ],
    });
    expect(text).toContain("`claude` (Claude Code)");
    expect(text).toContain("`opencode` (OpenCode)");
  });
});

import { describe, expect, it } from "vitest";
import {
  extractNativeSubagents,
  isNativeSubagentToolCall,
  parseAcpSubagentUpdate,
} from "./native-subagents";
import { EMPTY_TRANSCRIPT, reduceTranscriptBatch } from "./transcript";
import type { ToolCallFields } from "./types";

function makeToolCall(overrides: Partial<ToolCallFields> = {}): ToolCallFields {
  return {
    toolCallId: "tc-1",
    status: "completed",
    startedAt: "2026-12-19T00:00:00.000Z",
    completedAt: "2026-12-19T00:00:12.000Z",
    durationMs: 12_000,
    ...overrides,
  };
}

describe("native-subagents", () => {
  it("recognizes provider-native subagent tool calls and excludes Spec Kit delegation tools", () => {
    expect(isNativeSubagentToolCall(makeToolCall({ name: "Agent", title: "Agent: Review tests" }))).toBe(true);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "Task", rawInput: { subagent_type: "Explore" } }))).toBe(true);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "default_api:invoke_subagent" }))).toBe(true);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "spawn_agent" }))).toBe(true);

    // Spec Kit MCP delegation tools must NOT be classified as native subagents
    expect(isNativeSubagentToolCall(makeToolCall({ name: "mcp__speckit__delegate_task" }))).toBe(false);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "speckit:task_status" }))).toBe(false);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "task_cancel" }))).toBe(false);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "orchestrator_capabilities" }))).toBe(false);
    expect(isNativeSubagentToolCall(makeToolCall({ name: "read_file", title: "Read auth.ts" }))).toBe(false);
  });

  it("extracts Claude/Codex native tool calls with title, role, model, prompt, and output", () => {
    const call = makeToolCall({
      toolCallId: "tc-claude",
      name: "Agent",
      title: "Agent: Audit API routes",
      rawInput: {
        description: "Audit API routes",
        subagent_type: "Explore",
        model: "haiku",
        prompt: "Check all routes under apps/api for auth middleware.",
      },
      content: [{ type: "content", content: { type: "text", text: "All 12 routes enforce auth." } }],
    });

    const items = extractNativeSubagents(
      { toolCalls: { [call.toolCallId]: call } },
      { agentId: "claude", agentLabel: "Claude Code" },
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "native:tc-claude",
      source: "tool_call",
      agentId: "claude",
      agentLabel: "Claude Code",
      title: "Audit API routes",
      role: "Explore",
      model: "haiku",
      prompt: "Check all routes under apps/api for auth middleware.",
      output: "All 12 routes enforce auth.",
      error: null,
      status: "completed",
      durationMs: 12_000,
    });
  });

  it("expands batched Antigravity invoke_subagent Subagents arrays", () => {
    const call = makeToolCall({
      toolCallId: "tc-agy",
      name: "invoke_subagent",
      status: "in_progress",
      completedAt: undefined,
      durationMs: undefined,
      rawInput: {
        Subagents: [
          { Role: "Codebase Researcher", TypeName: "research", Prompt: "Find auth files", Model: "flash" },
          { Role: "Test Auditor", TypeName: "research", Prompt: "Check test coverage", Model: "inherit" },
        ],
      },
    });

    const items = extractNativeSubagents(
      { toolCalls: { [call.toolCallId]: call } },
      { agentId: "antigravity", agentLabel: "Google Antigravity" },
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "native:tc-agy:0",
      title: "Codebase Researcher",
      role: "research",
      model: "flash",
      status: "running",
    });
    expect(items[1]).toMatchObject({
      id: "native:tc-agy:1",
      title: "Test Auditor",
      role: "research",
      model: null,
      status: "running",
    });
  });

  it("parses ACP v2 subagent_update notifications and tracks them through transcript reduction", () => {
    const parsedRunning = parseAcpSubagentUpdate(
      {
        sessionUpdate: "subagent_update",
        sessionId: "sub-42",
        title: "Explore schema",
        description: "Inspect drizzle tables",
        model: "sonnet",
        state: { state: "running" },
      },
      "2026-12-19T00:00:00.000Z",
    );
    expect(parsedRunning).toMatchObject({
      id: "acp:sub-42",
      source: "acp_update",
      title: "Explore schema",
      model: "sonnet",
      status: "running",
      completedAt: null,
    });

    const transcript = reduceTranscriptBatch(EMPTY_TRANSCRIPT, [
      {
        seq: 1,
        type: "update",
        at: "2026-12-19T00:00:00.000Z",
        update: {
          sessionUpdate: "subagent_update",
          sessionId: "sub-42",
          title: "Explore schema",
          description: "Inspect drizzle tables",
          state: { state: "running" },
        } as never,
      },
      {
        seq: 2,
        type: "update",
        at: "2026-12-19T00:00:15.000Z",
        update: {
          sessionUpdate: "subagent_update",
          sessionId: "sub-42",
          title: "Explore schema",
          state: { state: "completed", stopReason: "end_turn" },
        } as never,
      },
    ]);

    const extracted = extractNativeSubagents(transcript, { agentId: "claude", agentLabel: "Claude Code" });
    expect(extracted).toHaveLength(1);
    expect(extracted[0]).toMatchObject({
      id: "acp:sub-42",
      status: "completed",
      createdAt: "2026-12-19T00:00:00.000Z",
      completedAt: "2026-12-19T00:00:15.000Z",
    });
  });
});

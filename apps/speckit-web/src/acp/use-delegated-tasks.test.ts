import type { DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { describe, expect, it } from "vitest";
import type { Transcript } from "./transcript";
import {
  computeDelegationSyncSignal,
  isActiveDelegatedTask,
  matchDelegationToolName,
} from "./use-delegated-tasks";

function makeTask(overrides: Partial<DelegatedTaskResult> = {}): DelegatedTaskResult {
  return {
    taskId: "task-1",
    parentSessionId: "parent-1",
    childSessionId: "child-1",
    projectId: "demo",
    agentId: "claude",
    agentLabel: "Claude Code",
    title: "Review authentication tests",
    role: "review",
    status: "running",
    workState: "working",
    summary: null,
    error: null,
    createdAt: "2026-12-19T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

describe("delegation sync helpers", () => {
  it("classifies active vs terminal delegated task statuses", () => {
    expect(isActiveDelegatedTask(makeTask({ status: "queued" }))).toBe(true);
    expect(isActiveDelegatedTask(makeTask({ status: "starting" }))).toBe(true);
    expect(isActiveDelegatedTask(makeTask({ status: "running" }))).toBe(true);
    expect(isActiveDelegatedTask(makeTask({ status: "completed" }))).toBe(false);
    expect(isActiveDelegatedTask(makeTask({ status: "failed" }))).toBe(false);
    expect(isActiveDelegatedTask(makeTask({ status: "cancelled" }))).toBe(false);
  });

  it("matches bare and MCP-prefixed delegation tool names", () => {
    expect(matchDelegationToolName("delegate_task")).toBe("delegate_task");
    expect(matchDelegationToolName("mcp__speckit__delegate_task")).toBe("delegate_task");
    expect(matchDelegationToolName("speckit/task_cancel")).toBe("task_cancel");
    expect(matchDelegationToolName("speckit:orchestrator_capabilities")).toBe("orchestrator_capabilities");
    expect(matchDelegationToolName("read_file")).toBeNull();
  });

  it("changes sync signal when delegation tool calls or notices appear", () => {
    const empty: Pick<Transcript, "items" | "toolCalls"> = { items: [], toolCalls: {} };
    const withTool: Pick<Transcript, "items" | "toolCalls"> = {
      items: [],
      toolCalls: {
        "tc-1": {
          toolCallId: "tc-1",
          title: "mcp__speckit__delegate_task",
          status: "in_progress",
        },
      },
    };
    const withCompletedTool: Pick<Transcript, "items" | "toolCalls"> = {
      items: [],
      toolCalls: {
        "tc-1": {
          toolCallId: "tc-1",
          title: "mcp__speckit__delegate_task",
          status: "completed",
        },
      },
    };
    const withNotice: Pick<Transcript, "items" | "toolCalls"> = {
      ...withCompletedTool,
      items: [
        {
          kind: "notice",
          id: "n1",
          text: "Delegated task completed on Claude Code",
          tone: "info",
        },
      ],
    };

    const s0 = computeDelegationSyncSignal(empty);
    const s1 = computeDelegationSyncSignal(withTool);
    const s2 = computeDelegationSyncSignal(withCompletedTool);
    const s3 = computeDelegationSyncSignal(withNotice);
    expect(s0).toBe("");
    expect(s1).not.toBe(s0);
    expect(s2).not.toBe(s1);
    expect(s3).not.toBe(s2);
  });
});

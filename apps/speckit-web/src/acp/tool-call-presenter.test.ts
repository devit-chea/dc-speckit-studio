import { describe, expect, it } from "vitest";
import { formatToolDuration, MAX_DETAIL_LINES, presentToolCall } from "./tool-call-presenter";
import type { ToolCallFields } from "./types";

describe("formatToolDuration", () => {
  it("should format sub-second, seconds, and minute durations cleanly", () => {
    expect(formatToolDuration(undefined)).toBeUndefined();
    expect(formatToolDuration(0)).toBeUndefined();
    expect(formatToolDuration(-10)).toBeUndefined();
    expect(formatToolDuration(85)).toBe("85ms");
    expect(formatToolDuration(1_200)).toBe("1.2s");
    expect(formatToolDuration(1_800)).toBe("1.8s");
    expect(formatToolDuration(2_000)).toBe("2s");
    expect(formatToolDuration(14_200)).toBe("14s");
    expect(formatToolDuration(72_000)).toBe("1m 12s");
    expect(formatToolDuration(120_000)).toBe("2m");
  });
});

describe("presentToolCall (US1: normalization, status, duration, node)", () => {
  it("should normalize tool names and strip workspace cwd prefix across Claude Code, AGY, OpenCode, and MCP harnesses", () => {
    const cwd = "/Users/thorn/Downloads/speckit-studio";

    const claudeEdit = presentToolCall(
      {
        toolCallId: "c1",
        name: "Edit",
        kind: "edit",
        status: "completed",
        locations: [{ path: `${cwd}/src/utils/formatDate.ts` }],
        durationMs: 85,
      },
      { isLive: false, context: { cwd } },
    );
    expect(claudeEdit).toMatchObject({
      key: "c1",
      name: "edit",
      target: "src/utils/formatDate.ts",
      status: "complete",
      duration: "85ms",
    });

    const agyRead = presentToolCall(
      {
        toolCallId: "c2",
        title: "File specs/003/spec.md",
        kind: "read",
        status: "completed",
        locations: [{ path: `${cwd}/specs/003/spec.md` }],
      },
      { isLive: false, context: { cwd } },
    );
    expect(agyRead).toMatchObject({
      name: "read",
      target: "specs/003/spec.md",
      status: "complete",
    });

    const bashCall = presentToolCall(
      {
        toolCallId: "c3",
        name: "run_command",
        kind: "execute",
        status: "completed",
        rawInput: { command: "yarn test" },
        durationMs: 1_800,
      },
      { isLive: false, context: { cwd, sandboxMode: "clone" } },
    );
    expect(bashCall).toMatchObject({
      name: "bash",
      target: "yarn test",
      status: "complete",
      duration: "1.8s",
      node: "sandbox:clone",
    });

    const mcpCall = presentToolCall(
      {
        toolCallId: "c4",
        name: "mcp__speckit__feature_get",
        status: "completed",
        rawInput: { query: "013-agent-tool-calls-usage" },
      },
      { isLive: false, context: { cwd, sandboxMode: "shared" } },
    );
    expect(mcpCall).toMatchObject({
      name: "feature_get",
      target: "013-agent-tool-calls-usage",
      node: "mcp:speckit",
    });

    const remoteMeta = presentToolCall(
      {
        toolCallId: "c5",
        name: "web_search",
        status: "completed",
        rawInput: { query: "Intl.DateTimeFormat locale options" },
        durationMs: 1_200,
        _meta: { node: "cli:remote-server" },
      },
      { isLive: false, context: { cwd, sandboxMode: "shared" } },
    );
    expect(remoteMeta).toMatchObject({
      name: "web_search",
      target: "Intl.DateTimeFormat locale options",
      node: "cli:remote-server",
      duration: "1.2s",
    });
  });

  it("should never leave tools spinning when a turn is no longer live", () => {
    const base: ToolCallFields = { toolCallId: "t1", name: "bash", rawInput: { command: "yarn build" }, status: "in_progress" };

    expect(presentToolCall(base, { isLive: true }).status).toBe("running");
    expect(presentToolCall({ ...base, status: "pending" }, { isLive: true }).status).toBe("pending");

    const endedNormal = presentToolCall(base, { isLive: false, stopReason: "end_turn" });
    expect(endedNormal.status).toBe("complete");
    expect(endedNormal.duration).toBeUndefined();

    const endedCancelled = presentToolCall(base, { isLive: false, stopReason: "cancelled" });
    expect(endedCancelled.status).toBe("error");
    expect(endedCancelled.errorMessage).toBe("Interrupted before completion");
  });
});

describe("presentToolCall (US2: diffs, outputs, diagnostics, truncation)", () => {
  it("should compute additions, deletions, and unified diff preview from ACP diff content blocks", () => {
    const presented = presentToolCall(
      {
        toolCallId: "e1",
        name: "edit",
        kind: "edit",
        status: "completed",
        durationMs: 85,
        content: [
          {
            type: "diff",
            path: "/repo/src/utils/formatDate.ts",
            oldText: "export function formatDate(date: Date): string {\n  return date.toLocaleDateString();\n}",
            newText:
              "export function formatDate(\n  date: Date,\n  locale = 'en-US',\n): string {\n  return new Intl.DateTimeFormat(locale).format(date);\n}",
          },
        ],
      },
      { isLive: false, context: { cwd: "/repo" } },
    );

    expect(presented.additions).toBe(5);
    expect(presented.deletions).toBe(2);
    expect(presented.detail).toMatchObject({
      language: "typescript",
      isDiff: true,
      isTruncated: false,
    });
    expect(presented.detail?.code).toContain("--- a/src/utils/formatDate.ts");
    expect(presented.detail?.code).toContain("+  locale = 'en-US',");
  });

  it("should format shell command outputs with bash language and command header", () => {
    const presented = presentToolCall(
      {
        toolCallId: "b1",
        name: "bash",
        kind: "execute",
        status: "completed",
        rawInput: { command: "yarn test" },
        durationMs: 1_800,
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: "PASS src/utils/formatDate.test.ts\nTests: 14 passed, 14 total",
            },
          },
        ],
      },
      { isLive: false },
    );

    expect(presented.detail).toMatchObject({
      language: "bash",
      isDiff: false,
      isTruncated: false,
    });
    expect(presented.detail?.code).toBe(
      "$ yarn test\nPASS src/utils/formatDate.test.ts\nTests: 14 passed, 14 total",
    );
  });

  it("should omit detail preview when a tool call produces no output payload", () => {
    const presented = presentToolCall(
      {
        toolCallId: "w1",
        name: "web_search",
        status: "completed",
        rawInput: { query: "Intl.DateTimeFormat locale options" },
        durationMs: 1_200,
      },
      { isLive: false },
    );

    expect(presented.detail).toBeUndefined();
    expect(presented.additions).toBeUndefined();
    expect(presented.deletions).toBeUndefined();
  });

  it("should surface concise errorMessage and fall back to rawInput diagnostics for failed calls without output", () => {
    const withOutput = presentToolCall(
      {
        toolCallId: "f1",
        name: "bash",
        status: "failed",
        rawInput: { command: "yarn lint" },
        durationMs: 800,
        rawOutput: { stderr: "3 lint errors found\nsrc/App.tsx:12 unused var" },
      },
      { isLive: false },
    );
    expect(withOutput.status).toBe("error");
    expect(withOutput.errorMessage).toBe("3 lint errors found");
    expect(withOutput.detail?.code).toContain("src/App.tsx:12 unused var");

    const inputOnly = presentToolCall(
      {
        toolCallId: "f2",
        name: "edit",
        status: "failed",
        rawInput: { file_path: "src/missing.ts" },
        _meta: { error: "File not found" },
      },
      { isLive: false },
    );
    expect(inputOnly.errorMessage).toBe("File not found");
    expect(inputOnly.detail?.title).toBe("Input");
    expect(inputOnly.detail?.language).toBe("json");
    expect(inputOnly.detail?.code).toContain("src/missing.ts");
  });

  it("should truncate oversized outputs cleanly with an indicator", () => {
    const huge = Array.from({ length: MAX_DETAIL_LINES + 50 }, (_, i) => `log line ${i + 1}`).join("\n");
    const presented = presentToolCall(
      {
        toolCallId: "big1",
        name: "bash",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: huge } }],
      },
      { isLive: false },
    );

    expect(presented.detail?.isTruncated).toBe(true);
    expect(presented.detail?.code).toContain(`showing first ${MAX_DETAIL_LINES} of ${MAX_DETAIL_LINES + 50} lines`);
  });

  it("should extract inline ACP image blocks and suppress redundant binary-file text notices", () => {
    const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+8jQAAAAASUVORK5CYII=";
    const presented = presentToolCall(
      {
        toolCallId: "img1",
        name: "read_file",
        kind: "read",
        status: "completed",
        locations: [{ path: "/repo/assets/preview.png" }],
        content: [
          { type: "content", content: { type: "text", text: "Showing binary file of type image/png" } },
          { type: "content", content: { type: "image", mimeType: "image/png", data: tinyPng } },
        ],
        durationMs: 91,
      },
      { isLive: false, context: { cwd: "/repo", projectId: "demo" } },
    );

    expect(presented.images).toHaveLength(1);
    expect(presented.images![0]).toMatchObject({
      name: "preview.png",
      mimeType: "image/png",
      dataUrl: `data:image/png;base64,${tinyPng}`,
    });
    expect(presented.images![0]!.byteSize).toBeGreaterThan(0);
    expect(presented.detail).toBeUndefined();
  });

  it("should extract embedded resource blobs and inlineData images from rawOutput without dumping base64 JSON", () => {
    const tinyPng = "iVBORw0KGgo=";
    const fromResource = presentToolCall(
      {
        toolCallId: "img2",
        name: "read",
        status: "completed",
        content: [
          {
            type: "content",
            content: {
              type: "resource",
              resource: { uri: "file:///repo/shot.webp", mimeType: "image/webp", blob: tinyPng },
            },
          },
        ],
      },
      { isLive: false },
    );
    expect(fromResource.images?.[0]).toMatchObject({
      name: "shot.webp",
      mimeType: "image/webp",
      dataUrl: `data:image/webp;base64,${tinyPng}`,
    });
    expect(fromResource.detail).toBeUndefined();

    const fromRawOutput = presentToolCall(
      {
        toolCallId: "img3",
        name: "read",
        status: "completed",
        locations: [{ path: "/repo/photo.jpg" }],
        rawOutput: { parts: [{ inlineData: { mimeType: "image/jpeg", data: "/9j/4AAQ" } }] },
      },
      { isLive: false },
    );
    expect(fromRawOutput.images?.[0]).toMatchObject({
      name: "photo.jpg",
      mimeType: "image/jpeg",
      dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
    });
    expect(fromRawOutput.detail).toBeUndefined();
  });

  it("should resolve workspace-relative paths for non-inlined read images and keep outside-workspace paths sandboxed", () => {
    const inside = presentToolCall(
      {
        toolCallId: "img-in",
        name: "read",
        kind: "read",
        status: "completed",
        locations: [{ path: "/repo/docs/diagram.png" }],
        content: [{ type: "content", content: { type: "text", text: "Showing binary file of type image/png" } }],
      },
      { isLive: false, context: { cwd: "/repo", projectId: "demo" } },
    );
    expect(inside.images).toEqual([
      { id: "img-1", name: "diagram.png", mimeType: "image/png", workspacePath: "docs/diagram.png" },
    ]);
    expect(inside.detail).toBeUndefined();

    const outside = presentToolCall(
      {
        toolCallId: "img-out",
        name: "read",
        kind: "read",
        status: "completed",
        locations: [{ path: "/Users/thorn/.gemini/scratch/preview4.png" }],
        content: [{ type: "content", content: { type: "text", text: "Showing binary file of type image/png" } }],
      },
      { isLive: false, context: { cwd: "/repo", projectId: "demo" } },
    );
    expect(outside.images).toEqual([
      { id: "img-1", name: "preview4.png", mimeType: "image/png" },
    ]);
    expect(outside.detail).toBeUndefined();
  });

  it("should present MCP-prefixed delegate_task, task_status, task_cancel, and orchestrator_capabilities calls", () => {
    const delegated = presentToolCall(
      {
        toolCallId: "del-1",
        title: "mcp__speckit__delegate_task",
        status: "completed",
        rawInput: {
          task: "Audit auth token rotation",
          role: "review",
          target: { agentId: "claude" },
        },
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: JSON.stringify({
                taskId: "t-123",
                childSessionId: "sess-child-1",
                agentId: "claude",
                agentLabel: "Claude Code",
                title: "Audit auth token rotation",
                role: "review",
                status: "completed",
                workState: "result_available",
                summary: "No issues found.",
              }),
            },
          },
        ],
      },
      { isLive: false },
    );

    expect(delegated.name).toBe("delegate_task");
    expect(delegated.target).toBe("Claude Code (review) · Audit auth token rotation");
    expect(delegated.delegation).toMatchObject({
      tool: "delegate_task",
      taskId: "t-123",
      childSessionId: "sess-child-1",
      agentId: "claude",
      agentLabel: "Claude Code",
      role: "review",
      status: "completed",
      summary: "No issues found.",
    });

    const caps = presentToolCall(
      {
        toolCallId: "del-2",
        title: "speckit/orchestrator_capabilities",
        status: "completed",
        rawOutput: { harnesses: [{ agentId: "claude" }, { agentId: "opencode" }] },
      },
      { isLive: false },
    );
    expect(caps.name).toBe("orchestrator_capabilities");
    expect(caps.target).toBe("2 harnesses");
    expect(caps.delegation?.harnessCount).toBe(2);
  });
});

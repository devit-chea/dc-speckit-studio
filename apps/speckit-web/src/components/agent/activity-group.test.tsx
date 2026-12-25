import fs from "node:fs";
import path from "node:path";
import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ActivityStep } from "../../acp/conversation-blocks";
import type { ToolCallFields } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ActivityGroup, summarizeActivity, type ActivityGroupProps } from "./activity-group";

function renderActivity(props: ActivityGroupProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ActivityGroup {...props} />
    </Theme>,
  );
}

describe("summarizeActivity", () => {
  const toolCalls: Record<string, ToolCallFields> = {
    c1: { toolCallId: "c1", name: "read", status: "completed", locations: [{ path: "/repo/specs/spec.md" }] },
    c2: { toolCallId: "c2", name: "bash", status: "in_progress", rawInput: { command: "yarn test" } },
    c3: { toolCallId: "c3", name: "edit", status: "failed", locations: [{ path: "/repo/src/app.ts" }] },
  };

  it("should summarize completed multi-step thinking and tools into one concise label", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Check existing specs" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      { kind: "thought", id: "t2", text: "Verify implementation" },
      { kind: "tools", id: "x2", toolCallIds: ["c3"] },
    ];
    expect(summarizeActivity(steps, toolCalls, { isLive: false, isTrailing: false })).toMatchObject({
      thoughtCount: 2,
      toolCount: 2,
      failedCount: 1,
      isActive: false,
      label: "2 thoughts · 2 tools",
      endText: "1 failed",
      endTone: "error",
    });
  });

  it("should surface the active running tool in the summary label during a live turn", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Running suite" },
      { kind: "tools", id: "x1", toolCallIds: ["c1", "c2"] },
    ];
    expect(summarizeActivity(steps, toolCalls, { isLive: true, isTrailing: true })).toMatchObject({
      isActive: true,
      label: "Running bash yarn test",
      endText: "1 thought · 2 tools",
      endTone: "secondary",
    });
  });

  it("should keep Thinking… when the trailing step of a live activity group is an active thought", () => {
    const steps: ActivityStep[] = [
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      { kind: "thought", id: "t2", text: "Evaluating audit results" },
    ];
    expect(summarizeActivity(steps, toolCalls, { isLive: true, isTrailing: true })).toMatchObject({
      isActive: true,
      label: "Thinking…",
      endText: "1 thought · 1 tool",
      endTone: "secondary",
    });
  });

  it("should replace active running wording with the count summary when expanded", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Running suite" },
      { kind: "tools", id: "x1", toolCallIds: ["c1", "c2"] },
    ];
    expect(summarizeActivity(steps, toolCalls, { isLive: true, isTrailing: true, isExpanded: true })).toMatchObject({
      isActive: true,
      label: "1 thought · 2 tools",
      endText: null,
      endTone: "secondary",
    });
  });

  it("should include resolved questions and permissions in the activity summary counts", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Ask user" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      {
        kind: "question",
        id: "q1",
        question: {
          questionId: "q-1",
          mode: "form",
          message: "Pick layout",
          toolCallId: null,
          title: null,
          description: null,
          fields: [],
          url: null,
          urlHost: null,
          isUrlSafe: false,
          elicitationId: null,
          unsupportedReason: null,
        },
        resolution: { outcome: "accepted", content: { layout: "sibling" } },
      },
      {
        kind: "permission",
        id: "p1",
        requestId: "r-1",
        toolCall: { toolCallId: "c1", title: "Run build" },
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        resolution: { optionId: "allow" },
      },
    ];
    expect(summarizeActivity(steps, toolCalls, { isLive: false, isTrailing: false })).toMatchObject({
      thoughtCount: 1,
      toolCount: 1,
      questionCount: 1,
      permissionCount: 1,
      label: "1 thought · 1 tool · 1 question · 1 permission",
    });
  });
});

describe("ActivityGroup rendering", () => {
  it("should collapse multi-step thoughts and tool calls behind one toggle and render curved branch items when opened", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Inspect files" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      { kind: "thought", id: "t2", text: "Run tests" },
      { kind: "tools", id: "x2", toolCallIds: ["c2"] },
    ];
    const toolCalls: Record<string, ToolCallFields> = {
      c1: { toolCallId: "c1", name: "read", status: "completed", locations: [{ path: "/repo/SKILL.md" }], durationMs: 30 },
      c2: { toolCallId: "c2", name: "bash", status: "completed", rawInput: { command: "yarn test" }, durationMs: 1_200 },
    };

    const collapsed = renderActivity({
      id: "activity-t1",
      steps,
      toolCalls,
      isLive: false,
      isTrailing: false,
      executionContext: { cwd: "/repo" },
    });
    expect(collapsed).toContain("sk-activity-group");
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).toContain("2 thoughts · 2 tools");
    expect(collapsed).not.toContain("sk-activity-branch-list");
    expect(collapsed).not.toContain("sk-thinking-disclosure");
    expect(collapsed).not.toContain("sk-tool-call-group");

    const expanded = renderActivity({
      id: "activity-t1",
      steps,
      toolCalls,
      isLive: false,
      isTrailing: false,
      defaultIsOpen: true,
      executionContext: { cwd: "/repo" },
    });
    expect(expanded).toContain("sk-activity-branch-list");
    expect(expanded).toContain("sk-activity-branch-item");
    expect(expanded).toContain("sk-thinking-disclosure");
    expect(expanded).toContain("sk-tool-call-group");
    expect(expanded).toContain("SKILL.md");
    expect(expanded).toContain("yarn test");
  });

  it("should omit the root spinner and active Running wording when expanded while keeping the child tool spinner visible", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Check tests" },
      { kind: "tools", id: "x1", toolCallIds: ["c1"] },
      { kind: "thought", id: "t2", text: "Run command" },
      { kind: "tools", id: "x2", toolCallIds: ["c2"] },
    ];
    const toolCalls: Record<string, ToolCallFields> = {
      c1: { toolCallId: "c1", name: "read", status: "completed", locations: [{ path: "/repo/SKILL.md" }], durationMs: 30 },
      c2: { toolCallId: "c2", name: "bash", status: "in_progress", rawInput: { command: "yarn test" } },
    };

    const collapsed = renderActivity({
      id: "activity-live",
      steps,
      toolCalls,
      isLive: true,
      isTrailing: true,
      defaultIsOpen: false,
      executionContext: { cwd: "/repo" },
    });
    expect(collapsed).toContain('aria-label="Running tool"');
    expect(collapsed).toContain("Running bash yarn test");
    expect(collapsed).toContain("2 thoughts · 2 tools");

    const expanded = renderActivity({
      id: "activity-live",
      steps,
      toolCalls,
      isLive: true,
      isTrailing: true,
      defaultIsOpen: true,
      executionContext: { cwd: "/repo" },
    });
    expect(expanded).not.toContain('aria-label="Running tool"');
    expect(expanded).not.toContain("Running bash yarn test");
    expect(expanded).toContain("2 thoughts · 2 tools");
    expect(expanded).toContain("yarn test");
    expect(expanded).toContain('role="progressbar"');
  });

  it("should render tool-only runs directly via ToolCallGroup without an extra wrapper", () => {
    const html = renderActivity({
      id: "activity-x1",
      steps: [{ kind: "tools", id: "x1", toolCallIds: ["c1"] }],
      toolCalls: {
        c1: { toolCallId: "c1", name: "read", status: "completed", locations: [{ path: "/repo/README.md" }] },
      },
      isLive: false,
      isTrailing: false,
      executionContext: { cwd: "/repo" },
    });

    expect(html).toContain("sk-tool-call-group");
    expect(html).toContain("README.md");
    expect(html).not.toContain("sk-activity-group");
  });

  it("should render answered questions and resolved permissions as indented branch items inside the parent activity group", () => {
    const steps: ActivityStep[] = [
      { kind: "thought", id: "t1", text: "Clarify build layout" },
      { kind: "tools", id: "x1", toolCallIds: ["c-ask"] },
      {
        kind: "question",
        id: "q1",
        question: {
          questionId: "q-1",
          mode: "form",
          message: "Choose build layout",
          toolCallId: "c-ask",
          title: null,
          description: null,
          fields: [
            {
              key: "layout",
              kind: "single_choice",
              title: "Which generated/ folder structure do you want?",
              description: null,
              isRequired: true,
              format: null,
              minLength: null,
              maxLength: null,
              pattern: null,
              minimum: null,
              maximum: null,
              minItems: null,
              maxItems: null,
              choices: [{ value: "sibling", label: "Sibling generated/ inside each folder", description: null }],
              defaultValue: null,
            },
          ],
          url: null,
          urlHost: null,
          isUrlSafe: false,
          elicitationId: null,
          unsupportedReason: null,
        },
        resolution: { outcome: "accepted", content: { layout: "sibling" } },
      },
      {
        kind: "permission",
        id: "p1",
        requestId: "r-1",
        toolCall: { toolCallId: "c-run", title: "Run build" },
        options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
        resolution: { optionId: "allow" },
      },
    ];
    const toolCalls: Record<string, ToolCallFields> = {
      "c-ask": { toolCallId: "c-ask", name: "ask_question", title: "Run ask_question", status: "completed" },
    };

    const collapsed = renderActivity({
      id: "activity-q1",
      steps,
      toolCalls,
      isLive: false,
      isTrailing: false,
      defaultIsOpen: false,
    });
    expect(collapsed).toContain("sk-activity-group");
    expect(collapsed).toContain("1 thought · 1 tool · 1 question · 1 permission");
    expect(collapsed).toContain('aria-expanded="false"');

    const expanded = renderActivity({
      id: "activity-q1",
      steps,
      toolCalls,
      isLive: false,
      isTrailing: false,
      defaultIsOpen: true,
    });
    expect(expanded).toContain("sk-activity-branch-list");
    expect(expanded).toContain("sk-resolved-question-card");
    expect(expanded).toContain('data-resolved-question="answered"');
    expect(expanded).toContain("Sibling generated/ inside each folder");
    expect(expanded).toContain("sk-resolved-permission-card");
    expect(expanded).toContain('data-resolved-permission="allowed"');
    expect(expanded).toContain("Run build");
    expect(expanded).toContain("Allow once");
  });

  it("should render a standalone resolved question directly without an extra ActivityGroup wrapper", () => {
    const html = renderActivity({
      id: "activity-q-only",
      steps: [
        {
          kind: "question",
          id: "q1",
          question: {
            questionId: "q-1",
            mode: "form",
            message: "Pick option",
            toolCallId: null,
            title: null,
            description: null,
            fields: [
              {
                key: "opt",
                kind: "text",
                title: "Option",
                description: null,
                isRequired: true,
                format: null,
                minLength: null,
                maxLength: null,
                pattern: null,
                minimum: null,
                maximum: null,
                minItems: null,
                maxItems: null,
                choices: [],
                defaultValue: null,
              },
            ],
            url: null,
            urlHost: null,
            isUrlSafe: false,
            elicitationId: null,
            unsupportedReason: null,
          },
          resolution: { outcome: "accepted", content: { opt: "Alpha" } },
        },
      ],
      toolCalls: {},
      isLive: false,
      isTrailing: false,
    });

    expect(html).toContain('data-resolved-question="answered"');
    expect(html).toContain("Alpha");
    expect(html).not.toContain("sk-activity-group");
  });

  it("should clamp thinking and activity triggers strictly inside max-width and connect branches with curved lines", () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain(".sk-activity-group .astryx-collapsible-trigger > span:last-child");
    expect(css).toContain(".sk-thinking-disclosure .astryx-collapsible-trigger > span:last-child");
    expect(css).toContain("flex: 1 1 0%");
    expect(css).toContain(".sk-activity-branch-list > .sk-activity-branch-item::before");
    expect(css).toContain(".sk-activity-branch-list > .sk-activity-branch-item:last-child::after");
    expect(css).toContain(".sk-activity-branch-list > .sk-activity-branch-item:has(> .sk-resolved-question-card)");
    expect(css).toContain(".sk-activity-branch-list > .sk-activity-branch-item:has(> .sk-resolved-permission-card)");
    expect(css).toContain(".sk-activity-branch-list > .sk-activity-branch-item > .astryx-chat-system-message");
  });
});

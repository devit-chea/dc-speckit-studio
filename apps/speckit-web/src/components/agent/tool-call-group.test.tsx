import fs from "node:fs";
import path from "node:path";
import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ToolCallFields } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ToolCallGroup, type ToolCallGroupProps } from "./tool-call-group";

function renderGroup(props: ToolCallGroupProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ToolCallGroup {...props} />
    </Theme>,
  );
}

describe("ToolCallGroup", () => {
  it("should render a single tool call inline with normalized name, target, node, and duration", () => {
    const html = renderGroup({
      toolCallIds: ["c1"],
      toolCalls: {
        c1: {
          toolCallId: "c1",
          name: "run_command",
          kind: "execute",
          status: "completed",
          rawInput: { command: "yarn test" },
          durationMs: 1_800,
        },
      },
      isLive: false,
      executionContext: { cwd: "/repo", sandboxMode: "clone" },
    });

    expect(html).toContain("bash");
    expect(html).toContain("yarn test");
    expect(html).toContain("1.8s");
    expect(html).toContain("sandbox:clone");
    expect(html).not.toContain('aria-expanded="false"');
  });

  it("should collapse multiple consecutive calls by default and reveal all calls with diff stats when expanded", () => {
    const toolCalls: Record<string, ToolCallFields> = {
      e1: {
        toolCallId: "e1",
        name: "edit",
        kind: "edit",
        status: "completed",
        durationMs: 85,
        _meta: { node: "cli:remote-server" },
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
      b1: {
        toolCallId: "b1",
        name: "bash",
        kind: "execute",
        status: "completed",
        rawInput: { command: "yarn test" },
        durationMs: 1_800,
        content: [{ type: "content", content: { type: "text", text: "PASS src/utils/formatDate.test.ts" } }],
      },
      w1: {
        toolCallId: "w1",
        name: "web_search",
        status: "completed",
        rawInput: { query: "Intl.DateTimeFormat locale options" },
        durationMs: 1_200,
      },
    };

    const collapsedHtml = renderGroup({
      toolCallIds: ["e1", "b1", "w1"],
      toolCalls,
      isLive: false,
      executionContext: { cwd: "/repo" },
    });
    expect(collapsedHtml).toContain("web_search");
    expect(collapsedHtml).toContain("Intl.DateTimeFormat locale options");

    const expandedHtml = renderGroup({
      toolCallIds: ["e1", "b1", "w1"],
      toolCalls,
      isLive: false,
      defaultIsExpanded: true,
      executionContext: { cwd: "/repo" },
    });
    expect(expandedHtml).toContain("edit");
    expect(expandedHtml).toContain("src/utils/formatDate.ts");
    expect(expandedHtml).toContain("cli:remote-server");
    expect(expandedHtml).toContain("+5");
    expect(expandedHtml).toContain("-2");
    expect(expandedHtml).toContain("85ms");
    expect(expandedHtml).toContain("bash");
    expect(expandedHtml).toContain("yarn test");
    expect(expandedHtml).toContain("1.8s");
    expect(expandedHtml).toContain("web_search");
  });

  it("should render error summary for failed tool calls and stop spinning when turn is not live", () => {
    const html = renderGroup({
      toolCallIds: ["f1", "u1"],
      toolCalls: {
        f1: {
          toolCallId: "f1",
          name: "bash",
          status: "failed",
          rawInput: { command: "yarn lint" },
          durationMs: 800,
          rawOutput: { stderr: "3 lint errors found" },
        },
        u1: {
          toolCallId: "u1",
          name: "bash",
          status: "in_progress",
          rawInput: { command: "yarn build" },
        },
      },
      isLive: false,
      stopReason: "cancelled",
      defaultIsExpanded: true,
    });

    expect(html).toContain("3 lint errors found");
    expect(html).toContain("Interrupted before completion");
    expect(html).not.toContain('role="progressbar"');
  });

  it("should render nothing inside Theme when no tool calls resolve", () => {
    const html = renderGroup({
      toolCallIds: ["missing"],
      toolCalls: {},
      isLive: false,
    });
    expect(html).toMatch(/<div[^>]*data-astryx-theme="studio"><\/div>$/);
  });

  it("should render a single expandable edit call with diff stats and omit expand triggers on output-less calls", () => {
    const withDetail = renderGroup({
      toolCallIds: ["e1"],
      toolCalls: {
        e1: {
          toolCallId: "e1",
          name: "edit",
          kind: "edit",
          status: "completed",
          durationMs: 42,
          content: [
            {
              type: "diff",
              path: "/repo/src/index.ts",
              oldText: "const a = 1;",
              newText: "const a = 2;",
            },
          ],
        },
      },
      isLive: false,
      executionContext: { cwd: "/repo" },
    });
    expect(withDetail).toContain("edit");
    expect(withDetail).toContain("src/index.ts");
    expect(withDetail).toContain("+1");
    expect(withDetail).toContain("-1");
    expect(withDetail).toContain('aria-expanded="false"');

    const withoutDetail = renderGroup({
      toolCallIds: ["w1"],
      toolCalls: {
        w1: {
          toolCallId: "w1",
          name: "web_search",
          status: "completed",
          rawInput: { query: "Astryx ChatToolCalls" },
          durationMs: 500,
        },
      },
      isLive: false,
    });
    expect(withoutDetail).toContain("web_search");
    expect(withoutDetail).toContain("Astryx ChatToolCalls");
    expect(withoutDetail).not.toContain("aria-expanded");
  });

  it("should preserve curved vertical branch connector classes and CSS rules for expanded tool-call groups", () => {
    const html = renderGroup({
      toolCallIds: ["c1", "c2"],
      toolCalls: {
        c1: { toolCallId: "c1", name: "edit", status: "completed" },
        c2: { toolCallId: "c2", name: "bash", status: "completed" },
      },
      isLive: false,
      defaultIsExpanded: true,
    });
    expect(html).toContain("sk-tool-call-group");

    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls > div[id] > div > div > *::after");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls > div[id] > div > div > *::before");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls > div[id] > div > div > *:last-child::after");
    expect(css).toContain("border-end-start-radius: var(--sk-connector-radius)");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls > [role=\"button\"][aria-controls] > span:last-child");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls .lucide-wrench");
    expect(css).toContain("max-width: 20ch");
    expect(css).toContain(".sk-tool-call-detail");
    expect(css).toContain(".sk-tool-call-group .astryx-chat-tool-calls div[id]:has(> .sk-tool-call-detail)::before");
    expect(css).toContain("width: calc(var(--sk-connector-indent) - var(--sk-connector-x) + var(--radius-element));");
  });

  it("should wrap ToolCallGroup in React.memo and defer CodeBlock detail rendering behind a lazy component", () => {
    expect((ToolCallGroup as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for("react.memo"));
    const source = fs.readFileSync(path.resolve(process.cwd(), "src/components/agent/tool-call-group.tsx"), "utf8");
    expect(source).toContain("ToolCallResultDetail");
  });
});

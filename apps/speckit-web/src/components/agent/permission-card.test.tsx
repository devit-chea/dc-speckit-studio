import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ResolvedPermissionStep } from "../../acp/conversation-blocks";
import type { TranscriptItem } from "../../acp/transcript";
import type { ToolCallFields } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import {
  PermissionCard,
  ResolvedPermission,
  resolvePermissionDecision,
  summarizePermissionRequest,
  type PermissionCardProps,
  type ResolvedPermissionProps,
} from "./permission-card";

function renderPermissionCard(props: PermissionCardProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <PermissionCard {...props} />
    </Theme>,
  );
}

function renderResolvedPermission(props: ResolvedPermissionProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ResolvedPermission {...props} />
    </Theme>,
  );
}

describe("summarizePermissionRequest", () => {
  it("should merge live transcript identity and diff previews while excluding post-execution stdout", () => {
    const requestCall: ToolCallFields = {
      toolCallId: "t-edit",
      title: "Update router config",
    };
    const transcriptCall: ToolCallFields = {
      toolCallId: "t-edit",
      name: "edit",
      kind: "edit",
      locations: [{ path: "/repo/src/router.ts" }],
      content: [
        {
          type: "diff",
          path: "/repo/src/router.ts",
          oldText: "const port = 3000;",
          newText: "const port = 4000;",
        },
        {
          type: "content",
          content: { type: "text", text: "Applied edit successfully." },
        },
      ],
      rawOutput: "Applied edit successfully.",
    };

    const summary = summarizePermissionRequest(requestCall, {
      transcriptCall,
      executionContext: { cwd: "/repo", sandboxMode: "shared" },
    });

    expect(summary.heading).toBe("Update router config");
    expect(summary.toolLabel).toBe("edit");
    expect(summary.target).toBe("src/router.ts");
    expect(summary.node).toBe("sandbox:shared");
    expect(summary.detail?.isDiff).toBe(true);
    expect(summary.detail?.code).toContain("const port = 4000;");
    expect(summary.detail?.code).not.toContain("Applied edit successfully.");
  });

  it("should omit post-execution shell output and avoid nested CodeBlocks for shell commands", () => {
    const longCommand =
      "ls -la /Users/thorn.chorn/.local/state/speckit-rest/groups/connect-agent-ts/.specify /Users/thorn.chorn/.local/state/speckit-rest/groups/connect-agent-ts/specs";
    const summary = summarizePermissionRequest(
      { toolCallId: "t-sh", title: longCommand, kind: "execute" },
      {
        transcriptCall: {
          toolCallId: "t-sh",
          name: "bash",
          kind: "execute",
          rawInput: { command: longCommand },
          content: [
            {
              type: "content",
              content: { type: "text", text: `$ ${longCommand}\nCommand exited with code 0.\ntotal 32` },
            },
          ],
          rawOutput: "total 32",
        },
      },
    );

    expect(summary.heading).toBe(longCommand);
    expect(summary.pendingHeading).toBe("Run command");
    expect(summary.toolLabel).toBe("bash");
    expect(summary.targetLabel).toBe("Command");
    expect(summary.target).toBe(longCommand);
    expect(summary.detail).toBeNull();
    expect(summary.hasInspectableDetail).toBe(true);
  });

  it("should keep short commands matching the heading non-collapsible when no extra detail exists", () => {
    const summary = summarizePermissionRequest({
      toolCallId: "t-short",
      title: "ls -la",
      name: "bash",
      kind: "execute",
      rawInput: { command: "ls -la" },
    });

    expect(summary.heading).toBe("ls -la");
    expect(summary.pendingHeading).toBe("Run command");
    expect(summary.target).toBe("ls -la");
    expect(summary.detail).toBeNull();
    expect(summary.hasInspectableDetail).toBe(false);
  });

  it("should preserve full multi-line shell commands as unwrapped target text without an inner CodeBlock", () => {
    const summary = summarizePermissionRequest({
      toolCallId: "t-sh2",
      name: "bash",
      kind: "execute",
      rawInput: { command: "pnpm typecheck\npnpm test" },
    });

    expect(summary.target).toBe("pnpm typecheck\npnpm test");
    expect(summary.detail).toBeNull();
    expect(summary.hasInspectableDetail).toBe(true);
  });
});

describe("resolvePermissionDecision", () => {
  const options = [
    { optionId: "once", name: "Allow once", kind: "allow_once" as const },
    { optionId: "always", name: "Always allow", kind: "allow_always" as const },
    { optionId: "deny", name: "Reject once", kind: "reject_once" as const },
  ];

  it("should classify allow options as allowed and reject or null resolutions as rejected", () => {
    expect(resolvePermissionDecision(options, { optionId: "once" })).toEqual({
      label: "Allow once",
      outcome: "allowed",
    });
    expect(resolvePermissionDecision(options, { optionId: "always" })).toEqual({
      label: "Always allow",
      outcome: "allowed",
    });
    expect(resolvePermissionDecision(options, { optionId: "deny" })).toEqual({
      label: "Reject once",
      outcome: "rejected",
    });
    expect(resolvePermissionDecision(options, { optionId: null })).toEqual({
      label: "Declined",
      outcome: "rejected",
    });
  });
});

describe("PermissionCard rendering", () => {
  it("should render a structured pending approval card without duplicating Decline when explicit reject options exist", () => {
    const item: Extract<TranscriptItem, { kind: "permission" }> = {
      kind: "permission",
      id: "p1",
      requestId: "req-1",
      toolCall: {
        toolCallId: "t-edit",
        title: "Write spec.md",
        name: "edit",
        kind: "edit",
        locations: [{ path: "/repo/specs/spec.md" }],
        content: [
          {
            type: "diff",
            path: "/repo/specs/spec.md",
            oldText: "draft",
            newText: "final",
          },
        ],
      },
      options: [
        { optionId: "allow", name: "Allow once", kind: "allow_once" },
        { optionId: "always", name: "Allow always", kind: "allow_always" },
        { optionId: "reject", name: "Reject", kind: "reject_once" },
      ],
      resolution: null,
    };

    const html = renderPermissionCard({
      item,
      executionContext: { cwd: "/repo" },
      isReadonly: false,
      onRespond: () => {},
    });

    expect(html).toContain('data-permission-state="pending"');
    expect(html).toContain("sk-permission-card");
    expect(html).not.toContain("sk-permission-target\"");
    expect(html).toContain("Write spec.md");
    expect(html).toContain("Approval required");
    expect(html).toContain("specs/spec.md");
    expect(html).toContain("Allow once");
    expect(html).toContain("Allow always");
    expect(html).toContain("Reject");
    expect(html).not.toContain("Decline");
  });

  it("should include a fallback Decline button when no explicit reject option is provided", () => {
    const item: Extract<TranscriptItem, { kind: "permission" }> = {
      kind: "permission",
      id: "p2",
      requestId: "req-2",
      toolCall: { toolCallId: "t-run", title: "Run build" },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      resolution: null,
    };

    const html = renderPermissionCard({
      item,
      isReadonly: false,
      onRespond: () => {},
    });

    expect(html).toContain("Run build");
    expect(html).toContain("The agent is asking for approval before running this action.");
    expect(html).toContain("Allow");
    expect(html).toContain("Decline");
  });

  it("should render a clean flat expanded body without inner target boxes or post-execution stdout", () => {
    const longCommand =
      "ls -la /Users/thorn.chorn/.local/state/speckit-rest/groups/connect-agent-ts/.specify /Users/thorn.chorn/specs";
    const resolved: ResolvedPermissionStep = {
      kind: "permission",
      id: "p3",
      requestId: "req-3",
      toolCall: {
        toolCallId: "t-sh",
        title: longCommand,
        name: "bash",
        rawInput: { command: longCommand },
      },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      resolution: { optionId: "allow" },
    };
    const transcriptToolCall: ToolCallFields = {
      toolCallId: "t-sh",
      name: "bash",
      rawInput: { command: longCommand },
      content: [{ type: "content", content: { type: "text", text: "Command exited with code 0.\ntotal 32" } }],
      rawOutput: "total 32",
    };

    const collapsed = renderResolvedPermission({ item: resolved, toolCallRecord: transcriptToolCall });
    expect(collapsed).toContain('data-resolved-permission="allowed"');
    expect(collapsed).toContain("sk-resolved-permission-card");
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).toContain("Allow");

    const expanded = renderResolvedPermission({
      item: resolved,
      toolCallRecord: transcriptToolCall,
      defaultIsOpen: true,
    });
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain("Command");
    expect(expanded).toContain(longCommand);
    expect(expanded).not.toContain("Command exited with code 0.");
    expect(expanded).not.toContain("sk-tool-call-detail");

    const minimalDeclined: ResolvedPermissionStep = {
      kind: "permission",
      id: "p4",
      requestId: "req-4",
      toolCall: { toolCallId: "t-bare", title: "Run deploy" },
      options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
      resolution: { optionId: null },
    };

    const staticHtml = renderResolvedPermission({ item: minimalDeclined });
    expect(staticHtml).toContain('data-resolved-permission="rejected"');
    expect(staticHtml).toContain("sk-resolved-permission-static-header");
    expect(staticHtml).not.toContain("aria-expanded");
    expect(staticHtml).toContain("Run deploy");
    expect(staticHtml).toContain("Declined");
  });
});

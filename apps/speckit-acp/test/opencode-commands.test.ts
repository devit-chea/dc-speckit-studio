import { agent, methods, PROTOCOL_VERSION, type AgentApp } from "@agentclientprotocol/sdk";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import {
  expandOpencodeCommandMarkdown,
  parseSlashCommand,
  resolveOpencodePromptText,
} from "../src/opencode-commands.js";
import type { GatewayEvent } from "../src/protocol.js";
import { AgentSession, type AgentConnector } from "../src/session.js";

const tempDirs: string[] = [];

function makeTempDir(prefix = "speckit-acp-opencode-cmd-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeTextFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("parseSlashCommand", () => {
  it("should return null for plain text prompts", () => {
    expect(parseSlashCommand("hello world")).toBeNull();
    expect(parseSlashCommand("   ")).toBeNull();
    expect(parseSlashCommand("/")).toBeNull();
  });

  it("should parse command name and multiline arguments", () => {
    expect(parseSlashCommand("/speckit.specify")).toEqual({ name: "speckit.specify", args: "" });
    expect(parseSlashCommand("  /speckit.specify   build voice\ndictation  ")).toEqual({
      name: "speckit.specify",
      args: "build voice\ndictation",
    });
  });
});

describe("expandOpencodeCommandMarkdown", () => {
  it("should strip frontmatter and substitute $ARGUMENTS", () => {
    const raw = `---
description: Specify a feature
handoffs:
  - label: Plan
    agent: speckit.plan
---

## User Input

\`\`\`text
$ARGUMENTS
\`\`\`
`;
    expect(expandOpencodeCommandMarkdown(raw, "voice dictation")).toBe(
      "## User Input\n\n```text\nvoice dictation\n```",
    );
  });

  it("should substitute positional arguments and append remainder to highest placeholder", () => {
    const raw = "Target: $1\nNotes: $2";
    expect(expandOpencodeCommandMarkdown(raw, '"src/a b.ts" fix streaming bug')).toBe(
      "Target: src/a b.ts\nNotes: fix streaming bug",
    );
  });

  it("should append args when template has no placeholders", () => {
    expect(expandOpencodeCommandMarkdown("Review the code carefully.", "focus on auth")).toBe(
      "Review the code carefully.\n\nfocus on auth",
    );
  });

  it("should guard against expanded templates starting with a slash", () => {
    expect(expandOpencodeCommandMarkdown("/something\n\n$ARGUMENTS", "test")).toBe(
      "Follow these instructions:\n\n/something\n\ntest",
    );
  });

  it("should return null for templates requiring server-side shell interpolation or frontmatter overrides", () => {
    expect(expandOpencodeCommandMarkdown("Run !`git status` first\n$ARGUMENTS", "hi")).toBeNull();
    expect(expandOpencodeCommandMarkdown("---\nagent: plan\n---\nDo $ARGUMENTS", "hi")).toBeNull();
    expect(expandOpencodeCommandMarkdown("---\nmodel: fast\n---\nDo $ARGUMENTS", "hi")).toBeNull();
    expect(expandOpencodeCommandMarkdown("---\nsubtask: true\n---\nDo $ARGUMENTS", "hi")).toBeNull();
  });
});

describe("resolveOpencodePromptText", () => {
  it("should rewrite dotted command to matching hyphenated skill advertised after compact", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    const result = resolveOpencodePromptText("/speckit.specify add voice dictation", {
      cwd,
      homeDir,
      advertisedCommands: ["speckit.specify", "init", "compact", "speckit-specify"],
    });
    expect(result).toEqual({
      wireText: "/speckit-specify add voice dictation",
      mode: "skill_alias",
      commandName: "speckit.specify",
      skillName: "speckit-specify",
    });
  });

  it("should rewrite dotted command to local disk skill even before available_commands_update arrives", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    writeTextFile(path.join(cwd, ".opencode", "commands", "speckit.plan.md"), "---\ndescription: plan\n---\nPlan $ARGUMENTS");
    writeTextFile(path.join(cwd, ".agents", "skills", "speckit-plan", "SKILL.md"), "---\nname: speckit-plan\n---\nPlan");

    const result = resolveOpencodePromptText("/speckit.plan architecture", {
      cwd,
      homeDir,
      advertisedCommands: [],
    });
    expect(result).toEqual({
      wireText: "/speckit-plan architecture",
      mode: "skill_alias",
      commandName: "speckit.plan",
      skillName: "speckit-plan",
    });
  });

  it("should not rewrite when the hyphenated candidate is itself an OpenCode command", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    writeTextFile(path.join(cwd, ".opencode", "commands", "speckit.plan.md"), "Dotted $ARGUMENTS");
    writeTextFile(path.join(cwd, ".opencode", "commands", "speckit-plan.md"), "Hyphen $ARGUMENTS");

    const result = resolveOpencodePromptText("/speckit.plan architecture", {
      cwd,
      homeDir,
      advertisedCommands: ["speckit.plan", "speckit-plan", "compact"],
    });
    expect(result.mode).toBe("command_expanded");
    expect(result.wireText).toBe("Dotted architecture");
  });

  it("should fall back to expanding .opencode/commands/<name>.md when no skill alias exists", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    writeTextFile(
      path.join(cwd, ".opencode", "commands", "review.md"),
      "---\ndescription: Code review\n---\nReview this:\n$ARGUMENTS",
    );

    const result = resolveOpencodePromptText("/review check streaming", {
      cwd,
      homeDir,
      advertisedCommands: ["review", "compact"],
    });
    expect(result).toEqual({
      wireText: "Review this:\ncheck streaming",
      mode: "command_expanded",
      commandName: "review",
    });
  });

  it("should leave skills, /compact, plain prompts, and unknown paths unchanged", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    const advertised = ["speckit.specify", "init", "compact", "speckit-specify"];

    expect(resolveOpencodePromptText("/speckit-specify hello", { cwd, homeDir, advertisedCommands: advertised })).toEqual({
      wireText: "/speckit-specify hello",
      mode: "unchanged",
    });
    expect(resolveOpencodePromptText("/compact", { cwd, homeDir, advertisedCommands: advertised })).toEqual({
      wireText: "/compact",
      mode: "unchanged",
    });
    expect(resolveOpencodePromptText("hello world", { cwd, homeDir, advertisedCommands: advertised })).toEqual({
      wireText: "hello world",
      mode: "unchanged",
    });
    expect(resolveOpencodePromptText("/Users/thorn/foo.ts explain this", { cwd, homeDir, advertisedCommands: advertised })).toEqual({
      wireText: "/Users/thorn/foo.ts explain this",
      mode: "unchanged",
    });
    expect(resolveOpencodePromptText("/../etc/passwd", { cwd, homeDir, advertisedCommands: advertised })).toEqual({
      wireText: "/../etc/passwd",
      mode: "unchanged",
    });
  });

  it("should flag built-in OpenCode commands as unrewritten_command and skip disk reads when sandboxed", () => {
    const cwd = makeTempDir();
    const homeDir = makeTempDir();
    writeTextFile(path.join(cwd, ".opencode", "commands", "review.md"), "Host file $ARGUMENTS");

    expect(
      resolveOpencodePromptText("/init", {
        cwd,
        homeDir,
        advertisedCommands: ["init", "compact", "speckit-specify"],
      }),
    ).toEqual({
      wireText: "/init",
      mode: "unrewritten_command",
      commandName: "init",
    });

    // Sandboxed session relies on advertisedCommands and does not read host disk.
    expect(
      resolveOpencodePromptText("/review check", {
        cwd,
        homeDir,
        advertisedCommands: ["review", "compact"],
        isSandboxed: true,
      }),
    ).toEqual({
      wireText: "/review check",
      mode: "unrewritten_command",
      commandName: "review",
    });
    expect(
      resolveOpencodePromptText("/speckit.specify sandboxed", {
        cwd,
        homeDir,
        advertisedCommands: ["speckit.specify", "compact", "speckit-specify"],
        isSandboxed: true,
      }),
    ).toEqual({
      wireText: "/speckit-specify sandboxed",
      mode: "skill_alias",
      commandName: "speckit.specify",
      skillName: "speckit-specify",
    });
  });
});

interface MockOpencodeAgentOptions {
  availableCommands?: Array<{ name: string; description: string }>;
  emptyEndTurnFor?: ReadonlySet<string>;
}

function createMockAgent(
  receivedPrompts: string[],
  options: MockOpencodeAgentOptions = {},
): AgentApp {
  return agent({ name: "mock-opencode" })
    .onRequest(methods.agent.initialize, async () => ({
      protocolVersion: PROTOCOL_VERSION,
      agentCapabilities: { loadSession: true, promptCapabilities: { image: true } },
      agentInfo: { name: "opencode", version: "2.4.4" },
    }))
    .onRequest(methods.agent.session.new, async (ctx) => {
      const sessionId = "ses_mock_opencode";
      if (options.availableCommands) {
        queueMicrotask(() => {
          void ctx.client.notify(methods.client.session.update, {
            sessionId,
            update: {
              sessionUpdate: "available_commands_update",
              availableCommands: options.availableCommands!,
            },
          });
        });
      }
      return { sessionId };
    })
    .onRequest(methods.agent.session.prompt, async (ctx) => {
      const text = ctx.params.prompt
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      receivedPrompts.push(text);
      if (options.emptyEndTurnFor?.has(text.trim())) {
        return { stopReason: "end_turn" as const };
      }
      await ctx.client.notify(methods.client.session.update, {
        sessionId: ctx.params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: `streamed:${text}` },
        },
      });
      return { stopReason: "end_turn" as const };
    });
}

describe("AgentSession OpenCode slash-command streaming workaround", () => {
  const OPENCODE_SPEC: AgentSpec = {
    id: "opencode",
    label: "opencode",
    description: "",
    command: "opencode",
    args: ["acp"],
  };
  const CLAUDE_SPEC: AgentSpec = {
    id: "claude",
    label: "Claude Code",
    description: "",
    command: "claude-agent-acp",
    args: [],
  };

  it("should rewrite /speckit.specify to /speckit-specify on the wire while keeping original text in turn_started", async () => {
    const cwd = makeTempDir();
    const received: string[] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createMockAgent(received, {
        availableCommands: [
          { name: "speckit.specify", description: "Specify command" },
          { name: "compact", description: "Compact" },
          { name: "speckit-specify", description: "Specify skill" },
        ],
      }),
      dispose: () => {},
    });

    const session = new AgentSession({
      spec: OPENCODE_SPEC,
      projectId: "demo",
      cwd,
      mcpServers: [],
      connector,
    });
    await session.start();
    // Wait a tick for available_commands_update notification.
    await new Promise((r) => setTimeout(r, 10));

    await session.prompt("/speckit.specify build voice dictation");

    expect(received).toEqual(["/speckit-specify build voice dictation"]);
    const events = session.eventsAfter(0);
    const turnStarted = events.find((e): e is Extract<GatewayEvent, { type: "turn_started" }> => e.type === "turn_started");
    expect(turnStarted?.text).toBe("/speckit.specify build voice dictation");
    const agentChunk = events.find(
      (e) => e.type === "update" && e.update.sessionUpdate === "agent_message_chunk",
    );
    expect(agentChunk).toBeDefined();
    session.close();
  });

  it("should expand .opencode/commands markdown on the wire when no skill alias exists", async () => {
    const cwd = makeTempDir();
    writeTextFile(
      path.join(cwd, ".opencode", "commands", "custom.md"),
      "---\ndescription: Custom command\n---\nPlease inspect $ARGUMENTS carefully.",
    );
    const received: string[] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createMockAgent(received, {
        availableCommands: [
          { name: "custom", description: "Custom command" },
          { name: "compact", description: "Compact" },
        ],
      }),
      dispose: () => {},
    });

    const session = new AgentSession({
      spec: OPENCODE_SPEC,
      projectId: "demo",
      cwd,
      mcpServers: [],
      connector,
    });
    await session.start();
    await new Promise((r) => setTimeout(r, 10));

    await session.prompt("/custom the acp stream");

    expect(received).toEqual(["Please inspect the acp stream carefully."]);
    const turnStarted = session
      .eventsAfter(0)
      .find((e): e is Extract<GatewayEvent, { type: "turn_started" }> => e.type === "turn_started");
    expect(turnStarted?.text).toBe("/custom the acp stream");
    session.close();
  });

  it("should emit a warning notice if an unrewritten OpenCode command returns empty end_turn", async () => {
    const cwd = makeTempDir();
    const received: string[] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createMockAgent(received, {
        availableCommands: [
          { name: "init", description: "Init AGENTS.md" },
          { name: "compact", description: "Compact" },
        ],
        emptyEndTurnFor: new Set(["/init"]),
      }),
      dispose: () => {},
    });

    const session = new AgentSession({
      spec: OPENCODE_SPEC,
      projectId: "demo",
      cwd,
      mcpServers: [],
      connector,
    });
    await session.start();
    await new Promise((r) => setTimeout(r, 10));

    await session.prompt("/init");

    const notice = session
      .eventsAfter(0)
      .find((e): e is Extract<GatewayEvent, { type: "notice" }> => e.type === "notice");
    expect(notice).toBeDefined();
    expect(notice?.level).toBe("warning");
    expect(notice?.message).toContain("/init");
    session.close();
  });

  it("should not emit a warning notice when an unrewritten OpenCode command streams output normally", async () => {
    const cwd = makeTempDir();
    const received: string[] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createMockAgent(received, {
        availableCommands: [
          { name: "init", description: "Init AGENTS.md" },
          { name: "compact", description: "Compact" },
        ],
      }),
      dispose: () => {},
    });

    const session = new AgentSession({
      spec: OPENCODE_SPEC,
      projectId: "demo",
      cwd,
      mcpServers: [],
      connector,
    });
    await session.start();
    await new Promise((r) => setTimeout(r, 10));

    await session.prompt("/init");

    const notice = session.eventsAfter(0).find((e) => e.type === "notice");
    expect(notice).toBeUndefined();
    session.close();
  });

  it("should never rewrite slash commands for non-opencode harnesses", async () => {
    const cwd = makeTempDir();
    const received: string[] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: createMockAgent(received, {
        availableCommands: [
          { name: "speckit.specify", description: "Specify command" },
          { name: "compact", description: "Compact" },
          { name: "speckit-specify", description: "Specify skill" },
        ],
      }),
      dispose: () => {},
    });

    const session = new AgentSession({
      spec: CLAUDE_SPEC,
      projectId: "demo",
      cwd,
      mcpServers: [],
      connector,
    });
    await session.start();
    await new Promise((r) => setTimeout(r, 10));

    await session.prompt("/speckit.specify keep verbatim");

    expect(received).toEqual(["/speckit.specify keep verbatim"]);
    session.close();
  });
});

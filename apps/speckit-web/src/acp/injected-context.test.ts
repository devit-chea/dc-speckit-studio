import { describe, expect, it } from "vitest";
import { parseInjectedContext, wrapInjectedContext } from "./injected-context";

const SAMPLE_ERD_CONTENT = [
  '[ERD Context Scope: Diagram "Overview" (9 tables) | Project: house-membership | Conversation: conv_c2ca21a99e9a | Revision: 5]',
  "Before proposing schema edits, read MCP skill resources skill://erd-schema-designer/SKILL.md and skill://erd-schema-designer/references/operations-schema.md for the exact SchemaMutationOp format and validation rules.",
  "Use MCP tools (erd_get_summary, erd_search_schema, erd_get_table_neighborhood, erd_list_diagnostics, erd_propose_changes) or read catalog-summary.json & domains/*.json.",
  'Never edit schema directly; submit schema edits via erd_propose_changes (pass projectId="house-membership" and conversationId="conv_c2ca21a99e9a") or an ```erd-proposal JSON block. Cite tables as [[table:name]].',
].join("\n");

describe("injected-context", () => {
  it("should round-trip wrapped context blocks with escaped quotes and clean user text", () => {
    const wire = wrapInjectedContext(
      {
        label: "ERD Context",
        summary: 'Diagram "Overview" (9 tables) · Rev 5',
        content: SAMPLE_ERD_CONTENT,
      },
      "yes",
    );

    expect(wire).toContain('<studio-context label="ERD Context" summary="Diagram &quot;Overview&quot; (9 tables) · Rev 5">');
    expect(wire).toContain("</studio-context>\n\nyes");

    const parsed = parseInjectedContext(wire);
    expect(parsed.userText).toBe("yes");
    expect(parsed.contexts).toEqual([
      {
        label: "ERD Context",
        summary: 'Diagram "Overview" (9 tables) · Rev 5',
        content: SAMPLE_ERD_CONTENT,
      },
    ]);
  });

  it("should parse multiple leading studio-context blocks and preserve user code indentation", () => {
    const wire = wrapInjectedContext(
      [
        { label: "ERD Context", summary: "Table users · Rev 2", content: "First context block" },
        { label: "Skill Rules", content: "Second context block" },
      ],
      "    SELECT id FROM users;",
    );

    const parsed = parseInjectedContext(wire);
    expect(parsed.contexts).toEqual([
      { label: "ERD Context", summary: "Table users · Rev 2", content: "First context block" },
      { label: "Skill Rules", content: "Second context block" },
    ]);
    expect(parsed.userText).toBe("    SELECT id FROM users;");
  });

  it("should handle image-only messages with empty userText", () => {
    const wire = wrapInjectedContext(
      { label: "ERD Context", summary: "Project (9 tables) · Rev 5", content: SAMPLE_ERD_CONTENT },
      "",
    );

    const parsed = parseInjectedContext(wire);
    expect(parsed.contexts).toHaveLength(1);
    expect(parsed.userText).toBe("");
  });

  it("should safely escape and restore literal closing tags inside injected content", () => {
    const wire = wrapInjectedContext(
      { label: "Rules", content: "Do not emit </studio-context> tags." },
      "hello",
    );

    const parsed = parseInjectedContext(wire);
    expect(parsed.contexts).toEqual([{ label: "Rules", content: "Do not emit </studio-context> tags." }]);
    expect(parsed.userText).toBe("hello");
  });

  it("should parse legacy unwrapped ERD Context Scope preambles from historical sessions", () => {
    const legacy = `${SAMPLE_ERD_CONTENT}\n\nyes`;

    const parsed = parseInjectedContext(legacy);
    expect(parsed.userText).toBe("yes");
    expect(parsed.contexts).toEqual([
      {
        label: "ERD Context",
        summary: 'Diagram "Overview" (9 tables) · Rev 5',
        content: SAMPLE_ERD_CONTENT,
      },
    ]);
  });

  it("should leave plain user messages and casual bracket mentions untouched", () => {
    expect(parseInjectedContext("Add an index on users.email")).toEqual({
      contexts: [],
      userText: "Add an index on users.email",
    });

    const casual = "[ERD Context Scope: notes]\n\nJust talking about this syntax";
    expect(parseInjectedContext(casual)).toEqual({
      contexts: [],
      userText: casual,
    });
  });

  it("should return original userText when given empty context content", () => {
    expect(wrapInjectedContext({ label: "Empty", content: "   " }, "hello")).toBe("hello");
  });

  it("should strip speckit_orchestration_instructions envelopes from replayed prompts", () => {
    const inner = wrapInjectedContext(
      { label: "ERD Context", summary: "Overview", content: SAMPLE_ERD_CONTENT },
      "spawn a subagent to check tests",
    );
    const wrapped = [
      "<speckit_orchestration_instructions>",
      "## Spec Kit Studio orchestration",
      "- Use native subagents for same-harness work.",
      "</speckit_orchestration_instructions>",
      "",
      "<user_request>",
      inner,
      "</user_request>",
    ].join("\n");

    const parsed = parseInjectedContext(wrapped);
    expect(parsed.userText).toBe("spawn a subagent to check tests");
    expect(parsed.contexts).toEqual([
      { label: "ERD Context", summary: "Overview", content: SAMPLE_ERD_CONTENT },
    ]);
  });
});

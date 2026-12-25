import { Theme } from "@astryxdesign/core/theme";
import { BrowserErdClient, type CanonicalSchemaDocument, type ChangeProposalDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdAgentPanel, extractFencedProposals, isAwaitingErdConversationLoad } from "../erd-agent-panel";
import { ErdProposalReview } from "../erd-proposal-review";

const now = "2026-12-06T00:00:00.000Z";

const SCHEMA: CanonicalSchemaDocument = {
  schemaVersion: 1,
  projectId: "demo",
  revision: 2,
  namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
  domains: [],
  enums: [],
  tables: [
    {
      id: "t_users",
      namespaceId: "ns_default",
      domainId: null,
      name: "users",
      note: "",
      tags: [],
      columns: [],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
  ],
  relationships: [],
  createdAt: now,
  updatedAt: now,
};

describe("ErdAgentPanel helpers & ErdProposalReview — US4", () => {
  it("should parse valid fenced erd-proposal JSON blocks and report malformed blocks cleanly", () => {
    const md = [
      "Here is a proposal for [[table:users]]:",
      "```erd-proposal",
      JSON.stringify({
        title: "Add profiles",
        rationale: "Stores user profiles",
        operations: [{ op: "create_table", name: "profiles" }],
      }),
      "```",
    ].join("\n");

    const parsed = extractFencedProposals(md);
    expect(parsed.parseError).toBeNull();
    expect(parsed.proposals).toHaveLength(1);
    expect(parsed.proposals[0]!.title).toBe("Add profiles");

    const bad = extractFencedProposals("```erd-proposal\n{not-json}\n```");
    expect(bad.parseError).toContain("Malformed erd-proposal JSON");
  });

  it("should render human-reviewable Change Proposal diff with validation status and Approve button", () => {
    const prop: ChangeProposalDocument = {
      id: "prop_1",
      projectId: "demo",
      sessionId: null,
      source: "mcp_agent",
      title: "Add refunds table",
      rationale: "Tracks customer refunds",
      status: "pending",
      baseRevision: 2,
      operations: [{ op: "create_table", name: "refunds", columns: [{ name: "id", dataType: "uuid", isPrimaryKey: true }] }],
      validation: { isValid: true, errors: [], warnings: [] },
      blastRadius: {
        affectedTables: [],
        affectedRelationships: [],
        affectedIndexes: [],
        affectedSubDiagrams: [],
        destructiveCount: 0,
      },
      appliedRevision: null,
      createdAt: now,
      updatedAt: now,
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdProposalReview proposals={[prop]} isReadonly={false} onApply={vi.fn()} onReject={vi.fn()} />
      </Theme>,
    );

    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("Add refunds table");
    expect(text).toContain("Approve &amp; Apply (1/1)");
  });

  it("should render Studio AgentComposer, conversation switcher, New Chat button, and ERD scope selector in ErdAgentPanel", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    try {
      const fakeErdClient = new BrowserErdClient({
        baseUrl: "http://127.0.0.1:8768",
        apiKey: "test",
        fetch: vi.fn(async () => new Response(JSON.stringify({ ok: true, conversations: [] }), { status: 200 })),
      });

      const html = renderToStaticMarkup(
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <ErdAgentPanel
            client={fakeErdClient}
            gateway={null}
            projectId="demo"
            schema={SCHEMA}
            activeDiagram={null}
            selectedTableId="t_users"
            proposals={[]}
            isReadonly={false}
            onProposalsChanged={vi.fn(async () => {})}
            onApplyProposal={vi.fn(async () => {})}
            onRejectProposal={vi.fn(async () => {})}
          />
        </Theme>,
      );

      expect(html).not.toContain("Ask the schema agent");
      expect(html).not.toContain("Send Prompt");
      expect(html).toContain(">Conversation</label>");
      expect(html).toContain('aria-label="New conversation"');
      expect(html).toContain("Selected Table");
      expect(html).toContain("Sub-Diagram");
      expect(html).toContain("Project Summary");
      expect(html).toContain("Starters");
      expect(html).toContain("astryx-chat-send-button");
      expect(html).toContain('aria-label="Agent options"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("should show centered loading spinner on fresh page load instead of flashing the agent landing page", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    try {
      const fakeErdClient = new BrowserErdClient({
        baseUrl: "http://127.0.0.1:8768",
        apiKey: "test",
        fetch: vi.fn(async () => new Response(JSON.stringify({ ok: true, conversations: [] }), { status: 200 })),
      });

      const html = renderToStaticMarkup(
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <ErdAgentPanel
            client={fakeErdClient}
            gateway={null}
            projectId="connect-agent"
            projectName="Connect Agent"
            schema={SCHEMA}
            activeDiagram={null}
            selectedTableId="t_users"
            proposals={[]}
            requestedConversationId="conv_1"
            layout="center"
            chatWidth="default"
            isReadonly={false}
            onToggleLayout={vi.fn()}
            onProposalsChanged={vi.fn(async () => {})}
            onApplyProposal={vi.fn(async () => {})}
            onRejectProposal={vi.fn(async () => {})}
          />
        </Theme>,
      );

      expect(html).toContain("Loading conversation…");
      expect(html).not.toContain("What are we designing in Connect Agent?");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("should render center-body Agent landing immediately when explicitly starting a new conversation", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    try {
      const fakeErdClient = new BrowserErdClient({
        baseUrl: "http://127.0.0.1:8768",
        apiKey: "test",
        fetch: vi.fn(async () => new Response(JSON.stringify({ ok: true, conversations: [] }), { status: 200 })),
      });

      const html = renderToStaticMarkup(
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <ErdAgentPanel
            client={fakeErdClient}
            gateway={null}
            projectId="connect-agent"
            projectName="Connect Agent"
            schema={SCHEMA}
            activeDiagram={null}
            selectedTableId="t_users"
            proposals={[]}
            requestedConversationId="new"
            layout="center"
            chatWidth="default"
            isReadonly={false}
            onToggleLayout={vi.fn()}
            onProposalsChanged={vi.fn(async () => {})}
            onApplyProposal={vi.fn(async () => {})}
            onRejectProposal={vi.fn(async () => {})}
          />
        </Theme>,
      );

      expect(html).toContain("What are we designing in Connect Agent?");
      expect(html).toContain("Design New Domain");
      expect(html).toContain('aria-label="Dock AI Agent in right sidebar"');
      expect(html).toContain("astryx-chat-send-button");
      expect(html).toContain('aria-label="Agent options"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("should keep loading state through conversation list load, gateway session handoff, and history replay", () => {
    expect(
      isAwaitingErdConversationLoad({
        requestedConversationId: "conv_1",
        isLoadingConversations: true,
        isRestoringHarness: false,
        isLoadingHistory: false,
        hasGateway: true,
        targetGatewaySessionId: null,
        activeGatewaySessionId: null,
      }),
    ).toBe(true);

    expect(
      isAwaitingErdConversationLoad({
        requestedConversationId: "conv_1",
        isLoadingConversations: false,
        isRestoringHarness: false,
        isLoadingHistory: false,
        hasGateway: true,
        targetGatewaySessionId: "gw_1",
        activeGatewaySessionId: null,
      }),
    ).toBe(true);

    expect(
      isAwaitingErdConversationLoad({
        requestedConversationId: "new",
        isLoadingConversations: true,
        isRestoringHarness: false,
        isLoadingHistory: false,
        hasGateway: true,
        targetGatewaySessionId: null,
        activeGatewaySessionId: null,
      }),
    ).toBe(false);

    expect(
      isAwaitingErdConversationLoad({
        requestedConversationId: undefined,
        isLoadingConversations: false,
        isRestoringHarness: false,
        isLoadingHistory: false,
        hasGateway: true,
        targetGatewaySessionId: null,
        activeGatewaySessionId: null,
      }),
    ).toBe(false);
  });

  it("should render pending proposals inside AgentComposer's ChatComposerDrawer instead of above ChatLayout", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    try {
      const fakeErdClient = new BrowserErdClient({
        baseUrl: "http://127.0.0.1:8768",
        apiKey: "test",
        fetch: vi.fn(async () => new Response(JSON.stringify({ ok: true, conversations: [] }), { status: 200 })),
      });
      const pendingProp: ChangeProposalDocument = {
        id: "prop_desc",
        projectId: "demo",
        sessionId: null,
        source: "mcp_agent",
        title: "Add description column to group_roles",
        rationale: "Lets admins record why a role was granted to a group.",
        status: "pending",
        baseRevision: 2,
        operations: [
          {
            op: "add_column",
            tableId: "tbl_group_roles",
            column: { name: "description", dataType: "text", isNullable: true },
          },
        ],
        validation: { isValid: true, errors: [], warnings: [] },
        blastRadius: {
          affectedTables: [{ id: "tbl_group_roles", name: "group_roles" }],
          affectedRelationships: [],
          affectedIndexes: [],
          affectedSubDiagrams: [],
          destructiveCount: 0,
        },
        appliedRevision: null,
        createdAt: now,
        updatedAt: now,
      };

      const html = renderToStaticMarkup(
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <ErdAgentPanel
            client={fakeErdClient}
            gateway={null}
            projectId="demo"
            schema={SCHEMA}
            activeDiagram={null}
            selectedTableId="t_users"
            proposals={[pendingProp]}
            requestedConversationId="new"
            layout="center"
            isReadonly={false}
            onProposalsChanged={vi.fn(async () => {})}
            onApplyProposal={vi.fn(async () => {})}
            onRejectProposal={vi.fn(async () => {})}
          />
        </Theme>,
      );

      expect(html).toContain("astryx-chat-composer-drawer");
      expect(html).toContain("Add description column to group_roles");
      expect(html).toContain("Approve &amp; Apply (1/1)");
      expect(html).toContain("Reject");
      expect(html).toContain("Pending change proposal");

      // Drawer must appear inside ChatComposer (after ChatLayout begins, before ChatComposer send button)
      const composerIdx = html.indexOf("astryx-chat-composer ");
      const drawerIdx = html.indexOf("astryx-chat-composer-drawer");
      const sendIdx = html.indexOf("astryx-chat-send-button");
      expect(drawerIdx).toBeGreaterThan(-1);
      expect(sendIdx).toBeGreaterThan(drawerIdx);
      if (composerIdx !== -1) {
        expect(drawerIdx).toBeGreaterThan(composerIdx);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

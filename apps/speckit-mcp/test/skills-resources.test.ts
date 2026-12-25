import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ErdClient, SpecKitRestClient } from "@speckit-studio/client";
import { buildErdApp, type ErdApp } from "speckit-erd";
import { buildApp, loadConfig } from "speckit-rest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ERD_OPERATIONS_REF_URI, ERD_SKILL_URI, SCHEMA_MUTATION_OP_NAMES } from "../src/erd-tools.js";
import { createMcpServer } from "../src/server.js";
import { AGENT_SKILLS_SPEC_URL, SKILL_INDEX_URI, loadAgentSkills } from "../src/skills.js";

const TOKEN = "s".repeat(48);

let erdApp: ErdApp;
let erdBaseUrl: string;

async function connectMcp(opts: { readonly?: boolean; skillsDir?: string } = {}) {
  const restClient = new SpecKitRestClient({ baseUrl: "http://127.0.0.1:1", apiKey: TOKEN });
  const erdClient = new ErdClient({ baseUrl: erdBaseUrl, apiKey: TOKEN });
  const mcpServer = createMcpServer({
    client: restClient,
    erdClient,
    readonly: opts.readonly,
    skillsDir: opts.skillsDir,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: "test-host", version: "1.0.0" });
  await Promise.all([mcpServer.connect(serverTransport), mcpClient.connect(clientTransport)]);
  return {
    mcpClient,
    close: async () => {
      await mcpClient.close();
      await mcpServer.close();
    },
  };
}

function parseToolJson(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as { type: string; text: string }[];
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

describe("Agent Skills exposed as MCP Resources in speckit-mcp", () => {
  beforeAll(async () => {
    erdApp = await buildErdApp({ stateDir: null, apiKey: TOKEN, port: 0 });
    await erdApp.listen(0, "127.0.0.1");
    erdBaseUrl = await erdApp.getUrl();
  });

  afterAll(async () => {
    await erdApp?.close();
  });

  it("should advertise bundled ERD Agent Skill via server instructions, resources/list, and resources/templates/list", async () => {
    const { mcpClient, close } = await connectMcp();
    try {
      const instructions = mcpClient.getInstructions();
      expect(instructions).toBeDefined();
      expect(instructions).toContain(SKILL_INDEX_URI);
      expect(instructions).toContain(ERD_SKILL_URI);

      const { resources } = await mcpClient.listResources();
      const uris = resources.map((r) => r.uri);
      expect(new Set(uris).size).toBe(uris.length);
      expect(uris).toContain(SKILL_INDEX_URI);
      expect(uris).toContain(ERD_SKILL_URI);
      expect(uris).toContain(ERD_OPERATIONS_REF_URI);
      expect(uris).toContain("skill://erd-schema-designer/references/diagnostics-and-validation.md");
      expect(uris).toContain("skill://erd-schema-designer/references/examples.md");

      const skillEntry = resources.find((r) => r.uri === ERD_SKILL_URI);
      expect(skillEntry?.mimeType).toBe("text/markdown");
      expect(skillEntry?.description).toContain("Use when");

      const { resourceTemplates } = await mcpClient.listResourceTemplates();
      expect(resourceTemplates.some((t) => t.uriTemplate === "skill://{skill}/{+path}")).toBe(true);
    } finally {
      await close();
    }
  });

  it("should serve skill://index.json, SKILL.md, and references/* with valid Agent Skills metadata and full op coverage", async () => {
    const { mcpClient, close } = await connectMcp();
    try {
      const indexRes = await mcpClient.readResource({ uri: SKILL_INDEX_URI });
      const indexDoc = JSON.parse((indexRes.contents[0] as { text: string }).text) as {
        spec: string;
        skills: Array<{
          name: string;
          description: string;
          uri: string;
          allowedTools: string[];
          resources: Array<{ path: string; uri: string; mimeType: string }>;
        }>;
      };
      expect(indexDoc.spec).toBe(AGENT_SKILLS_SPEC_URL);
      const erdSkill = indexDoc.skills.find((s) => s.name === "erd-schema-designer");
      expect(erdSkill).toBeDefined();
      expect(erdSkill!.uri).toBe(ERD_SKILL_URI);

      // Every allowed-tool in SKILL.md must be an actual registered MCP tool
      const { tools } = await mcpClient.listTools();
      const toolNames = new Set(tools.map((t) => t.name));
      for (const allowedTool of erdSkill!.allowedTools) {
        expect(toolNames.has(allowedTool)).toBe(true);
      }

      // erd_propose_changes tool schema must expose op enum and point to the skill resources
      const proposeTool = tools.find((t) => t.name === "erd_propose_changes");
      expect(proposeTool?.description).toContain(ERD_SKILL_URI);
      expect(proposeTool?.description).toContain(ERD_OPERATIONS_REF_URI);
      const opProps = (
        proposeTool?.inputSchema as {
          properties?: { operations?: { items?: { properties?: { op?: { enum?: string[] } } } } };
        }
      ).properties?.operations?.items?.properties?.op?.enum;
      expect(opProps).toEqual([...SCHEMA_MUTATION_OP_NAMES]);

      // Read SKILL.md and references/operations-schema.md
      const skillMd = (await mcpClient.readResource({ uri: ERD_SKILL_URI })).contents[0] as { text: string; mimeType?: string };
      expect(skillMd.mimeType).toBe("text/markdown");
      expect(skillMd.text).toContain("name: erd-schema-designer");

      const opsRef = (await mcpClient.readResource({ uri: ERD_OPERATIONS_REF_URI })).contents[0] as { text: string };
      for (const opName of SCHEMA_MUTATION_OP_NAMES) {
        expect(opsRef.text).toContain(`\`${opName}\``);
      }
    } finally {
      await close();
    }
  });

  it("should validate the greenfield JSON example in references/examples.md with 0 errors and 0 warnings", async () => {
    const erdClient = new ErdClient({ baseUrl: erdBaseUrl, apiKey: TOKEN });
    const created = await erdClient.createErdProject({ id: "identity-core", name: "Identity Core" });
    expect(created.project.id).toBe("identity-core");

    const { mcpClient, close } = await connectMcp();
    try {
      const examplesRes = await mcpClient.readResource({ uri: "skill://erd-schema-designer/references/examples.md" });
      const md = (examplesRes.contents[0] as { text: string }).text;
      const firstJsonMatch = /```json\s*\n([\s\S]*?)```/.exec(md);
      expect(firstJsonMatch).not.toBeNull();

      const examplePayload = JSON.parse(firstJsonMatch![1]!) as {
        projectId: string;
        title: string;
        rationale: string;
        operations: Record<string, unknown>[];
      };

      const staged = parseToolJson(
        await mcpClient.callTool({
          name: "erd_propose_changes",
          arguments: {
            projectId: examplePayload.projectId,
            title: examplePayload.title,
            rationale: examplePayload.rationale,
            operations: examplePayload.operations,
          },
        }),
      );
      const proposal = staged.proposal as {
        status: string;
        validation: { isValid: boolean; errors: unknown[]; warnings: unknown[] };
      };
      expect(proposal.status).toBe("pending");
      expect(proposal.validation.isValid).toBe(true);
      expect(proposal.validation.errors).toHaveLength(0);
      expect(proposal.validation.warnings).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it("should reject unknown skills, missing files, path traversal attempts, and invalid frontmatter", async () => {
    const { mcpClient, close } = await connectMcp();
    try {
      await expect(mcpClient.readResource({ uri: "skill://no-such-skill/references/foo.md" })).rejects.toThrow();
      await expect(mcpClient.readResource({ uri: "skill://erd-schema-designer/references/missing.md" })).rejects.toThrow();
      await expect(mcpClient.readResource({ uri: "skill://erd-schema-designer/%2e%2e/package.json" })).rejects.toThrow();

      // Unknown op should fail MCP input validation cleanly before hitting speckit-erd
      const badOp = await mcpClient.callTool({
        name: "erd_propose_changes",
        arguments: {
          projectId: "identity-core",
          title: "Bad op probe",
          operations: [{ op: "add_table", name: "wrong" }],
        },
      });
      expect(badOp.isError).toBe(true);
    } finally {
      await close();
    }

    // Invalid frontmatter (name mismatch with directory) must fail fast at load time
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "speckit-bad-skill-"));
    try {
      const badSkillDir = path.join(tmpDir, "wrong-dir");
      fs.mkdirSync(badSkillDir, { recursive: true });
      fs.writeFileSync(
        path.join(badSkillDir, "SKILL.md"),
        "---\nname: other-name\ndescription: Mismatched skill name.\n---\n# Body\n",
      );
      expect(() => loadAgentSkills(tmpDir)).toThrow(/must match directory name/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("should expose project-group-workspace in skill://index.json, group tool descriptions, and match speckit-rest static skill files byte-for-byte", async () => {
    const GROUP_SKILL_URI = "skill://project-group-workspace/SKILL.md";
    const GROUP_PLAYBOOK_URI = "skill://project-group-workspace/references/symlink-playbook.md";

    const { mcpClient, close } = await connectMcp();
    const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-skill-parity-")));
    const restApp = await buildApp({
      config: loadConfig({}, { roots: [], stateDir: path.join(tmpDir, "state"), port: 0 }),
      apiKeys: TOKEN,
      specifyVersion: "1.4.6",
    });

    try {
      const instructions = mcpClient.getInstructions();
      expect(instructions).toContain(GROUP_SKILL_URI);

      const { resources } = await mcpClient.listResources();
      const uris = resources.map((r) => r.uri);
      expect(uris).toContain(GROUP_SKILL_URI);
      expect(uris).toContain(GROUP_PLAYBOOK_URI);

      const indexRes = await mcpClient.readResource({ uri: SKILL_INDEX_URI });
      const indexDoc = JSON.parse((indexRes.contents[0] as { text: string }).text) as {
        skills: Array<{ name: string; uri: string; resources: Array<{ path: string; uri: string }> }>;
      };
      const groupSkill = indexDoc.skills.find((s) => s.name === "project-group-workspace");
      expect(groupSkill).toBeDefined();
      expect(groupSkill!.uri).toBe(GROUP_SKILL_URI);
      expect(groupSkill!.resources.map((r) => r.path)).toEqual(
        expect.arrayContaining(["SKILL.md", "references/symlink-playbook.md"]),
      );

      const { tools } = await mcpClient.listTools();
      expect(tools.find((t) => t.name === "speckit_list_groups")?.description).toContain(GROUP_SKILL_URI);
      expect(tools.find((t) => t.name === "speckit_get_group")?.description).toContain(GROUP_SKILL_URI);

      const mcpSkillMd = (
        (await mcpClient.readResource({ uri: GROUP_SKILL_URI })).contents[0] as { text: string }
      ).text;
      const mcpPlaybookMd = (
        (await mcpClient.readResource({ uri: GROUP_PLAYBOOK_URI })).contents[0] as { text: string }
      ).text;

      // Create a group in speckit-rest and verify byte-for-byte parity with MCP resources
      const created = await restApp.inject({
        method: "POST",
        url: "/v1/groups",
        headers: { authorization: `Bearer ${TOKEN}`, host: "localhost" },
        payload: { name: "Parity Group", id: "parity-group" },
      });
      expect(created.statusCode).toBe(201);
      const groupPath = (created.json() as { group: { path: string } }).group.path;

      const diskSkillMd = fs.readFileSync(
        path.join(groupPath, ".agents/skills/project-group-workspace/SKILL.md"),
        "utf8",
      );
      const diskPlaybookMd = fs.readFileSync(
        path.join(groupPath, ".agents/skills/project-group-workspace/references/symlink-playbook.md"),
        "utf8",
      );
      expect(mcpSkillMd).toBe(diskSkillMd);
      expect(mcpPlaybookMd).toBe(diskPlaybookMd);
    } finally {
      await restApp.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      await close();
    }
  });
});

import { describe, expect, it, vi } from "vitest";
import { RestProjectResolver } from "../src/projects.js";

describe("ACP RestProjectResolver ERD Workspace Support — US4", () => {
  it("should resolve isolated erd:<projectId> workspaces with kind='erd' and agent-workspace cwd", async () => {
    const mockFetch = vi.fn<typeof fetch>(async (url) => {
      expect(String(url)).toContain("includeErd=true");
      return new Response(
        JSON.stringify({
          ok: true,
          projects: [{ id: "repo-a", path: "/tmp/repo-a" }],
          groups: [],
          erdProjects: [
            {
              id: "commerce",
              name: "Commerce Platform",
              workspaceId: "erd:commerce",
              path: "/tmp/state/erd-projects/commerce/agent-workspace",
            },
          ],
        }),
        { status: 200 },
      );
    });

    const resolver = new RestProjectResolver("http://127.0.0.1:8765", mockFetch);
    const resolved = await resolver.resolve("test-token", "erd:commerce");
    expect(resolved).toEqual({
      id: "erd:commerce",
      path: "/tmp/state/erd-projects/commerce/agent-workspace",
      kind: "erd",
    });

    const missing = await resolver.resolve("test-token", "erd:other-isolated");
    expect(missing).toBeNull();
  });
});

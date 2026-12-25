import { describe, expect, it } from "vitest";
import type { SddStatusData } from "../../utils/sdd-status";
import { buildFileMentions } from "./file-mentions";

const STATUS: SddStatusData = {
  project: "fastity-starter",
  initialized: true,
  hasConstitution: true,
  activeFeature: "002-fastify-sqlite-starter",
  features: [
    {
      id: "001-bootstrap",
      directory: "specs/001-bootstrap",
      active: false,
      files: ["spec.md", "plan.md"],
      tasks: null,
    },
    {
      id: "002-fastify-sqlite-starter",
      directory: "specs/002-fastify-sqlite-starter",
      active: true,
      files: ["checklists/requirements.md", "contracts/api.md", "plan.md", "spec.md", "tasks.md"],
      tasks: { total: 39, completed: 39, remaining: 0 },
    },
  ],
};

describe("buildFileMentions", () => {
  it("lists the active feature files first, promoting the currently open document", () => {
    const mentions = buildFileMentions({
      status: STATUS,
      activeFeatureId: "002-fastify-sqlite-starter",
      activeDoc: { kind: "feature", feature: "002-fastify-sqlite-starter", file: "spec.md" },
    });

    expect(mentions[0]).toEqual({
      path: "specs/002-fastify-sqlite-starter/spec.md",
      label: "spec.md",
      group: "002-fastify-sqlite-starter",
      kind: "feature",
      isOpenDoc: true,
    });
    // Remaining active feature files follow before Project and other features
    const paths = mentions.map((m) => m.path);
    expect(paths.slice(0, 5)).toEqual([
      "specs/002-fastify-sqlite-starter/spec.md",
      "specs/002-fastify-sqlite-starter/checklists/requirements.md",
      "specs/002-fastify-sqlite-starter/contracts/api.md",
      "specs/002-fastify-sqlite-starter/plan.md",
      "specs/002-fastify-sqlite-starter/tasks.md",
    ]);
    // No duplicate for the promoted open doc
    expect(paths.filter((p) => p === "specs/002-fastify-sqlite-starter/spec.md")).toHaveLength(1);
    // Project docs and other features come after the active feature
    expect(paths).toContain(".specify/memory/constitution.md");
    expect(paths).toContain(".specify/extensions.yml");
    expect(paths.indexOf("specs/001-bootstrap/spec.md")).toBeGreaterThan(
      paths.indexOf(".specify/memory/constitution.md"),
    );
  });

  it("includes bugs and ideas workspace files when provided", () => {
    const mentions = buildFileMentions({
      status: STATUS,
      activeFeatureId: "002-fastify-sqlite-starter",
      bugs: [{ slug: "login-crash", files: ["bug-report.md"] }],
      ideas: [{ slug: "cache-layer", files: ["proposal.md"] }],
    });

    expect(mentions).toContainEqual({
      path: ".specify/bugs/login-crash/bug-report.md",
      label: "login-crash/bug-report.md",
      group: "Bug · login-crash",
      kind: "bug",
      isOpenDoc: false,
    });
    expect(mentions).toContainEqual({
      path: ".specify/assessments/cache-layer/proposal.md",
      label: "cache-layer/proposal.md",
      group: "Idea · cache-layer",
      kind: "assessment",
      isOpenDoc: false,
    });
  });
});

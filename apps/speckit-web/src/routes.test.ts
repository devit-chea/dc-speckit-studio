import { describe, expect, it } from "vitest";
import {
  buildDetailHash,
  buildGroupHash,
  buildGroupSpacesHash,
  buildLoginHash,
  buildProjectCodeHash,
  buildSandboxHash,
  buildSdShareHash,
  buildSdShareUrl,
  buildShareHash,
  buildShareUrl,
  buildSpacesHash,
  extractNextFromHash,
  parseHashRoute,
  parseIdeLinesParam,
  resolveAuthRedirectHash,
  resolveCanonicalHash,
  sanitizeLoginNext,
} from "./routes";

const SESSION_ID = "3f2b8c1e-7a4d-4e9b-9c1a-2d5e6f7a8b9c";

describe("session routes", () => {
  it("should build a session URL from project id and session id", () => {
    expect(buildDetailHash("speckit-studio", "agent", SESSION_ID)).toBe(`#/projects/speckit-studio/sessions/${SESSION_ID}`);
  });

  it("should build the plain agent URL when no session is open", () => {
    expect(buildDetailHash("speckit-studio", "agent", null)).toBe("#/projects/speckit-studio");
  });

  it("should fall back to the agent section for removed project routes", () => {
    expect(parseHashRoute("#/projects/speckit-studio/specs")).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
    });
    expect(parseHashRoute("#/projects/speckit-studio/workspaces")).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
    });
    expect(parseHashRoute("#/projects/speckit-studio/config")).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
    });
    expect(parseHashRoute("#/projects/speckit-studio/cli")).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
    });
  });

  it("should parse a session URL into the agent section with its session id", () => {
    expect(parseHashRoute(`#/projects/speckit-studio/sessions/${SESSION_ID}`)).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
      sessionId: SESSION_ID,
    });
  });

  it("should round-trip project ids that need encoding", () => {
    const hash = buildDetailHash("my project", "agent", SESSION_ID);
    expect(parseHashRoute(hash)).toMatchObject({ projectId: "my project", sessionId: SESSION_ID });
  });

  it("should treat a sessions segment without an id as the plain agent page", () => {
    expect(parseHashRoute("#/projects/speckit-studio/sessions")).toEqual({
      page: "detail",
      projectId: "speckit-studio",
      section: "agent",
    });
  });
});

describe("sandbox routes", () => {
  it("should build sandbox hashes for each section", () => {
    expect(buildSandboxHash("sandboxes")).toBe("#/sandbox");
    expect(buildSandboxHash("policy")).toBe("#/sandbox/policy");
    expect(buildSandboxHash("secrets")).toBe("#/sandbox/secrets");
    expect(buildSandboxHash("settings")).toBe("#/sandbox/settings");
  });

  it("should parse sandbox URLs and fall back to sandboxes for unknown subsections", () => {
    expect(parseHashRoute("#/sandbox")).toEqual({ page: "sandbox", section: "sandboxes" });
    expect(parseHashRoute("#/sandbox/policy")).toEqual({ page: "sandbox", section: "policy" });
    expect(parseHashRoute("#/sandbox/secrets")).toEqual({ page: "sandbox", section: "secrets" });
    expect(parseHashRoute("#/sandbox/settings")).toEqual({ page: "sandbox", section: "settings" });
    expect(parseHashRoute("#/sandbox/unknown")).toEqual({ page: "sandbox", section: "sandboxes" });
  });
});

describe("group routes", () => {
  it("should build and parse group agent, members, and session URLs and fall back for removed sections", () => {
    expect(buildGroupHash("commerce-stack")).toBe("#/groups/commerce-stack");
    expect(buildGroupHash("commerce-stack", "members")).toBe("#/groups/commerce-stack/members");
    expect(buildGroupHash("commerce-stack", "members", SESSION_ID)).toBe("#/groups/commerce-stack/members");
    expect(buildGroupHash("commerce-stack", "agent", SESSION_ID)).toBe(`#/groups/commerce-stack/sessions/${SESSION_ID}`);

    expect(parseHashRoute("#/groups/commerce-stack")).toEqual({
      page: "group",
      groupId: "commerce-stack",
      section: "agent",
    });
    expect(parseHashRoute("#/groups/commerce-stack/members")).toEqual({
      page: "group",
      groupId: "commerce-stack",
      section: "members",
    });
    expect(parseHashRoute("#/groups/commerce-stack/specs")).toEqual({
      page: "group",
      groupId: "commerce-stack",
      section: "agent",
    });
    expect(parseHashRoute("#/groups/commerce-stack/workspaces")).toEqual({
      page: "group",
      groupId: "commerce-stack",
      section: "agent",
    });
    expect(parseHashRoute(`#/groups/commerce-stack/sessions/${SESSION_ID}`)).toEqual({
      page: "group",
      groupId: "commerce-stack",
      section: "agent",
      sessionId: SESSION_ID,
    });
  });

  it("should round-trip encoded group ids and group spaces docs", () => {
    const hash = buildGroupSpacesHash("my group", { kind: "feature", feature: "001-demo", file: "spec.md" });
    expect(hash).toBe("#/groups/my%20group/spaces?kind=feature&feature=001-demo&file=spec.md");
    expect(parseHashRoute(hash)).toEqual({
      page: "group-spaces",
      groupId: "my group",
      doc: { kind: "feature", feature: "001-demo", file: "spec.md" },
    });
  });
});

describe("spaces routes & legacy focus normalization — US2", () => {
  it("should build and parse canonical project spaces routes with and without document queries", () => {
    expect(buildSpacesHash("demo-app")).toBe("#/projects/demo-app/spaces");
    expect(parseHashRoute("#/projects/demo-app/spaces")).toEqual({
      page: "spaces",
      projectId: "demo-app",
    });

    const docHash = buildSpacesHash("my project", { kind: "constitution" });
    expect(docHash).toBe("#/projects/my%20project/spaces?kind=constitution");
    expect(parseHashRoute(docHash)).toEqual({
      page: "spaces",
      projectId: "my project",
      doc: { kind: "constitution" },
    });

    const bugHash = buildSpacesHash("demo-app", { kind: "bug", slug: "login-crash", file: "assessment.md" });
    expect(parseHashRoute(bugHash)).toEqual({
      page: "spaces",
      projectId: "demo-app",
      doc: { kind: "bug", slug: "login-crash", file: "assessment.md" },
    });
  });

  it("should parse legacy project and group /focus URLs into canonical spaces routes preserving doc queries", () => {
    expect(parseHashRoute("#/projects/demo-app/focus")).toEqual({
      page: "spaces",
      projectId: "demo-app",
    });
    expect(
      parseHashRoute("#/projects/my%20project/focus?kind=feature&feature=020-rename&file=spec.md"),
    ).toEqual({
      page: "spaces",
      projectId: "my project",
      doc: { kind: "feature", feature: "020-rename", file: "spec.md" },
    });
    expect(parseHashRoute("#/groups/my%20group/focus?kind=hooks")).toEqual({
      page: "group-spaces",
      groupId: "my group",
      doc: { kind: "hooks" },
    });
  });

  it("should normalize legacy /focus hashes to canonical /spaces and return null for already-canonical hashes", () => {
    expect(resolveCanonicalHash("#/projects/demo-app/focus")).toBe("#/projects/demo-app/spaces");
    expect(
      resolveCanonicalHash("#/projects/my%20project/focus?kind=feature&feature=020-rename&file=plan.md"),
    ).toBe("#/projects/my%20project/spaces?kind=feature&feature=020-rename&file=plan.md");
    expect(resolveCanonicalHash("#/groups/commerce-stack/focus")).toBe("#/groups/commerce-stack/spaces");
    expect(resolveCanonicalHash("#/groups/my%20group/focus?kind=constitution")).toBe(
      "#/groups/my%20group/spaces?kind=constitution",
    );

    expect(resolveCanonicalHash("#/projects/demo-app/spaces")).toBeNull();
    expect(resolveCanonicalHash("#/projects/demo-app/spaces?kind=constitution")).toBeNull();
    expect(resolveCanonicalHash("#/groups/commerce-stack/spaces")).toBeNull();
    expect(resolveCanonicalHash("#/projects/demo-app/specs")).toBeNull();
    expect(resolveCanonicalHash("#/share/fs_abc?file=spec.md")).toBeNull();
    expect(resolveCanonicalHash("#/")).toBeNull();
  });
});

describe("share routes — US2", () => {
  it("should build and parse #/share/<token> and empty #/share/ routes", () => {
    const token = "fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(buildShareHash(token)).toBe(`#/share/${token}`);
    expect(buildShareUrl(token, undefined, { origin: "https://studio.example.com", pathname: "/" })).toBe(
      `https://studio.example.com/#/share/${token}`,
    );
    expect(parseHashRoute(`#/share/${token}`)).toEqual({ page: "share", token });
    expect(parseHashRoute("#/share/")).toEqual({ page: "share", token: "" });
  });

  it("should round-trip deep-linked files including nested contract paths (US4)", () => {
    const token = "fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const planHash = buildShareHash(token, "plan.md");
    expect(planHash).toBe(`#/share/${token}?file=plan.md`);
    expect(parseHashRoute(planHash)).toEqual({ page: "share", token, file: "plan.md" });

    const nestedHash = buildShareHash(token, "contracts/rest-api.md");
    expect(parseHashRoute(nestedHash)).toEqual({ page: "share", token, file: "contracts/rest-api.md" });
  });
});

describe("login route, ?next= sanitization & auth redirects — US2", () => {
  it("should sanitize internal workspace next paths and reject external, protocol-relative, recursive, or share paths", () => {
    expect(sanitizeLoginNext("/projects/demo/spaces?kind=constitution")).toBe("/projects/demo/spaces?kind=constitution");
    expect(sanitizeLoginNext("  /groups/stack/members  ")).toBe("/groups/stack/members");
    expect(sanitizeLoginNext("/erd/schema-1?view=canvas")).toBe("/erd/schema-1?view=canvas");
    expect(sanitizeLoginNext("/sandbox/policy")).toBe("/sandbox/policy");

    expect(sanitizeLoginNext("")).toBeUndefined();
    expect(sanitizeLoginNext("   ")).toBeUndefined();
    expect(sanitizeLoginNext("/")).toBeUndefined();
    expect(sanitizeLoginNext("https://evil.example/phish")).toBeUndefined();
    expect(sanitizeLoginNext("//evil.example/phish")).toBeUndefined();
    expect(sanitizeLoginNext("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeLoginNext("/projects\\evil")).toBeUndefined();
    expect(sanitizeLoginNext("/projects/demo\nnext")).toBeUndefined();
    expect(sanitizeLoginNext("/login")).toBeUndefined();
    expect(sanitizeLoginNext("/login?next=%2Fprojects%2Fdemo")).toBeUndefined();
    expect(sanitizeLoginNext("/login/callback")).toBeUndefined();
    expect(sanitizeLoginNext("/share/fs_abc")).toBeUndefined();
    expect(sanitizeLoginNext("/share")).toBeUndefined();
  });

  it("should parse and build #/login hashes with validated next query parameters", () => {
    expect(buildLoginHash()).toBe("#/login");
    expect(buildLoginHash("/")).toBe("#/login");
    expect(buildLoginHash("https://evil.example")).toBe("#/login");
    expect(buildLoginHash("/projects/demo/spaces?kind=constitution")).toBe(
      "#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution",
    );

    expect(parseHashRoute("#/login")).toEqual({ page: "login" });
    expect(parseHashRoute("#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution")).toEqual({
      page: "login",
      next: "/projects/demo/spaces?kind=constitution",
    });
    expect(parseHashRoute("#/login?next=https%3A%2F%2Fevil.example")).toEqual({ page: "login" });
    expect(parseHashRoute("#/login?next=%2F%2Fevil.example")).toEqual({ page: "login" });
    expect(parseHashRoute("#/login?next=%2Flogin")).toEqual({ page: "login" });
    expect(parseHashRoute("#/login?next=%2Fshare%2Ffs_abc")).toEqual({ page: "login" });
  });

  it("should extract safe next paths from raw hashes and normalize legacy /focus bookmarks", () => {
    expect(extractNextFromHash("#/")).toBeUndefined();
    expect(extractNextFromHash("#/login")).toBeUndefined();
    expect(extractNextFromHash("#/share/fs_abc")).toBeUndefined();
    expect(extractNextFromHash("#/projects/demo/spaces?kind=constitution")).toBe(
      "/projects/demo/spaces?kind=constitution",
    );
    expect(extractNextFromHash("#/projects/demo/focus?kind=constitution")).toBe(
      "/projects/demo/spaces?kind=constitution",
    );
  });

  it("should resolve auth redirect hashes across signed-out, signed-in, login, and public share routes", () => {
    // Signed out: workspace routes -> #/login(?next=...), already on #/login -> null, #/share -> null
    expect(resolveAuthRedirectHash(parseHashRoute("#/"), "#/", false)).toBe("#/login");
    expect(
      resolveAuthRedirectHash(
        parseHashRoute("#/projects/demo/spaces?kind=constitution"),
        "#/projects/demo/spaces?kind=constitution",
        false,
      ),
    ).toBe("#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution");
    expect(
      resolveAuthRedirectHash(
        parseHashRoute("#/projects/demo/focus?kind=constitution"),
        "#/projects/demo/focus?kind=constitution",
        false,
      ),
    ).toBe("#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution");
    expect(resolveAuthRedirectHash(parseHashRoute("#/login"), "#/login", false)).toBeNull();
    expect(
      resolveAuthRedirectHash(parseHashRoute("#/share/fs_abc?file=spec.md"), "#/share/fs_abc?file=spec.md", false),
    ).toBeNull();

    // Signed in: #/login -> next (or #/), workspace & share routes -> null
    expect(resolveAuthRedirectHash(parseHashRoute("#/login"), "#/login", true)).toBe("#/");
    expect(
      resolveAuthRedirectHash(
        parseHashRoute("#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution"),
        "#/login?next=%2Fprojects%2Fdemo%2Fspaces%3Fkind%3Dconstitution",
        true,
      ),
    ).toBe("#/projects/demo/spaces?kind=constitution");
    expect(
      resolveAuthRedirectHash(
        parseHashRoute("#/login?next=https%3A%2F%2Fevil.example"),
        "#/login?next=https%3A%2F%2Fevil.example",
        true,
      ),
    ).toBe("#/");
    expect(resolveAuthRedirectHash(parseHashRoute("#/projects/demo"), "#/projects/demo", true)).toBeNull();
    expect(resolveAuthRedirectHash(parseHashRoute("#/share/fs_abc"), "#/share/fs_abc", true)).toBeNull();
  });
});

describe("project-code (Read-Only Online IDE) routes", () => {
  it("should parse and build project-code deep links with scope, file, mode, and line ranges", () => {
    const hash = buildProjectCodeHash("my-app", {
      sidebar: "changes",
      scope: "branch",
      base: "main",
      file: "src/app.ts",
      mode: "diff",
      lines: { startLine: 10, endLine: 25 },
    });
    expect(hash).toBe("#/projects/my-app/code?sidebar=changes&scope=branch&base=main&file=src%2Fapp.ts&mode=diff&lines=L10-L25");
    expect(parseHashRoute(hash)).toEqual({
      page: "project-code",
      projectId: "my-app",
      sidebar: "changes",
      scope: "branch",
      base: "main",
      file: "src/app.ts",
      mode: "diff",
      lines: { startLine: 10, endLine: 25 },
    });
  });

  it("should parse single-line and reversed line selections and preserve project-code across login redirects", () => {
    expect(parseIdeLinesParam("L42")).toEqual({ startLine: 42, endLine: 42 });
    expect(parseIdeLinesParam("L30-L12")).toEqual({ startLine: 12, endLine: 30 });
    expect(parseIdeLinesParam("invalid")).toBeUndefined();

    const raw = "#/projects/demo/code?file=README.md&lines=L5";
    expect(resolveAuthRedirectHash(parseHashRoute(raw), raw, false)).toBe(
      "#/login?next=%2Fprojects%2Fdemo%2Fcode%3Ffile%3DREADME.md%26lines%3DL5",
    );
  });
});

describe("System Design canvas share routes (US2, US5)", () => {
  it("parses and builds #/share/system-design/:token and ?view= deep links", () => {
    const token = "abcDEF1234567890_-abcDEF1234567890_-abcdefg";
    expect(buildSdShareHash(token)).toBe(`#/share/system-design/${token}`);
    expect(buildSdShareHash(token, "sdv_containers")).toBe(`#/share/system-design/${token}?view=sdv_containers`);
    expect(buildSdShareUrl(token, "sdv_ctx", { origin: "https://studio.example.com", pathname: "/" })).toBe(
      `https://studio.example.com/#/share/system-design/${token}?view=sdv_ctx`,
    );

    expect(parseHashRoute(`#/share/system-design/${token}`)).toEqual({
      page: "share-system-design",
      token,
    });
    expect(parseHashRoute(`#/share/system-design/${token}?view=sdv_containers`)).toEqual({
      page: "share-system-design",
      token,
      diagramId: "sdv_containers",
    });
  });

  it("bypasses login redirect for share-system-design routes while keeping feature shares intact", () => {
    const sdRoute = parseHashRoute("#/share/system-design/tok_123?view=sdv_ctx");
    expect(resolveAuthRedirectHash(sdRoute, "#/share/system-design/tok_123?view=sdv_ctx", false)).toBeNull();
    expect(resolveAuthRedirectHash(sdRoute, "#/share/system-design/tok_123?view=sdv_ctx", true)).toBeNull();
    expect(sanitizeLoginNext("/share/system-design/tok_123")).toBeUndefined();
    expect(parseHashRoute("#/share/feat_tok?file=spec.md")).toEqual({
      page: "share",
      token: "feat_tok",
      file: "spec.md",
    });
  });
});

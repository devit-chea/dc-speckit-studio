import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildIdeApp, type IdeApp } from "../../../bootstrap.js";
import { badRequest, notFound } from "../../../common/errors.js";
import { runExecFile } from "../../../common/exec.js";
import type { ProjectResolver } from "../project-resolver.service.js";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("IdeController HTTP Integration", () => {
  let app: IdeApp | null = null;
  const tempDirs: string[] = [];

  async function makeGitProject(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "speckit-ide-http-"));
    tempDirs.push(dir);
    const root = await fs.realpath(dir);
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    await runExecFile("git", ["init", "-b", "main"], { cwd: root, env });
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.writeFile(path.join(root, "src/index.ts"), "export const greeting = 'hello';\n");
    await fs.writeFile(path.join(root, "logo.png"), TINY_PNG);
    await runExecFile("git", ["add", "."], { cwd: root, env });
    await runExecFile("git", ["commit", "-m", "init"], { cwd: root, env });

    await fs.writeFile(path.join(root, "src/index.ts"), "export const greeting = 'hello IDE';\n");
    await fs.writeFile(path.join(root, ".env.local"), "SECRET_TOKEN=DO_NOT_LEAK_999\n");
    return root;
  }

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
    await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
  });

  it("should serve read-only summary, tree, file, raw image, diff, search, and enforce security boundaries", async () => {
    const root = await makeGitProject();
    const resolver: ProjectResolver = {
      async resolveFlatProject(_token, projectId) {
        if (projectId === "demo-flat") return { id: "demo-flat", canonicalRoot: root };
        if (projectId === "my-group") {
          throw badRequest("group_not_supported", "Read-Only Online IDE supports flat projects only in v1.");
        }
        throw notFound("project_not_found", `Flat project "${projectId}" not found`);
      },
    };

    const apiKey = "ide-test-secret-key";
    app = await buildIdeApp({ apiKey }, resolver);
    const fastify = app.getHttpAdapter().getInstance();
    const authHeaders = { authorization: `Bearer ${apiKey}` };

    // 1. Public healthz
    const health = await fastify.inject({ method: "GET", url: "/healthz" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, service: "speckit-ide", readonly: true });

    // 2. Unauthorized rejected
    const unauth = await fastify.inject({ method: "GET", url: "/v1/ide/projects/demo-flat/summary" });
    expect(unauth.statusCode).toBe(401);

    // 3. Mutating verbs strictly forbidden
    const postAttempt = await fastify.inject({
      method: "POST",
      url: "/v1/ide/projects/demo-flat/file",
      headers: authHeaders,
    });
    expect(postAttempt.statusCode).toBe(403);

    // 4. Virtual group rejected with 400 group_not_supported
    const groupRes = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/my-group/summary",
      headers: authHeaders,
    });
    expect(groupRes.statusCode).toBe(400);
    expect(groupRes.json().error.code).toBe("group_not_supported");

    // 5. Summary & Explorer tree
    const summary = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/summary",
      headers: authHeaders,
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().snapshot.branch).toBe("main");

    const tree = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/tree?mode=explorer",
      headers: authHeaders,
    });
    expect(tree.statusCode).toBe(200);
    expect(tree.json().tree.paths).toContain("src/index.ts");
    expect(tree.json().tree.secretPaths).toContain(".env.local");

    // 6. File read + secret masking + explicit reveal
    const masked = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/file?path=.env.local",
      headers: authHeaders,
    });
    expect(masked.statusCode).toBe(200);
    expect(masked.json().file).toMatchObject({ isSecret: true, isMasked: true, content: null });

    const revealed = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/file?path=.env.local&revealSecret=true",
      headers: authHeaders,
    });
    expect(revealed.statusCode).toBe(200);
    expect(revealed.json().file.content).toContain("DO_NOT_LEAK_999");

    // 7. Path traversal & .git blocked with 403
    const traversal = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/file?path=../../etc/passwd",
      headers: authHeaders,
    });
    expect(traversal.statusCode).toBe(403);

    const gitMeta = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/file?path=.git/config",
      headers: authHeaders,
    });
    expect(gitMeta.statusCode).toBe(403);

    // 8. Raw image streaming with sandbox CSP headers
    const rawImg = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/raw?path=logo.png",
      headers: authHeaders,
    });
    expect(rawImg.statusCode).toBe(200);
    expect(rawImg.headers["content-type"]).toBe("image/png");
    expect(rawImg.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(rawImg.headers["content-security-policy"])).toContain("sandbox");

    // 9. Diff endpoint
    const diffRes = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/diff?path=src/index.ts&scope=working",
      headers: authHeaders,
    });
    expect(diffRes.statusCode).toBe(200);
    expect(diffRes.json().diff.patch).toContain("+export const greeting = 'hello IDE';");

    // 10. Search excludes secrets and finds regular files
    const secretSearch = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/search?q=DO_NOT_LEAK_999",
      headers: authHeaders,
    });
    expect(secretSearch.statusCode).toBe(200);
    expect(secretSearch.json().search.totalMatches).toBe(0);

    const normalSearch = await fastify.inject({
      method: "GET",
      url: "/v1/ide/projects/demo-flat/search?q=hello%20IDE",
      headers: authHeaders,
    });
    expect(normalSearch.statusCode).toBe(200);
    expect(normalSearch.json().search.totalMatches).toBeGreaterThan(0);
  });

  it("should bootstrap the default NestJS DI graph with RestProjectResolver without dependency errors", async () => {
    app = await buildIdeApp({
      apiKey: "bootstrap-test-key",
      host: "127.0.0.1",
      port: 0,
    });
    const fastify = app.getHttpAdapter().getInstance();

    const health = await fastify.inject({ method: "GET", url: "/healthz" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, service: "speckit-ide", readonly: true });
  });
});

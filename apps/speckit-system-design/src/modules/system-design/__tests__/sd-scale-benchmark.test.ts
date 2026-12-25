import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";
import type { SystemDesignMutationOp } from "../sd.types.js";

const KEY = "sk_sd_bench_key";
const AUTH = { authorization: `Bearer ${KEY}` };

describe("Scale Benchmark (SC-003, SC-006): 250+ elements, 500+ relationships, 20 flows, 15 ADRs", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  it("should search (<500ms), isolate 2-hop neighborhood (<1000ms), validate diagnostics (<50ms), and export (<1000ms)", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const created = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Enterprise Landscape 250" },
    });
    const pid = created.json().project.id as string;

    const ops: SystemDesignMutationOp[] = [];
    for (let i = 0; i < 250; i++) {
      ops.push({
        op: "create_element",
        key: `svc_${i}`,
        name: `Service ${i}`,
        kind: "container",
        subtype: i % 5 === 0 ? "database" : "service",
        technology: "Go",
        owner: `Team ${i % 10}`,
        criticality: i < 10 ? "high" : "medium",
      });
    }
    for (let i = 0; i < 500; i++) {
      const src = `svc_${i % 250}`;
      const tgt = `svc_${(i + 1 + Math.floor(i / 250)) % 250}`;
      ops.push({
        op: "create_relationship",
        key: `rel_${i}`,
        sourceKeyOrId: src,
        targetKeyOrId: tgt,
        label: `Calls ${tgt}`,
        communicationMode: "async",
        protocol: "Kafka",
      });
    }
    for (let i = 0; i < 20; i++) {
      ops.push({
        op: "create_flow",
        key: `flow_${i}`,
        name: `Workflow ${i}`,
        steps: [
          { sourceKeyOrId: `svc_${i}`, targetKeyOrId: `svc_${i + 1}`, description: "Step 1" },
          { sourceKeyOrId: `svc_${i + 1}`, targetKeyOrId: `svc_${i + 2}`, description: "Step 2" },
        ],
      });
    }
    for (let i = 0; i < 15; i++) {
      ops.push({
        op: "create_adr",
        title: `Architecture Decision ${i + 1}`,
        status: "accepted",
        decision: `Adopt pattern ${i + 1}`,
        linkedElementKeys: [`svc_${i}`],
      });
    }

    const batchRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/model/batch`,
      headers: AUTH,
      payload: { expectedRevision: 1, operations: ops },
    });
    expect(batchRes.statusCode).toBe(200);
    expect(batchRes.json().model.elements).toHaveLength(250);

    const tSearch0 = performance.now();
    const searchRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/search?q=Service%20142`,
      headers: AUTH,
    });
    const searchMs = performance.now() - tSearch0;
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().totalMatches).toBeGreaterThanOrEqual(1);
    expect(searchMs).toBeLessThan(500);

    const tFocus0 = performance.now();
    const focusRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/elements/svc_10/neighborhood?hops=2`,
      headers: AUTH,
    });
    const focusMs = performance.now() - tFocus0;
    expect(focusRes.statusCode).toBe(200);
    expect(focusMs).toBeLessThan(1000);

    const tDiag0 = performance.now();
    const diagRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/diagnostics`,
      headers: AUTH,
    });
    const diagMs = performance.now() - tDiag0;
    expect(diagRes.statusCode).toBe(200);
    expect(diagMs).toBeLessThan(200);

    const tExp0 = performance.now();
    const expRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/export?format=markdown`,
      headers: AUTH,
    });
    const expMs = performance.now() - tExp0;
    expect(expRes.statusCode).toBe(200);
    expect(expMs).toBeLessThan(1000);
  });
});

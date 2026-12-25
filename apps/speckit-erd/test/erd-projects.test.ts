import { afterEach, describe, expect, it } from "vitest";
import { buildErdApp, type ErdApp } from "../src/bootstrap.js";

const API_KEY = "test-erd-secret-key";
const AUTH = { authorization: `Bearer ${API_KEY}` };

let app: ErdApp | null = null;

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
});

describe("ERD Projects lifecycle & security boundary — US3", () => {
  it("should fail closed without API key and reject unauthorized cross-origin requests", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    const health = await server.inject({ method: "GET", url: "/healthz" });
    expect(health.statusCode).toBe(200);

    const noAuth = await server.inject({ method: "GET", url: "/v1/erd/projects" });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json()).toMatchObject({ ok: false, error: { code: "unauthorized" } });

    const badOrigin = await server.inject({
      method: "GET",
      url: "/v1/erd/projects",
      headers: { ...AUTH, origin: "https://evil.example.com" },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json()).toMatchObject({ ok: false, error: { code: "bad_origin" } });
  });

  it("should create, rename, duplicate, preview deletion, and confirm-delete isolated ERD projects", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    const created = await server.inject({
      method: "POST",
      url: "/v1/erd/projects",
      headers: AUTH,
      payload: { name: "Billing Core", description: "Payments & invoices" },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json();
    expect(createdBody.project.id).toBe("billing-core");
    expect(createdBody.schema.namespaces[0].name).toBe("public");
    expect(createdBody.defaultDiagram.name).toBe("Overview");

    const renamed = await server.inject({
      method: "PATCH",
      url: "/v1/erd/projects/billing-core",
      headers: AUTH,
      payload: { name: "Billing Platform" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().project.name).toBe("Billing Platform");

    const duplicated = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/billing-core/duplicate",
      headers: AUTH,
      payload: { name: "Billing Copy" },
    });
    expect(duplicated.statusCode).toBe(201);
    expect(duplicated.json().project.id).toBe("billing-copy");

    const unconfirmedDel = await server.inject({
      method: "DELETE",
      url: "/v1/erd/projects/billing-copy",
      headers: AUTH,
    });
    expect(unconfirmedDel.statusCode).toBe(400);
    expect(unconfirmedDel.json()).toMatchObject({ ok: false, error: { code: "confirmation_required" } });

    const confirmedDel = await server.inject({
      method: "DELETE",
      url: "/v1/erd/projects/billing-copy?confirm=true",
      headers: AUTH,
    });
    expect(confirmedDel.statusCode).toBe(200);

    const list = await server.inject({ method: "GET", url: "/v1/erd/projects", headers: AUTH });
    expect(list.json().projects.map((p: { id: string }) => p.id)).toEqual(["billing-core"]);
  });
});

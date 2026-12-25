import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SpecifyCliError, SpecifyMcpBridge } from "../src/index.js";

const FAKE = path.resolve(import.meta.dirname, "fixtures", "fake-specify.mjs");
const bridges: SpecifyMcpBridge[] = [];

afterEach(() => {
  for (const b of bridges.splice(0)) b.close();
});

describe("SpecifyMcpBridge", () => {
  it("forwards JSON-RPC 2.0 requests and notifications over stdio and shuts down cleanly", async () => {
    const bridge = new SpecifyMcpBridge({ bin: FAKE, cwd: process.cwd(), timeoutMs: 5000 });
    bridges.push(bridge);

    const res = await bridge.send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect(res).toEqual({ jsonrpc: "2.0", id: 1, result: { echoMethod: "tools/list" } });

    const notif = await bridge.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif).toEqual({ ok: true, notification: true });
  });

  it("rejects invalid JSON-RPC payloads with SpecifyCliError(invalid_request, 400)", async () => {
    const bridge = new SpecifyMcpBridge({ bin: FAKE, cwd: process.cwd(), timeoutMs: 5000 });
    bridges.push(bridge);

    await expect(bridge.send({ bad: true })).rejects.toMatchObject({
      name: "SpecifyCliError",
      code: "invalid_request",
      statusHint: 400,
    });
  });

  it("rejects with mcp_disconnected when the spawned binary fails", async () => {
    const bridge = new SpecifyMcpBridge({
      bin: "/nonexistent/specify-mcp-bin",
      cwd: process.cwd(),
      timeoutMs: 2000,
    });
    bridges.push(bridge);

    const err = await bridge
      .send({ jsonrpc: "2.0", id: 2, method: "tools/list" })
      .then(
        () => undefined,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(SpecifyCliError);
    expect((err as SpecifyCliError).code).toBe("mcp_disconnected");
    expect((err as SpecifyCliError).statusHint).toBe(502);
  });
});

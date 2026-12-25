import { describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import { openRegistryDatabase } from "../src/registry/database.js";
import { HarnessUsageService } from "../src/usage/service.js";
import { HarnessUsageStore } from "../src/usage/store.js";

const AGY_SPEC: AgentSpec = { id: "agy", label: "Google Antigravity", description: "", command: "agy", args: ["acp"] };
const CLAUDE_SPEC: AgentSpec = { id: "claude", label: "Claude Code", description: "", command: "claude-agent-acp", args: [] };
const CUSTOM_SPEC: AgentSpec = { id: "custom-bot", label: "Custom Bot", description: "", command: "custom-bot", args: [] };

describe("HarnessUsageService coalescing, cooldown, backoff & stale preservation (T10–T11)", () => {
  it("T10: should coalesce 10 concurrent refreshes into 1 upstream invocation and enforce cooldowns", async () => {
    const db = openRegistryDatabase(null);
    const store = new HarnessUsageStore(db.db);
    let nowMs = Date.parse("2026-12-02T14:00:00.000Z");
    let calls = 0;

    const service = new HarnessUsageService({
      agents: [AGY_SPEC, CUSTOM_SPEC],
      store,
      nowMs: () => nowMs,
      cooldownMs: 15_000,
      cacheTtlMs: 60_000,
      runCommand: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            planName: "Google AI Pro",
            groups: [
              {
                name: "gemini",
                displayName: "Gemini Models",
                buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0.72, resetTime: "2026-12-02T18:00:00Z" }],
              },
            ],
          }),
          stderr: "",
          timedOut: false,
          aborted: false,
          notFound: false,
        };
      },
    });

    // Default read without refresh never spawns upstream CLI and returns blank unfetched snapshot
    const unfetched = await service.getUsage("agy");
    expect(calls).toBe(0);
    expect(unfetched.fetchedAt).toBeNull();
    expect(unfetched.pools).toEqual([]);
    expect(unfetched.statusMessage).toBeNull();

    const results = await Promise.all(Array.from({ length: 10 }, () => service.getUsage("agy", { refresh: true })));
    expect(calls).toBe(1);
    expect(results.every((r) => r.status === "ok" && r.pools[0]?.windows[0]?.usedPercent === 28)).toBe(true);

    // Subsequent refresh within cooldown returns cached without calling CLI again
    nowMs += 5_000;
    await service.getUsage("agy", { refresh: true });
    expect(calls).toBe(1);

    // Even after TTL expires, default non-refresh read serves cached snapshot marked stale with 0 CLI calls
    nowMs += 120_000;
    const staleCached = await service.getUsage("agy");
    expect(calls).toBe(1);
    expect(staleCached.isStale).toBe(true);
    expect(staleCached.pools[0]?.windows[0]?.usedPercent).toBe(28);

    // Custom harness returns unsupported
    const custom = await service.getUsage("custom-bot");
    expect(custom.status).toBe("unsupported");

    service.close();
    db.close();
  });

  it("T11: should preserve prior pools on rate_limited or timeout and enforce retryAfter backoff", async () => {
    const db = openRegistryDatabase(null);
    const store = new HarnessUsageStore(db.db);
    let nowMs = Date.parse("2026-12-02T14:00:00.000Z");
    let mode: "ok" | "rate_limit" | "timeout" = "ok";
    let calls = 0;

    const service = new HarnessUsageService({
      agents: [AGY_SPEC, CLAUDE_SPEC],
      store,
      nowMs: () => nowMs,
      cooldownMs: 1_000,
      cacheTtlMs: 5_000,
      runCommand: async () => {
        calls += 1;
        if (mode === "rate_limit") {
          return {
            exitCode: 1,
            stdout: "",
            stderr: "HTTP 429 Too Many Requests. Retry-After: 45",
            timedOut: false,
            aborted: false,
            notFound: false,
          };
        }
        if (mode === "timeout") {
          return {
            exitCode: null,
            stdout: "",
            stderr: "",
            timedOut: true,
            aborted: false,
            notFound: false,
          };
        }
        return {
          exitCode: 0,
          stdout: JSON.stringify({
            planName: "Google AI Pro",
            groups: [
              {
                name: "gemini",
                displayName: "Gemini Models",
                buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0.65, resetTime: "2026-12-02T18:00:00Z" }],
              },
            ],
          }),
          stderr: "",
          timedOut: false,
          aborted: false,
          notFound: false,
        };
      },
    });

    const initial = await service.getUsage("agy", { refresh: true });
    expect(initial.status).toBe("ok");
    expect(initial.pools[0]?.windows[0]?.usedPercent).toBe(35);

    // Timeout preserves prior pools and marks stale
    nowMs += 10_000;
    mode = "timeout";
    const timedOut = await service.getUsage("agy", { refresh: true });
    expect(timedOut.status).toBe("error");
    expect(timedOut.isStale).toBe(true);
    expect(timedOut.pools[0]?.windows[0]?.usedPercent).toBe(35);

    // Rate limit preserves prior pools and sets backoff
    nowMs += 10_000;
    mode = "rate_limit";
    const callsBeforeRateLimit = calls;
    const limited = await service.getUsage("agy", { refresh: true });
    expect(limited.status).toBe("rate_limited");
    expect(limited.isStale).toBe(true);
    expect(limited.retryAfterSeconds).toBe(45);
    expect(limited.pools[0]?.windows[0]?.usedPercent).toBe(35);
    expect(calls).toBe(callsBeforeRateLimit + 1);

    // Subsequent refresh within 45s backoff does not call upstream CLI
    nowMs += 10_000;
    const stillBackedOff = await service.getUsage("agy", { refresh: true });
    expect(stillBackedOff.status).toBe("rate_limited");
    expect(stillBackedOff.retryAfterSeconds).toBe(35);
    expect(calls).toBe(callsBeforeRateLimit + 1);

    service.close();
    db.close();
  });
});

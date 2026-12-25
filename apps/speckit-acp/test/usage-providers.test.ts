import { describe, expect, it } from "vitest";
import type { AgentSpec } from "../src/agents.js";
import type { UsageCommandRequest, UsageCommandResult, UsageCommandRunner } from "../src/usage/exec.js";
import { collectAgyUsage } from "../src/usage/providers/agy.js";
import { collectClaudeUsage, normalizeClaudeRateLimits } from "../src/usage/providers/claude.js";
import { collectOpencodeUsage } from "../src/usage/providers/opencode.js";
import { scrubSecrets } from "../src/usage/scrub.js";
import { defaultShortLabel, sanitizeSnapshot } from "../src/usage/types.js";

const AGY_SPEC: AgentSpec = {
  id: "agy",
  label: "Google Antigravity",
  description: "agy",
  command: "agy",
  args: ["acp"],
};

const CLAUDE_SPEC: AgentSpec = {
  id: "claude",
  label: "Claude Code",
  description: "claude",
  command: "claude-agent-acp",
  args: [],
};

const OPENCODE_SPEC: AgentSpec = {
  id: "opencode",
  label: "opencode",
  description: "opencode",
  command: "opencode",
  args: ["acp"],
};

const NOW = () => "2026-12-02T14:00:00.000Z";

function okResult(stdout: string, stderr = ""): UsageCommandResult {
  return { exitCode: 0, stdout, stderr, timedOut: false, aborted: false, notFound: false };
}

function makeRunner(fn: (req: UsageCommandRequest) => UsageCommandResult | Promise<UsageCommandResult>): UsageCommandRunner {
  return async (req) => fn(req);
}

describe("secret scrubbing (T9, SC-006)", () => {
  it("should redact Bearer tokens, Anthropic/Google API keys, auth headers, cookies, and query tokens", () => {
    const raw = [
      "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig",
      "x-api-key: sk-ant-api03-abcdefghijklmnopqrstuvwxyz1234567890",
      "Using key AIzaSyD-1234567890abcdefghijklmnopqrstuv",
      "Cookie: session=abc123def456; other=1",
      "https://api.example.com/usage?token=secret_token_value_12345",
      "ANTHROPIC_API_KEY=sk-ant-oat01-xyz1234567890abcdef",
      "GEMINI_API_KEY=AIzaSyB999888777666555444333222111000",
    ].join("\n");

    const scrubbed = scrubSecrets(raw);
    expect(scrubbed).not.toContain("eyJhbGci");
    expect(scrubbed).not.toContain("sk-ant-");
    expect(scrubbed).not.toContain("AIzaSy");
    expect(scrubbed).not.toContain("secret_token_value_12345");
    expect(scrubbed).not.toContain("session=abc123def456");
    expect(scrubbed).toContain("[REDACTED]");
  });
});

describe("Google Antigravity usage collector (T1–T4)", () => {
  it("T1: should group Gemini and Partner pools from agy usage --json with % left and resetTime", async () => {
    const payload = {
      planName: "Google AI Pro",
      creditsBalance: 0,
      response: {
        groups: [
          {
            name: "gemini",
            displayName: "Gemini Models",
            description: "Neon · Hydrogen",
            buckets: [
              { bucketId: "gemini-5h", displayName: "5-hour rolling pool", window: "5h", remainingFraction: 0.72, resetTime: "2026-12-02T17:18:00Z" },
              { bucketId: "gemini-weekly", displayName: "Weekly cap (7-day)", window: "weekly", remainingFraction: 0.84, resetTime: "2026-12-07T15:00:00Z" },
            ],
          },
          {
            name: "partner",
            displayName: "Partner Models",
            description: "Claude · GPT-OSS",
            buckets: [
              { bucketId: "3p-5h", displayName: "5-hour rolling pool", window: "5h", remainingFraction: 0.38, resetTime: "2026-12-02T15:52:00Z" },
              { bucketId: "3p-weekly", displayName: "Weekly cap (7-day)", window: "weekly", remainingFraction: 0.22, resetTime: "2026-12-07T15:00:00Z" },
            ],
          },
        ],
      },
    };

    const snap = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner((req) => {
        expect(req.command).toBe("agy");
        expect(req.args).toEqual(["usage", "--json"]);
        return okResult(JSON.stringify(payload));
      }),
      timeoutMs: 8_000,
      now: NOW,
    });

    expect(snap.status).toBe("ok");
    expect(snap.shortLabel).toBe("Antigravity");
    expect(snap.planLabel).toBe("Google AI Pro");
    expect(snap.sourceLabel).toBe("agy usage");
    expect(snap.pools).toHaveLength(2);
    expect(snap.pools[0]).toMatchObject({
      id: "agy-gemini",
      label: "Gemini Models",
      subtitle: "Neon · Hydrogen",
    });
    expect(snap.pools[0]?.windows[0]).toMatchObject({
      usedPercent: 28,
      displayMode: "remaining",
      kind: "5h",
      resetsAt: "2026-12-02T17:18:00.000Z",
    });
    expect(snap.pools[1]?.windows[1]).toMatchObject({
      usedPercent: 78,
      displayMode: "remaining",
      kind: "weekly",
    });
    // T2: 0 credits hidden when normal quota remains
    expect(snap.extra).toBeNull();
  });

  it("T2: should show AI Credits when balance > 0, and warn when 0 credits and baseline pool is exhausted", async () => {
    const withCredits = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner(() =>
        okResult(
          JSON.stringify({
            creditsBalance: 1250,
            groups: [
              {
                name: "gemini",
                displayName: "Gemini Models",
                buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0.5, resetTime: "2026-12-02T18:00:00Z" }],
              },
            ],
          }),
        ),
      ),
      timeoutMs: 8_000,
      now: NOW,
    });
    expect(withCredits.extra).toMatchObject({
      label: "Google AI Credits",
      value: "1,250 credits",
      tone: "neutral",
    });

    const exhaustedZero = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner(() =>
        okResult(
          JSON.stringify({
            creditsBalance: 0,
            groups: [
              {
                name: "gemini",
                displayName: "Gemini Models",
                buckets: [{ bucketId: "gemini-5h", window: "5h", remainingFraction: 0, resetTime: "2026-12-02T18:00:00Z" }],
              },
            ],
          }),
        ),
      ),
      timeoutMs: 8_000,
      now: NOW,
    });
    expect(exhaustedZero.extra).toMatchObject({
      label: "Google AI Credits",
      value: "0 credits",
      tone: "warning",
    });
  });

  it("T3: should surface Gemini Enterprise empty prepaid wallet notice with error tone", async () => {
    const snap = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner(() =>
        okResult(
          JSON.stringify({
            planName: "Gemini Enterprise",
            prepaidWalletEmpty: true,
            groups: [],
          }),
        ),
      ),
      timeoutMs: 8_000,
      now: NOW,
    });
    expect(snap.extra).toMatchObject({
      label: "Organization prepaid wallet",
      value: "Empty",
      tone: "error",
    });
    expect(snap.extra?.detail).toContain("administrator");
  });

  it("T4: should classify GEMINI_API_KEY exit code 2 as api_key with Google AI Studio guidance", async () => {
    const snap = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner(() => ({
        exitCode: 2,
        stdout: "",
        stderr: "Usage and quota are not available when using GEMINI_API_KEY. View usage in Google AI Studio.",
        timedOut: false,
        aborted: false,
        notFound: false,
      })),
      timeoutMs: 8_000,
      now: NOW,
    });
    expect(snap.status).toBe("api_key");
    expect(snap.pools).toEqual([]);
    expect(snap.guidance).toContain("Google AI Studio");
  });
});

describe("Claude Code usage collector & passive normalizer (T5–T7)", () => {
  it("T5: should detect Max subscription via claude auth status --json before first turn as partial", async () => {
    const snap = await collectClaudeUsage({
      spec: CLAUDE_SPEC,
      runCommand: makeRunner((req) => {
        expect(req.command).toBe("claude");
        expect(req.args).toEqual(["auth", "status", "--json"]);
        return okResult(
          JSON.stringify({
            loggedIn: true,
            authMethod: "claudeai",
            subscriptionType: "Max",
          }),
        );
      }),
      timeoutMs: 5_000,
      now: NOW,
    });

    expect(snap.status).toBe("partial");
    expect(snap.planLabel).toBe("Max");
    expect(snap.pools).toEqual([]);
    expect(snap.guidance).toContain("first");
  });

  it("T6: should normalize passive rate_limits (five_hour, seven_day, weekly_sonnet, extra_usage)", () => {
    const snap = normalizeClaudeRateLimits(
      CLAUDE_SPEC,
      {
        five_hour: { used_percentage: 38, resets_at: "2026-12-02T16:44:00Z" },
        seven_day: { used_percentage: 54, resets_at: "2026-12-07T09:00:00Z" },
        weekly_sonnet: { used_percentage: 22, resets_at: "2026-12-07T09:00:00Z" },
        extra_usage: { is_enabled: true, used_cents: 420, monthly_limit_cents: 5000, resets_at: "2027-01-01T00:00:00Z" },
      },
      { planLabel: "Max 5x", now: NOW },
    );

    expect(snap).not.toBeNull();
    expect(snap?.status).toBe("ok");
    expect(snap?.planLabel).toBe("Max 5x");
    expect(snap?.sourceLabel).toBe("/usage");
    expect(snap?.pools[0]?.windows).toHaveLength(3);
    expect(snap?.pools[0]?.windows[0]).toMatchObject({
      kind: "5h",
      usedPercent: 38,
      displayMode: "used",
    });
    expect(snap?.pools[0]?.windows[2]).toMatchObject({
      kind: "model",
      label: "Current week (Sonnet only)",
      usedPercent: 22,
    });
    expect(snap?.extra).toMatchObject({
      label: "Usage credits",
      value: "$4.20 / $50.00",
      tone: "neutral",
    });
  });

  it("T7: should classify apiKey and loggedIn: false cleanly", async () => {
    const apiKeySnap = await collectClaudeUsage({
      spec: CLAUDE_SPEC,
      runCommand: makeRunner(() => okResult(JSON.stringify({ loggedIn: true, authMethod: "apiKey" }))),
      timeoutMs: 5_000,
      now: NOW,
    });
    expect(apiKeySnap.status).toBe("api_key");
    expect(apiKeySnap.guidance).toContain("Anthropic Console");

    const loggedOutSnap = await collectClaudeUsage({
      spec: CLAUDE_SPEC,
      runCommand: makeRunner(() => okResult(JSON.stringify({ loggedIn: false }))),
      timeoutMs: 5_000,
      now: NOW,
    });
    expect(loggedOutSnap.status).toBe("unauthenticated");
    expect(loggedOutSnap.guidance).toContain("claude auth login");
  });
});

describe("opencode usage collector (T8)", () => {
  it("T8: should parse opencode stats JSON for localStats + BYOK vs OpenCode Go caps", async () => {
    const byokSnap = await collectOpencodeUsage({
      spec: OPENCODE_SPEC,
      runCommand: makeRunner((req) => {
        expect(req.command).toBe("opencode");
        expect(req.args).toContain("stats");
        return okResult(
          JSON.stringify({
            sessions: 12,
            inputTokens: 450_000,
            outputTokens: 82_000,
            totalTokens: 532_000,
            totalCost: 3.45,
            models: [
              { model: "anthropic/claude-sonnet-4-5", tokens: 380_000, cost: 2.8 },
              { model: "openai/gpt-5", tokens: 152_000, cost: 0.65 },
            ],
          }),
        );
      }),
      timeoutMs: 8_000,
      now: NOW,
    });

    expect(byokSnap.status).toBe("ok");
    expect(byokSnap.localStats).toMatchObject({
      periodLabel: "Last 7 days",
      sessions: 12,
      totalTokens: 532_000,
      estimatedCostUsd: 3.45,
    });
    expect(byokSnap.localStats?.topModels).toHaveLength(2);
    expect(byokSnap.extra).toMatchObject({
      label: "Gateway route",
      value: "BYOK · Local",
    });

    const tableFallbackSnap = await collectOpencodeUsage({
      spec: OPENCODE_SPEC,
      runCommand: makeRunner((req) => {
        if (req.args.includes("--json")) {
          return { exitCode: 1, stdout: "", stderr: "Unknown option: --json", timedOut: false, aborted: false, notFound: false };
        }
        return okResult(
          [
            "Sessions: 4",
            "Input tokens: 120,000",
            "Output tokens: 30,000",
            "Total cost: $1.25",
          ].join("\n"),
        );
      }),
      timeoutMs: 8_000,
      now: NOW,
    });
    expect(tableFallbackSnap.status).toBe("ok");
    expect(tableFallbackSnap.localStats).toMatchObject({
      sessions: 4,
      inputTokens: 120_000,
      outputTokens: 30_000,
      estimatedCostUsd: 1.25,
    });
  });

  it("should parse real agy CLI command.data.groups snake_case schema without false-matching 429 in numbers/glog or epoch-0 reset_time", async () => {
    const realAgyStdout = JSON.stringify({
      conversation_id: "",
      status: "SUCCESS",
      response:
        "Gemini Models\tWeekly Limit Remaining\t46%\t2026-12-08T11:40:55Z\nGemini Models\tFive Hour Limit Remaining\t47%\t2026-12-02T17:00:07Z\n",
      command: {
        name: "usage",
        data: {
          groups: [
            {
              name: "Gemini Models",
              description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon",
              buckets: [
                {
                  id: "gemini-weekly",
                  name: "Weekly Limit Remaining",
                  window: "weekly",
                  remaining_fraction: 0.42974900913238525,
                  reset_time: "2026-12-08T11:40:55Z",
                },
                {
                  id: "gemini-5h",
                  name: "Five Hour Limit Remaining",
                  window: "5h",
                  remaining_fraction: 0.47239992022514343,
                  reset_time: "2026-12-02T17:00:07Z",
                },
              ],
            },
            {
              name: "Claude and GPT models",
              description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
              buckets: [
                {
                  id: "3p-weekly",
                  name: "Weekly Limit Remaining",
                  window: "weekly",
                  remaining_fraction: 1,
                  reset_time: "1970-01-01T00:00:00Z",
                },
                {
                  id: "3p-5h",
                  name: "Five Hour Limit Remaining",
                  window: "5h",
                  remaining_fraction: 1,
                  reset_time: "1970-01-01T00:00:00Z",
                },
              ],
            },
          ],
        },
      },
    });

    const snap = await collectAgyUsage({
      spec: AGY_SPEC,
      runCommand: makeRunner(() => ({
        exitCode: 0,
        stdout: realAgyStdout,
        stderr: "I1202 22:14:29.156525 42912 server.go:2949] Starting language server",
        timedOut: false,
        aborted: false,
        notFound: false,
      })),
      timeoutMs: 8_000,
      now: NOW,
    });

    expect(snap.status).toBe("ok");
    expect(snap.pools).toHaveLength(2);
    expect(snap.pools[0]).toMatchObject({
      id: "agy-gemini",
      label: "Gemini Models",
      subtitle: "Gemini 4 Neon, Gemini 4 Carbon",
    });
    expect(snap.pools[0]?.windows[0]).toMatchObject({
      id: "gemini-5h",
      kind: "5h",
      usedPercent: 53,
      displayMode: "remaining",
      resetsAt: "2026-12-02T17:00:07.000Z",
    });
    expect(snap.pools[0]?.windows[1]).toMatchObject({
      id: "gemini-weekly",
      kind: "weekly",
      usedPercent: 57,
      displayMode: "remaining",
      resetsAt: "2026-12-08T11:40:55.000Z",
    });
    expect(snap.pools[1]).toMatchObject({
      id: "agy-partner",
      label: "Claude and GPT models",
      subtitle: "Claude Opus 5.5, Claude Sonnet 5.5",
    });
    expect(snap.pools[1]?.windows[0]?.resetsAt).toBeNull();
    expect(snap.pools[1]?.windows[1]?.resetsAt).toBeNull();
  });

  it("should parse real opencode stats box-table output with K/M suffixes and MODEL USAGE blocks", async () => {
    const realBoxTable = [
      "[claude-mem] OpenCode plugin loading (directory: /tmp/demo)",
      "┌────────────────────────────────────────────────────────┐",
      "│                       OVERVIEW                         │",
      "├────────────────────────────────────────────────────────┤",
      "│Sessions                                             81 │",
      "│Messages                                            212 │",
      "│Days                                                  7 │",
      "└────────────────────────────────────────────────────────┘",
      "┌────────────────────────────────────────────────────────┐",
      "│                    COST & TOKENS                       │",
      "├────────────────────────────────────────────────────────┤",
      "│Total Cost                                        $0.00 │",
      "│Input                                              1.6M │",
      "│Output                                            31.5K │",
      "└────────────────────────────────────────────────────────┘",
      "┌────────────────────────────────────────────────────────┐",
      "│                      MODEL USAGE                       │",
      "├────────────────────────────────────────────────────────┤",
      "│ opencode/big-pickle                                    │",
      "│  Messages                                          141 │",
      "│  Input Tokens                                     1.6M │",
      "│  Output Tokens                                   60.8K │",
      "│  Cost                                          $0.0000 │",
      "├────────────────────────────────────────────────────────┤",
      "│ opencode-go/hy4-flash-free                             │",
      "│  Messages                                            1 │",
      "│  Input Tokens                                        0 │",
      "│  Output Tokens                                       0 │",
      "│  Cost                                          $0.0000 │",
      "└────────────────────────────────────────────────────────┘",
    ].join("\n");

    const snap = await collectOpencodeUsage({
      spec: OPENCODE_SPEC,
      runCommand: makeRunner((req) => {
        if (req.args.includes("--json")) {
          return { exitCode: 1, stdout: "", stderr: "Unknown option: --json", timedOut: false, aborted: false, notFound: false };
        }
        return okResult(realBoxTable);
      }),
      timeoutMs: 8_000,
      now: NOW,
    });

    expect(snap.status).toBe("ok");
    expect(snap.localStats).toMatchObject({
      periodLabel: "Last 7 days",
      sessions: 81,
      inputTokens: 1_600_000,
      outputTokens: 31_500,
      totalTokens: 1_631_500,
      estimatedCostUsd: 0,
    });
    expect(snap.localStats?.topModels[0]).toMatchObject({
      model: "opencode/big-pickle",
      tokens: 1_660_800,
    });
  });

  it("should label agy as Antigravity in defaultShortLabel and normalize legacy cached snapshots", () => {
    expect(defaultShortLabel("agy", "Google Antigravity")).toBe("Antigravity");
    const sanitized = sanitizeSnapshot({
      harnessId: "agy",
      label: "Google Antigravity",
      shortLabel: "agy",
      status: "ok",
      planLabel: null,
      sourceLabel: "agy usage",
      fetchedAt: NOW(),
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [],
      extra: null,
      localStats: null,
    });
    expect(sanitized.shortLabel).toBe("Antigravity");
  });
});

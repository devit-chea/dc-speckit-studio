import type { AgentSpec } from "../../agents.js";
import { scrubSecrets } from "../scrub.js";
import {
  clampPercent,
  defaultShortLabel,
  nonNegInt,
  nonNegNumber,
  normalizeIsoTimestamp,
  sanitizeSnapshot,
  type ExtraAllowance,
  type HarnessUsageSnapshot,
  type LocalUsageModelEntry,
  type LocalUsageSummary,
  type UsagePool,
  type UsageWindow,
} from "../types.js";
import type { CollectorInput } from "./agy.js";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function baseOpencodeSnapshot(spec: AgentSpec, overrides: Partial<HarnessUsageSnapshot>): HarnessUsageSnapshot {
  return sanitizeSnapshot({
    harnessId: spec.id,
    label: spec.label,
    shortLabel: defaultShortLabel(spec.id, spec.label),
    status: "ok",
    planLabel: null,
    sourceLabel: "opencode stats",
    fetchedAt: null,
    isStale: false,
    retryAfterSeconds: null,
    statusMessage: null,
    guidance: null,
    pools: [],
    extra: null,
    localStats: null,
    ...overrides,
  });
}

function parseJsonStats(root: Record<string, unknown>): {
  localStats: LocalUsageSummary;
  pools: UsagePool[];
  planLabel: string | null;
  extra: ExtraAllowance | null;
  sourceLabel: string;
} {
  const rawModels = Array.isArray(root.models) ? root.models : Array.isArray(root.topModels) ? root.topModels : [];
  const topModels: LocalUsageModelEntry[] = [];
  for (const item of rawModels) {
    const rec = asRecord(item);
    if (!rec) continue;
    const model = asString(rec.model) ?? asString(rec.name) ?? asString(rec.id);
    if (!model) continue;
    const tokens = nonNegInt(rec.tokens ?? rec.totalTokens);
    const costUsd = nonNegNumber(rec.cost ?? rec.costUsd ?? rec.estimatedCostUsd);
    topModels.push({
      model,
      ...(tokens !== undefined ? { tokens } : {}),
      ...(costUsd !== undefined ? { costUsd } : {}),
    });
  }
  topModels.sort((a, b) => (b.tokens ?? b.costUsd ?? 0) - (a.tokens ?? a.costUsd ?? 0));

  const tokensObj = asRecord(root.tokens);
  const inputTokens = nonNegInt(root.inputTokens ?? root.input_tokens ?? tokensObj?.input);
  const outputTokens = nonNegInt(root.outputTokens ?? root.output_tokens ?? tokensObj?.output);
  const totalTokens =
    nonNegInt(root.totalTokens ?? root.total_tokens ?? tokensObj?.total) ??
    (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);
  const estimatedCostUsd = nonNegNumber(root.totalCost ?? root.estimatedCostUsd ?? root.costUsd ?? root.cost);
  const sessions = nonNegInt(root.sessions ?? root.sessionCount);

  const localStats: LocalUsageSummary = {
    periodLabel: "Last 7 days",
    ...(sessions !== undefined ? { sessions } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
    topModels: topModels.slice(0, 5),
  };

  const pools: UsagePool[] = [];
  const goQuota = asRecord(root.go) ?? asRecord(root.quota);
  if (goQuota) {
    const windows: UsageWindow[] = [];
    const burst = asRecord(goQuota.fiveHour ?? goQuota.burst);
    if (burst && typeof burst.usedPercent === "number") {
      windows.push({
        id: "opencode-5h",
        label: "5-hour burst window",
        kind: "5h",
        usedPercent: clampPercent(burst.usedPercent),
        displayMode: "used",
        resetsAt: normalizeIsoTimestamp(burst.resetsAt),
      });
    }
    const weekly = asRecord(goQuota.weekly);
    if (weekly && typeof weekly.usedPercent === "number") {
      windows.push({
        id: "opencode-weekly",
        label: "Weekly cap",
        kind: "weekly",
        usedPercent: clampPercent(weekly.usedPercent),
        displayMode: "used",
        resetsAt: normalizeIsoTimestamp(weekly.resetsAt),
      });
    }
    const monthly = asRecord(goQuota.monthly);
    if (monthly && typeof monthly.usedPercent === "number") {
      windows.push({
        id: "opencode-monthly",
        label: "Monthly pool",
        kind: "monthly",
        usedPercent: clampPercent(monthly.usedPercent),
        displayMode: "used",
        resetsAt: normalizeIsoTimestamp(monthly.resetsAt),
        ...(asString(monthly.valueText) ? { valueText: asString(monthly.valueText)! } : {}),
      });
    }
    if (windows.length > 0) pools.push({ id: "opencode-gateway", windows });
  }

  const planLabel = asString(root.plan) ?? asString(root.planLabel) ?? (pools.length > 0 ? "OpenCode Go" : "Local / BYOK");
  const extra: ExtraAllowance | null =
    pools.length > 0
      ? asRecord(root.extraUsage)
        ? {
            label: "Extra Usage",
            value: asString(asRecord(root.extraUsage)?.value) ?? "Enabled",
            detail: asString(asRecord(root.extraUsage)?.detail) ?? "Pay-as-you-go fallback when Go caps are reached.",
            tone: "neutral",
          }
        : null
      : {
          label: "Gateway route",
          value: "BYOK · Local",
          detail: "Custom provider keys bypass OpenCode Go caps.",
          tone: "neutral",
        };

  return {
    localStats,
    pools,
    planLabel,
    extra,
    sourceLabel: pools.length > 0 ? "opencode.ai/go" : "opencode stats",
  };
}

function parseCompactCount(raw: string): number | undefined {
  const match = /^([\d,]+(?:\.\d+)?)\s*([KMB])?$/i.exec(raw.trim());
  if (!match?.[1]) return undefined;
  const base = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(base) || base < 0) return undefined;
  const suffix = match[2]?.toUpperCase();
  const multiplier = suffix === "B" ? 1_000_000_000 : suffix === "M" ? 1_000_000 : suffix === "K" ? 1_000 : 1;
  return Math.round(base * multiplier);
}

function parseIntMetric(text: string, regex: RegExp): number | undefined {
  const m = regex.exec(text);
  if (!m?.[1]) return undefined;
  return parseCompactCount(m[1]);
}

function parseMoneyMetric(text: string, regex: RegExp): number | undefined {
  const m = regex.exec(text);
  if (!m?.[1]) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function parseBoxModelUsage(stdout: string): LocalUsageModelEntry[] {
  const sectionIdx = stdout.indexOf("MODEL USAGE");
  if (sectionIdx === -1) return [];
  const after = stdout.slice(sectionIdx);
  const endIdx = after.indexOf("TOOL USAGE");
  const block = endIdx === -1 ? after : after.slice(0, endIdx);

  const entries: LocalUsageModelEntry[] = [];
  let current: { model: string; input: number; output: number; hasTokens: boolean; costUsd?: number } | null = null;

  const flush = () => {
    if (!current) return;
    entries.push({
      model: current.model,
      ...(current.hasTokens ? { tokens: current.input + current.output } : {}),
      ...(current.costUsd !== undefined ? { costUsd: current.costUsd } : {}),
    });
    current = null;
  };

  for (const rawLine of block.split(/\r?\n/)) {
    const inner = rawLine.replace(/^[\s│|]+|[\s│|]+$/g, "");
    if (!inner || /^[┌┐└┘├┤─]+$/.test(inner) || inner === "MODEL USAGE") continue;

    const inputMatch = /^Input\s+Tokens\s+([\d,.]+[KMB]?)$/i.exec(inner);
    if (inputMatch?.[1] && current) {
      const val = parseCompactCount(inputMatch[1]);
      if (val !== undefined) {
        current.input = val;
        current.hasTokens = true;
      }
      continue;
    }

    const outputMatch = /^Output\s+Tokens\s+([\d,.]+[KMB]?)$/i.exec(inner);
    if (outputMatch?.[1] && current) {
      const val = parseCompactCount(outputMatch[1]);
      if (val !== undefined) {
        current.output = val;
        current.hasTokens = true;
      }
      continue;
    }

    const costMatch = /^Cost\s+\$?([\d,]+(?:\.\d+)?)$/i.exec(inner);
    if (costMatch?.[1] && current) {
      const val = Number(costMatch[1].replace(/,/g, ""));
      if (Number.isFinite(val) && val >= 0) current.costUsd = val;
      continue;
    }

    if (/^(?:Messages|Cache\s+Read|Cache\s+Write)\s+/i.test(inner)) continue;

    // Provider/model header line (e.g. "opencode/big-pickle")
    if (/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(inner)) {
      flush();
      current = { model: inner, input: 0, output: 0, hasTokens: false };
    }
  }
  flush();

  entries.sort((a, b) => (b.tokens ?? b.costUsd ?? 0) - (a.tokens ?? a.costUsd ?? 0));
  return entries.slice(0, 5);
}

function parseTextStats(stdout: string): LocalUsageSummary | null {
  // Scope summary metrics before MODEL USAGE so per-model "Input Tokens"/"Cost" don't shadow overview totals.
  const summarySection = stdout.includes("MODEL USAGE") ? stdout.slice(0, stdout.indexOf("MODEL USAGE")) : stdout;
  const sessions =
    parseIntMetric(summarySection, /(?:^|[│|])\s*sessions?\s*[:│|]\s*([\d,.]+[KMB]?)/im) ??
    parseIntMetric(summarySection, /(?:^|[│|])\s*sessions?\s{2,}([\d,.]+[KMB]?)\s*(?:[│|]|$)/im);
  const inputTokens =
    parseIntMetric(summarySection, /(?:^|[│|])\s*input(?:\s+tokens?)?\s*[:│|]\s*([\d,.]+[KMB]?)/im) ??
    parseIntMetric(summarySection, /(?:^|[│|])\s*input(?:\s+tokens?)?\s{2,}([\d,.]+[KMB]?)\s*(?:[│|]|$)/im);
  const outputTokens =
    parseIntMetric(summarySection, /(?:^|[│|])\s*output(?:\s+tokens?)?\s*[:│|]\s*([\d,.]+[KMB]?)/im) ??
    parseIntMetric(summarySection, /(?:^|[│|])\s*output(?:\s+tokens?)?\s{2,}([\d,.]+[KMB]?)\s*(?:[│|]|$)/im);
  const totalTokens =
    parseIntMetric(summarySection, /(?:^|[│|])\s*total\s+tokens?\s*[:│|]\s*([\d,.]+[KMB]?)/im) ??
    parseIntMetric(summarySection, /(?:^|[│|])\s*total\s+tokens?\s{2,}([\d,.]+[KMB]?)\s*(?:[│|]|$)/im) ??
    (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined);
  const estimatedCostUsd =
    parseMoneyMetric(summarySection, /(?:^|[│|])\s*(?:total\s+)?cost\s*[:│|]\s*\$?([\d,]+(?:\.\d+)?)/im) ??
    parseMoneyMetric(summarySection, /(?:^|[│|])\s*total\s+cost\s{2,}\$?([\d,]+(?:\.\d+)?)\s*(?:[│|]|$)/im);

  const topModels = parseBoxModelUsage(stdout);

  if (
    sessions === undefined &&
    inputTokens === undefined &&
    outputTokens === undefined &&
    totalTokens === undefined &&
    estimatedCostUsd === undefined &&
    topModels.length === 0
  ) {
    return null;
  }

  return {
    periodLabel: "Last 7 days",
    ...(sessions !== undefined ? { sessions } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}),
    topModels,
  };
}

export async function collectOpencodeUsage({
  spec,
  runCommand,
  timeoutMs,
  now,
  signal,
}: CollectorInput): Promise<HarnessUsageSnapshot> {
  const jsonRes = await runCommand({
    command: spec.command,
    args: ["stats", "--days", "7", "--models", "5", "--json"],
    timeoutMs,
    signal,
  });

  if (jsonRes.notFound) {
    return baseOpencodeSnapshot(spec, {
      status: "not_installed",
      statusMessage: `${spec.label} CLI (${spec.command}) is not installed.`,
      guidance: spec.installHint ?? "Install opencode and ensure it is on PATH.",
    });
  }

  if (jsonRes.timedOut) {
    return baseOpencodeSnapshot(spec, {
      status: "error",
      statusMessage: "opencode stats check timed out.",
      guidance: "Click Refresh to retry.",
    });
  }

  if (jsonRes.exitCode === 0 && jsonRes.stdout.trim()) {
    try {
      const parsed = asRecord(JSON.parse(jsonRes.stdout));
      if (parsed) {
        const normalized = parseJsonStats(parsed);
        return baseOpencodeSnapshot(spec, {
          status: "ok",
          planLabel: normalized.planLabel,
          sourceLabel: normalized.sourceLabel,
          fetchedAt: now(),
          pools: normalized.pools,
          extra: normalized.extra,
          localStats: normalized.localStats,
        });
      }
    } catch {
      // Fall through to text parsing
    }
  }

  // Fallback for opencode builds where `--json` is unsupported or plain text is emitted
  const textRes =
    jsonRes.exitCode !== 0
      ? await runCommand({
          command: spec.command,
          args: ["stats", "--days", "7", "--models", "5"],
          timeoutMs,
          signal,
        })
      : jsonRes;

  if (textRes.timedOut) {
    return baseOpencodeSnapshot(spec, {
      status: "error",
      statusMessage: "opencode stats check timed out.",
      guidance: "Click Refresh to retry.",
    });
  }

  if (textRes.exitCode !== 0 && !textRes.stdout.trim()) {
    return baseOpencodeSnapshot(spec, {
      status: "error",
      statusMessage: scrubSecrets(textRes.stderr.trim() || textRes.errorMessage || `Exited with ${textRes.exitCode}`),
      guidance: "Click Refresh to retry.",
    });
  }

  const localStats = parseTextStats(textRes.stdout);
  if (!localStats) {
    return baseOpencodeSnapshot(spec, {
      status: "partial",
      planLabel: "Local / BYOK",
      fetchedAt: now(),
      statusMessage: "No local opencode usage recorded in the last 7 days.",
      guidance: "Start an opencode turn or connect OpenCode Go to see usage.",
      extra: {
        label: "Gateway route",
        value: "BYOK · Local",
        detail: "Custom provider keys bypass OpenCode Go caps.",
        tone: "neutral",
      },
    });
  }

  return baseOpencodeSnapshot(spec, {
    status: "ok",
    planLabel: "Local / BYOK",
    fetchedAt: now(),
    localStats,
    extra: {
      label: "Gateway route",
      value: "BYOK · Local",
      detail: "Custom provider keys bypass OpenCode Go caps.",
      tone: "neutral",
    },
  });
}

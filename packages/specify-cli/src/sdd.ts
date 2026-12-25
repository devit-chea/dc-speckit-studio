import type { Envelope } from "./types.js";

/** Core Spec Kit daily SDD slash commands (in typical workflow order). */
export const SDD_COMMANDS = [
  { slug: "constitution", command: "speckit.constitution", summary: "Establish or update project principles (.specify/memory/constitution.md)" },
  { slug: "specify", command: "speckit.specify", summary: "Create or update a feature specification (spec.md)" },
  { slug: "clarify", command: "speckit.clarify", summary: "Clarify underspecified areas in the current specification" },
  { slug: "plan", command: "speckit.plan", summary: "Create the technical implementation plan (plan.md)" },
  { slug: "checklist", command: "speckit.checklist", summary: "Generate a requirements-quality checklist" },
  { slug: "tasks", command: "speckit.tasks", summary: "Break the implementation plan into actionable tasks (tasks.md)" },
  { slug: "analyze", command: "speckit.analyze", summary: "Check cross-artifact consistency across spec, plan, and tasks" },
  { slug: "implement", command: "speckit.implement", summary: "Execute tasks and implement the feature" },
  { slug: "converge", command: "speckit.converge", summary: "Assess implementation against artifacts and append remaining work" },
] as const;

export const FEATURE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const COMMAND_NAME_RE = /^speckit\.[a-z0-9-]+(?:\.[a-z0-9-]+)?$/;
export const SIMPLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

export interface TaskItem {
  line: number;
  done: boolean;
  id?: string;
  text: string;
}

export interface TasksSummary {
  total: number;
  completed: number;
  remaining: number;
  items: TaskItem[];
}

const TASK_LINE_RE = /^\s*-\s+\[([ xX])\]\s+(.+?)\s*$/;
const TASK_ID_RE = /^(T\d+[A-Za-z]?)\b\s*(.*)$/;

export function parseTasksMarkdown(content: string): TasksSummary {
  const items: TaskItem[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = TASK_LINE_RE.exec(lines[i]!);
    if (!m) continue;
    const done = m[1]!.toLowerCase() === "x";
    const raw = m[2]!;
    const idMatch = TASK_ID_RE.exec(raw);
    items.push({
      line: i + 1,
      done,
      ...(idMatch ? { id: idMatch[1]!, text: idMatch[2]! || raw } : { text: raw }),
    });
  }
  const completed = items.filter((t) => t.done).length;
  return { total: items.length, completed, remaining: items.length - completed, items };
}

export interface TransientWorkflowOptions {
  kind: "command" | "prompt";
  command?: string;
  integration: string;
  model?: string;
  reasoningEffort?: string;
  contextSize?: string;
  capture: boolean;
  timeout?: number;
}

/** Build a safe 1-step transient Spec Kit workflow YAML for invoking a command or prompt. */
export function buildTransientWorkflowYaml(opts: TransientWorkflowOptions): string {
  const q = (s: string) => JSON.stringify(s);
  const wfId =
    opts.kind === "command"
      ? `sdd-${(opts.command ?? "cmd").replace(/[^a-z0-9-]+/g, "-")}`
      : "sdd-prompt";
  const lines = [
    `schema_version: "1.0"`,
    `workflow:`,
    `  id: ${q(wfId)}`,
    `  name: ${q(opts.kind === "command" ? `Run ${opts.command}` : "Run prompt")}`,
    `  version: "1.0.0"`,
    `inputs:`,
    opts.kind === "command"
      ? `  args:\n    type: string\n    default: ""`
      : `  prompt:\n    type: string\n    required: true`,
    `steps:`,
    `  - id: run`,
  ];
  if (opts.kind === "command") {
    lines.push(`    command: ${q(opts.command!)}`);
  } else {
    lines.push(`    type: prompt`);
    lines.push(`    prompt: "{{ inputs.prompt }}"`);
  }
  lines.push(`    integration: ${q(opts.integration)}`);
  if (opts.model) lines.push(`    model: ${q(opts.model)}`);
  if (opts.reasoningEffort) lines.push(`    reasoning_effort: ${q(opts.reasoningEffort)}`);
  if (opts.contextSize) lines.push(`    context_size: ${q(opts.contextSize)}`);
  if (opts.capture) {
    lines.push(`    capture: true`);
    if (opts.timeout !== undefined) lines.push(`    timeout: ${opts.timeout}`);
  }
  if (opts.kind === "command") {
    lines.push(`    input:`);
    lines.push(`      args: "{{ inputs.args }}"`);
  }
  return lines.join("\n") + "\n";
}

export function extractAssistantText(env: Envelope): string {
  if (env.format === "json" && env.data && typeof env.data === "object") {
    const d = env.data as Record<string, unknown>;
    if (typeof d["stdout"] === "string" && d["stdout"].trim()) return d["stdout"].trim();
    if (typeof d["output"] === "string" && d["output"].trim()) return d["output"].trim();
    return JSON.stringify(env.data, null, 2);
  }
  return (env.stdout || env.stderr || env.error?.message || "").trim();
}

export type SpecifyScriptKind = "sh" | "ps" | "py";

export function defaultScriptForHost(): "sh" | "ps" {
  return process.platform === "win32" ? "ps" : "sh";
}

/** Build non-interactive `specify init --here ...` arguments. */
export function buildInitHereArgs(opts: { script?: SpecifyScriptKind; integration?: string } = {}): string[] {
  const script = opts.script ?? defaultScriptForHost();
  return [
    "init",
    "--here",
    "--force",
    "--non-interactive",
    "--ignore-agent-tools",
    "--script",
    script,
    ...(opts.integration ? ["--integration", opts.integration] : []),
  ];
}

/** Build non-interactive `specify integration install --force ...` arguments. */
export function buildIntegrationInstallArgs(
  integration: string,
  opts: { script?: SpecifyScriptKind } = {},
): string[] {
  const script = opts.script ?? defaultScriptForHost();
  return ["integration", "install", "--force", "--script", script, integration];
}

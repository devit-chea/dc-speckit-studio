import type { SddPhase } from "@speckit-studio/client/browser";
import type { FeatureSummary, SddStatusData } from "./sdd-status";
import type { WorkspaceDoc } from "../routes";

export interface StageMeta {
  id: SddPhase;
  label: string;
  tagline: string;
  targetFile?: "constitution" | "spec.md" | "plan.md" | "tasks.md";
  starters: string[];
  helper?: "new-feature" | "setup-plan" | "setup-tasks" | "prerequisites";
}

export const STAGES: StageMeta[] = [
  {
    id: "constitution",
    label: "Constitution",
    tagline: "Set core architecture rules, testing discipline, and non-negotiable constraints.",
    targetFile: "constitution",
    starters: [
      "Establish strict TypeScript, test-first, and security principles",
      "Add performance & observability guardrails",
    ],
  },
  {
    id: "specify",
    label: "Specify",
    tagline: "Turn a feature idea into clear user stories, acceptance criteria, and edge cases.",
    targetFile: "spec.md",
    helper: "new-feature",
    starters: [
      "Define user stories, acceptance criteria, and edge cases",
      "Clarify non-goals and failure modes in spec.md",
    ],
  },
  {
    id: "clarify",
    label: "Clarify",
    tagline: "Surface hidden assumptions and resolve open questions before designing.",
    targetFile: "spec.md",
    starters: [
      "Identify top 5 ambiguities in spec.md",
      "Check auth, concurrency, and error-handling edge cases",
    ],
  },
  {
    id: "plan",
    label: "Plan",
    tagline: "Translate the spec into data models, API contracts, and technical architecture.",
    targetFile: "plan.md",
    helper: "setup-plan",
    starters: [
      "Design clean modular architecture, data model, and API contracts",
      "Keep dependencies minimal and document tradeoffs",
    ],
  },
  {
    id: "checklist",
    label: "Checklist",
    tagline: "Generate a domain-specific quality & readiness checklist for the feature.",
    targetFile: "plan.md",
    starters: [
      "Generate API security, UX, and edge-case readiness checklist",
      "Audit requirements completeness before task breakdown",
    ],
  },
  {
    id: "tasks",
    label: "Tasks",
    tagline: "Break the plan into ordered, testable, parallelizable items in tasks.md.",
    targetFile: "tasks.md",
    helper: "setup-tasks",
    starters: [
      "Break plan.md into ordered vertical slices with [P] parallel markers",
      "Include verification and test tasks for every user story",
    ],
  },
  {
    id: "analyze",
    label: "Analyze",
    tagline: "Cross-check constitution, spec, plan, and tasks for drift or missing coverage.",
    targetFile: "tasks.md",
    helper: "prerequisites",
    starters: [
      "Check consistency across constitution, spec, plan, and tasks",
      "Find requirements missing corresponding tasks",
    ],
  },
  {
    id: "implement",
    label: "Implement",
    tagline: "Execute open tasks in tasks.md and update checkboxes as code lands.",
    targetFile: "tasks.md",
    helper: "prerequisites",
    starters: [
      "Implement the next open tasks and run tests",
      "Complete Phase 1 setup and foundational tasks",
    ],
  },
  {
    id: "converge",
    label: "Converge",
    tagline: "Verify implementation against the spec and append any remaining polish tasks.",
    targetFile: "tasks.md",
    starters: [
      "Audit implementation against spec.md acceptance criteria",
      "Check edge cases, tests, and documentation gaps",
    ],
  },
];

export const INTEGRATION_OPTIONS = [
  { value: "auto", label: "Auto-detect" },
  { value: "claude", label: "claude" },
  { value: "copilot", label: "copilot" },
  { value: "codex", label: "codex" },
  { value: "cursor-agent", label: "cursor-agent" },
  { value: "opencode", label: "opencode" },
  { value: "agy", label: "agy" },
];

export function stageCompleted(stage: SddPhase, status: SddStatusData | null, activeFeature: FeatureSummary | null): boolean {
  if (!status) return false;
  const files = activeFeature?.files ?? [];
  switch (stage) {
    case "constitution":
      return status.hasConstitution;
    case "specify":
      return files.includes("spec.md");
    case "clarify":
      return files.includes("spec.md") && files.includes("plan.md");
    case "plan":
      return files.includes("plan.md");
    case "checklist":
      return files.some((f) => f.includes("checklist"));
    case "tasks":
      return files.includes("tasks.md");
    case "analyze":
      return Boolean(activeFeature?.tasks && activeFeature.tasks.completed > 0);
    case "implement":
      return Boolean(activeFeature?.tasks && activeFeature.tasks.total > 0 && activeFeature.tasks.remaining === 0);
    case "converge":
      return false;
  }
}

export function computeNextRecommendation(
  status: SddStatusData | null,
  activeFeature: FeatureSummary | null,
): { phase: SddPhase; title: string; detail: string } {
  if (!status?.hasConstitution) {
    return {
      phase: "constitution",
      title: "Establish project constitution",
      detail: "Create .specify/memory/constitution.md so every feature plan respects your engineering standards.",
    };
  }
  if (!activeFeature) {
    const hasExistingSpecs = (status?.features.length ?? 0) > 0;
    return {
      phase: "specify",
      title: hasExistingSpecs ? "Start a new feature spec" : "Start your first feature spec",
      detail: hasExistingSpecs
        ? "No spec selected yet — start a new one with /speckit.specify or pick an existing spec above."
        : "Describe what you want to build with /speckit.specify or create a feature folder directly.",
    };
  }
  if (!activeFeature.files.includes("spec.md")) {
    return {
      phase: "specify",
      title: `Author spec.md for ${activeFeature.id}`,
      detail: "Capture user stories, acceptance criteria, and constraints before planning.",
    };
  }
  if (!activeFeature.files.includes("plan.md")) {
    return {
      phase: "plan",
      title: `Architect plan.md for ${activeFeature.id}`,
      detail: "spec.md is ready — generate the technical plan, data model, and contracts.",
    };
  }
  if (!activeFeature.files.includes("tasks.md")) {
    return {
      phase: "tasks",
      title: `Generate tasks.md for ${activeFeature.id}`,
      detail: "plan.md is ready — break architecture down into ordered executable tasks.",
    };
  }
  if (activeFeature.tasks && activeFeature.tasks.remaining > 0) {
    return {
      phase: "implement",
      title: `${activeFeature.tasks.remaining} open task${activeFeature.tasks.remaining === 1 ? "" : "s"} in ${activeFeature.id}`,
      detail: `${activeFeature.tasks.completed}/${activeFeature.tasks.total} completed — run /speckit.implement or refine tasks in Spaces.`,
    };
  }
  return {
    phase: "converge",
    title: `Verify & converge ${activeFeature.id}`,
    detail: "Tasks are complete — run /speckit.converge and verify tests/build before shipping.",
  };
}

export type RunKind = "phase" | "custom" | "prompt";

export const HELPER_LABELS: Record<NonNullable<StageMeta["helper"]>, string> = {
  "new-feature": "New feature",
  "setup-plan": "Run setup-plan",
  "setup-tasks": "Run setup-tasks",
  prerequisites: "Check prerequisites",
};

export function stageTargetDoc(stage: StageMeta, activeFeature: FeatureSummary | null): WorkspaceDoc | undefined {
  if (stage.targetFile === "constitution") return { kind: "constitution" };
  if (stage.targetFile && activeFeature) {
    return { kind: "feature", feature: activeFeature.id, file: stage.targetFile };
  }
  return undefined;
}

export function jobStatusVariant(status: string): "success" | "error" | "info" {
  if (status === "succeeded") return "success";
  if (status === "failed" || status === "cancelled" || status === "timeout" || status === "interrupted") return "error";
  return "info";
}

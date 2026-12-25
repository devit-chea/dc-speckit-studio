import type { PlanEntry } from "./types";

export interface PlanProgress {
  doneCount: number;
  total: number;
  /** The entry the agent is on: the first in progress, else the first pending; null when all done. */
  currentEntry: PlanEntry | null;
}

export function planProgress(plan: PlanEntry[]): PlanProgress {
  return {
    doneCount: plan.filter((entry) => entry.status === "completed").length,
    total: plan.length,
    currentEntry: plan.find((entry) => entry.status === "in_progress") ?? plan.find((entry) => entry.status === "pending") ?? null,
  };
}

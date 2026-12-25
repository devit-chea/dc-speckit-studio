import { describe, expect, it } from "vitest";
import { planProgress } from "./plan-progress";
import type { PlanEntry } from "./types";

const entry = (content: string, status: PlanEntry["status"]): PlanEntry => ({ content, status, priority: "medium" });

describe("planProgress", () => {
  it("should count completed entries and point at the one in progress", () => {
    const plan = [entry("a", "completed"), entry("b", "pending"), entry("c", "in_progress")];
    expect(planProgress(plan)).toEqual({ doneCount: 1, total: 3, currentEntry: plan[2] });
  });

  it("should fall back to the first pending entry when nothing is in progress", () => {
    const plan = [entry("a", "completed"), entry("b", "pending")];
    expect(planProgress(plan).currentEntry).toBe(plan[1]);
  });

  it("should have no current entry when everything is done or the plan is empty", () => {
    expect(planProgress([entry("a", "completed")]).currentEntry).toBeNull();
    expect(planProgress([])).toEqual({ doneCount: 0, total: 0, currentEntry: null });
  });
});

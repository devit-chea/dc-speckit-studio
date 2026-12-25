import { describe, expect, it } from "vitest";
import { phaseCommand } from "./phase-commands";

describe("phaseCommand", () => {
  it("should use the agent's own command name when it advertises one", () => {
    expect(phaseCommand("plan", [{ name: "speckit-plan", description: "" }])).toBe("/speckit-plan");
  });

  it("should fall back to Spec Kit's dotted name", () => {
    expect(phaseCommand("tasks", [{ name: "grill-me", description: "" }])).toBe("/speckit.tasks");
  });
});

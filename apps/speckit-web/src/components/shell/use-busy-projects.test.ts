import { describe, expect, it } from "vitest";
import { collectBusyProjectIds } from "./use-busy-projects";

describe("collectBusyProjectIds", () => {
  it("combines busy ACP sessions and instant local activity", () => {
    const sessions = [
      { projectId: "delta", isBusy: true },
      { projectId: "epsilon", isBusy: false },
    ];
    const localBusy = new Map([["zeta", true], ["beta", false]]);

    const busy = collectBusyProjectIds(sessions, localBusy);
    expect([...busy].sort()).toEqual(["delta", "zeta"]);
  });
});

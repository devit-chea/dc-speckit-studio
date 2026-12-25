import { describe, expect, it } from "vitest";
import { RestProjectResolver } from "../src/projects.js";

/** A speckit-rest stand-in whose project list can change between calls. */
function fakeRest(initial: { id: string; path: string }[]) {
  const state = { projects: initial, calls: 0 };
  const fetchImpl = (async () => {
    state.calls += 1;
    return new Response(JSON.stringify({ ok: true, projects: state.projects }), { status: 200 });
  }) as unknown as typeof fetch;
  return { state, fetchImpl };
}

describe("RestProjectResolver", () => {
  it("should find a project added after the list was cached", async () => {
    const rest = fakeRest([{ id: "alpha", path: "/p/alpha" }]);
    const resolver = new RestProjectResolver("http://rest", rest.fetchImpl);
    expect(await resolver.resolve("t", "alpha")).toEqual({ id: "alpha", path: "/p/alpha" });

    rest.state.projects = [...rest.state.projects, { id: "beta", path: "/p/beta" }];
    expect(await resolver.resolve("t", "beta")).toEqual({ id: "beta", path: "/p/beta" });
  });

  it("should serve known projects from the cache without asking speckit-rest again", async () => {
    const rest = fakeRest([{ id: "alpha", path: "/p/alpha" }]);
    const resolver = new RestProjectResolver("http://rest", rest.fetchImpl);
    await resolver.resolve("t", "alpha");
    await resolver.resolve("t", "alpha");
    expect(rest.state.calls).toBe(1);
  });

  it("should return null for a project speckit-rest does not have, after one fresh lookup", async () => {
    const rest = fakeRest([{ id: "alpha", path: "/p/alpha" }]);
    const resolver = new RestProjectResolver("http://rest", rest.fetchImpl);
    await resolver.resolve("t", "alpha");
    expect(await resolver.resolve("t", "missing")).toBeNull();
    expect(rest.state.calls).toBe(2);
  });
});

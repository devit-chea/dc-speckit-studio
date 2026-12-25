import { describe, expect, it } from "vitest";
import { canAddProject, describePathCheck, folderBreadcrumbs } from "./project-path-check";

describe("describePathCheck", () => {
  it("should show nothing while the path is empty or being checked", () => {
    expect(describePathCheck(null)).toBeUndefined();
  });

  it("should show the resolved path and id when the folder can be added", () => {
    expect(describePathCheck({ status: "ready", resolvedPath: "/Users/me/app", id: "app" })).toEqual({
      type: "success",
      message: "Will be added as “app” from /Users/me/app",
    });
  });

  it("should warn when the folder is already a project", () => {
    const existing = { id: "app", path: "/Users/me/app", root: "/Users/me/app", initialized: true };
    expect(describePathCheck({ status: "already_added", resolvedPath: "/Users/me/app", id: "app", existing })).toEqual({
      type: "warning",
      message: "Already added as “app”",
    });
  });

  it("should show the server's reason when the folder cannot be added", () => {
    const check = { status: "invalid", resolvedPath: "/x", problem: { code: "missing_specify_dir", message: "No .specify" } } as const;
    expect(describePathCheck(check)).toEqual({ type: "error", message: "No .specify" });
  });
});

describe("canAddProject", () => {
  it("should allow adding only a ready check", () => {
    expect(canAddProject({ status: "ready", resolvedPath: "/a", id: "a" })).toBe(true);
    expect(canAddProject({ status: "invalid", resolvedPath: null, problem: { code: "x", message: "x" } })).toBe(false);
    expect(canAddProject(null)).toBe(false);
  });
});

describe("folderBreadcrumbs", () => {
  it("should build one crumb per folder from the root", () => {
    expect(folderBreadcrumbs("/Users/me/repos")).toEqual([
      { label: "/", path: "/" },
      { label: "Users", path: "/Users" },
      { label: "me", path: "/Users/me" },
      { label: "repos", path: "/Users/me/repos" },
    ]);
  });

  it("should return only the root crumb for the root folder", () => {
    expect(folderBreadcrumbs("/")).toEqual([{ label: "/", path: "/" }]);
  });
});

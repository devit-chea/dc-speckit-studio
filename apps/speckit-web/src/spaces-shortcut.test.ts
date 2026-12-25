import type { GroupInfo } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import { resolveSpacesShortcutHash } from "./app";

function makeGroup(id: string, initialized: boolean): GroupInfo {
  return {
    id,
    name: id,
    description: "",
    path: `/tmp/${id}`,
    initialized,
    members: [],
    createdAt: "2026-12-07T00:00:00.000Z",
    updatedAt: "2026-12-07T00:00:00.000Z",
  };
}

describe("resolveSpacesShortcutHash — US3", () => {
  const baseKey = { key: "s", metaKey: false, ctrlKey: false, altKey: false, target: null };

  it("should return project Spaces hash when pressing plain S on a project detail route", () => {
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "detail", projectId: "demo-app", section: "agent" },
        selectedProjectId: "demo-app",
        groups: [],
      }),
    ).toBe("#/projects/demo-app/spaces");

    expect(
      resolveSpacesShortcutHash({
        event: { ...baseKey, key: "S" },
        route: { page: "detail", projectId: "demo-app", section: "agent" },
        selectedProjectId: "demo-app",
        groups: [],
      }),
    ).toBe("#/projects/demo-app/spaces");
  });

  it("should return group Spaces hash when pressing plain S on an initialized group route", () => {
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "group", groupId: "commerce-stack", section: "agent" },
        selectedProjectId: null,
        groups: [makeGroup("commerce-stack", true)],
      }),
    ).toBe("#/groups/commerce-stack/spaces");
  });

  it("should return null when pressing the retired F key on project or group routes", () => {
    expect(
      resolveSpacesShortcutHash({
        event: { ...baseKey, key: "f" },
        route: { page: "detail", projectId: "demo-app", section: "agent" },
        selectedProjectId: "demo-app",
        groups: [],
      }),
    ).toBeNull();
    expect(
      resolveSpacesShortcutHash({
        event: { ...baseKey, key: "F" },
        route: { page: "group", groupId: "commerce-stack", section: "agent" },
        selectedProjectId: null,
        groups: [makeGroup("commerce-stack", true)],
      }),
    ).toBeNull();
  });

  it("should ignore S when modifier keys are held (Cmd/Ctrl/Alt)", () => {
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) {
      expect(
        resolveSpacesShortcutHash({
          event: { ...baseKey, ...mod },
          route: { page: "detail", projectId: "demo-app", section: "agent" },
          selectedProjectId: "demo-app",
          groups: [],
        }),
      ).toBeNull();
    }
  });

  it("should ignore S when typing inside editable elements", () => {
    for (const target of [
      { tagName: "INPUT" },
      { tagName: "TEXTAREA" },
      { tagName: "SELECT" },
      { tagName: "DIV", isContentEditable: true },
    ]) {
      expect(
        resolveSpacesShortcutHash({
          event: { ...baseKey, target: target as unknown as EventTarget },
          route: { page: "detail", projectId: "demo-app", section: "agent" },
          selectedProjectId: "demo-app",
          groups: [],
        }),
      ).toBeNull();
    }
  });

  it("should return null on uninitialized groups, share routes, or when no project is selected", () => {
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "group", groupId: "uninit-group", section: "agent" },
        selectedProjectId: null,
        groups: [makeGroup("uninit-group", false)],
      }),
    ).toBeNull();
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "login" },
        selectedProjectId: "demo-app",
        groups: [],
      }),
    ).toBeNull();
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "share", token: "fs_abc" },
        selectedProjectId: "demo-app",
        groups: [],
      }),
    ).toBeNull();
    expect(
      resolveSpacesShortcutHash({
        event: baseKey,
        route: { page: "detail", projectId: null, section: "agent" },
        selectedProjectId: null,
        groups: [],
      }),
    ).toBeNull();
  });
});

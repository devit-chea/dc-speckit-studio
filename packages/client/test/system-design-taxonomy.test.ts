import { describe, expect, it } from "vitest";
import {
  CAPACITY_WORKLOAD_MODELS,
  COMMUNICATION_MODE_CATALOG,
  DEPLOYMENT_NODE_KIND_CATALOG,
  ELEMENT_KIND_VALUES,
  ELEMENT_SUBTYPE_CATALOG,
  ELEMENT_SUBTYPE_VALUES,
  NFR_CATEGORY_CATALOG,
  SCALING_MODE_CATALOG,
  SYSTEM_PROFILES,
  getDefaultSubtypeForKind,
  getSubtypeMeta,
  getSubtypesForKind,
  isSubtypeValidForKind,
} from "../src/system-design-taxonomy.js";

const LEGACY_SUBTYPES = [
  "default",
  "web_app",
  "mobile_app",
  "api_gateway",
  "service",
  "worker",
  "database",
  "cache",
  "queue",
  "object_storage",
  "search_index",
  "ai_agent",
  "cdn",
  "load_balancer",
  "other",
] as const;

describe("system-design-taxonomy", () => {
  it("preserves 100% of legacy container subtypes for backward compatibility", () => {
    for (const subtype of LEGACY_SUBTYPES) {
      expect(ELEMENT_SUBTYPE_VALUES).toContain(subtype);
      expect(isSubtypeValidForKind("container", subtype)).toBe(true);
      expect(getSubtypeMeta(subtype)).toBeDefined();
    }
  });

  it("provides domain-specific subtypes for every C4 ElementKind", () => {
    for (const kind of ELEMENT_KIND_VALUES) {
      const subtypes = getSubtypesForKind(kind);
      expect(subtypes.length).toBeGreaterThanOrEqual(5);
      expect(isSubtypeValidForKind(kind, getDefaultSubtypeForKind(kind))).toBe(true);
    }
  });

  it("prioritizes profile-matching subtypes without hiding cross-domain subtypes", () => {
    const allContainer = getSubtypesForKind("container");
    const aiPrioritized = getSubtypesForKind("container", ["ai_ml_agentic"]);
    expect(aiPrioritized.length).toBe(allContainer.length);
    const topFive = aiPrioritized.slice(0, 6).map((s) => s.value);
    expect(topFive).toContain("ai_agent");
    expect(topFive).toContain("llm_runtime");
    expect(topFive).toContain("vector_store");
    expect(aiPrioritized.some((s) => s.value === "firmware")).toBe(true);
  });

  it("exposes complete universal catalogs for communication, deployment, scaling, NFRs, capacity, and profiles", () => {
    expect(ELEMENT_SUBTYPE_CATALOG.length).toBe(ELEMENT_SUBTYPE_VALUES.length);
    expect(COMMUNICATION_MODE_CATALOG.length).toBe(8);
    expect(DEPLOYMENT_NODE_KIND_CATALOG.length).toBe(16);
    expect(SCALING_MODE_CATALOG.length).toBe(10);
    expect(NFR_CATEGORY_CATALOG.length).toBe(17);
    expect(CAPACITY_WORKLOAD_MODELS.length).toBe(5);
    expect(SYSTEM_PROFILES.length).toBe(10);
  });
});

import { describe, expect, it } from "vitest";
import { rankFuzzyPaths } from "../ide-helpers";

describe("rankFuzzyPaths (Quick Open)", () => {
  it("should prioritize basename and boundary matches over scattered matches", () => {
    const paths = [
      "docs/guide/how-to-build-ide-tools.md",
      "apps/speckit-web/src/components/ide/ide-page.tsx",
      "apps/speckit-ide/src/modules/ide/ide.controller.ts",
      "packages/client/src/ide-client.ts",
    ];
    const ranked = rankFuzzyPaths(paths, "idepage");
    expect(ranked[0]?.path).toBe("apps/speckit-web/src/components/ide/ide-page.tsx");
  });

  it("should rank 50,000 repository paths in under 100ms (SC-002 / SC-007 perf smoke)", () => {
    const paths = Array.from({ length: 50_000 }, (_, i) => `packages/mod-${i % 100}/src/file-${i}.ts`);
    paths.push("apps/speckit-web/src/components/ide/ide-viewer-pane.tsx");

    const t0 = performance.now();
    const matches = rankFuzzyPaths(paths, "ideviewer", 40);
    const elapsedMs = performance.now() - t0;

    expect(matches[0]?.path).toBe("apps/speckit-web/src/components/ide/ide-viewer-pane.tsx");
    expect(elapsedMs).toBeLessThan(100);
  });
});

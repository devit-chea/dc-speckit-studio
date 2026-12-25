import { describe, expect, it } from "vitest";
import { exportDrawioXml } from "../drawio-codec.js";
import { exportDsl, parseDslImport } from "../dsl-codec.js";
import { exportJsonDocument, parseJsonImport } from "../json-codec.js";
import { exportMarkdownRfc } from "../markdown-rfc-codec.js";
import { exportMermaid, parseMermaidImport } from "../mermaid-codec.js";
import { applySystemDesignOperations } from "../../sd-op-engine.js";
import type { CanonicalSystemDesignDocument } from "../../sd.types.js";

describe("US6: Architecture-as-Code Codecs & Offline Import Parsers", () => {
  it("should round-trip DSL, Mermaid, JSON, Markdown RFC, and Draw.io XML cleanly and report skipped statements", () => {
    const doc: CanonicalSystemDesignDocument = applySystemDesignOperations(
      {
        projectId: "demo",
        name: "Order Platform",
        description: "Production checkout",
        profiles: [],
        revision: 1,
        boundedContexts: [],
        trustBoundaries: [],
        elements: [],
        relationships: [],
        deploymentNodes: [],
        deploymentPlacements: [],
        runtimeFlows: [],
        nfrs: [],
        capacityEstimates: [],
        adrs: [],
        diagnosticWaivers: [],
        views: [],
      },
      [
        { op: "create_element", key: "web", name: "Web App", kind: "container", subtype: "web_app", technology: "React" },
        { op: "create_element", key: "api", name: "Order API", kind: "container", subtype: "service", technology: "Go" },
        { op: "create_relationship", key: "web_api", sourceKeyOrId: "web", targetKeyOrId: "api", label: "Places order", protocol: "HTTPS" },
        { op: "create_flow", key: "place_order", name: "Place Order", steps: [{ sourceKeyOrId: "web", targetKeyOrId: "api", description: "POST /orders" }] },
        { op: "create_nfr", key: "nfr_avail", category: "availability", title: "Uptime", targetMetric: "99.99%" },
        { op: "create_adr", title: "Use Go for Order API", status: "accepted", decision: "Go" },
      ],
    ).nextDocument;

    const dsl = exportDsl(doc);
    expect(dsl).toContain('element web "Web App"');
    const parsedDsl = parseDslImport(`${dsl}\nunrecognized_directive foo bar\n`);
    expect(parsedDsl.summary.elements).toBe(2);
    expect(parsedDsl.summary.relationships).toBe(1);
    expect(parsedDsl.summary.flows).toBe(1);
    expect(parsedDsl.skippedStatements).toEqual(["unrecognized_directive foo bar"]);

    const mermaid = exportMermaid(doc);
    expect(mermaid).toContain("C4Container");
    const parsedMermaid = parseMermaidImport(mermaid);
    expect(parsedMermaid.summary.elements).toBe(2);
    expect(parsedMermaid.summary.relationships).toBe(1);

    const rfc = exportMarkdownRfc(doc);
    expect(rfc).toContain("# Technical Design Document (RFC): Order Platform");
    expect(rfc).toContain("ADR-001");

    const drawio = exportDrawioXml(doc);
    expect(drawio).toContain("<mxfile");
    expect(drawio).toContain("Order API");

    const json = exportJsonDocument(doc);
    const parsedJson = parseJsonImport(json);
    expect(parsedJson.summary.elements).toBe(2);
    expect(parsedJson.summary.adrs).toBe(1);
  });
});

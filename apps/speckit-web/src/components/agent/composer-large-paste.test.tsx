import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { AgentComposer, type ComposerHarness } from "./agent-composer";

const COMPONENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx") && !entry.name.endsWith(".test.tsx")) {
      results.push(full);
    }
  }
  return results;
}

function getJsxAttribute(el: ts.JsxOpeningLikeElement, name: string): ts.JsxAttribute | undefined {
  for (const prop of el.attributes.properties) {
    if (ts.isJsxAttribute(prop) && prop.name.getText() === name) {
      return prop;
    }
  }
  return undefined;
}

function isFalseBooleanAttribute(attr: ts.JsxAttribute | undefined): boolean {
  if (!attr?.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) {
    return false;
  }
  return attr.initializer.expression.kind === ts.SyntaxKind.FalseKeyword;
}

describe("ChatComposer large-paste safety", () => {
  it("should disable Astryx default pasteAsToken on every ChatComposer and ChatComposerInput to prevent HoverCard-in-contentEditable crashes", () => {
    const violations: string[] = [];

    for (const file of collectTsxFiles(COMPONENTS_DIR)) {
      const rel = path.relative(COMPONENTS_DIR, file);
      const source = readFileSync(file, "utf8");
      if (!source.includes("ChatComposer")) continue;

      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText();
          if (tag === "ChatComposer") {
            const inputAttr = getJsxAttribute(node, "input");
            if (!inputAttr) {
              violations.push(
                `${rel}: <ChatComposer> omits explicit input={<ChatComposerInput pasteAsToken={false} />}, allowing Astryx's default pasteAsToken HoverCard portal inside contentEditable`,
              );
            }
          }
          if (tag === "ChatComposerInput") {
            const pasteAttr = getJsxAttribute(node, "pasteAsToken");
            if (!isFalseBooleanAttribute(pasteAttr)) {
              violations.push(
                `${rel}: <ChatComposerInput> must set pasteAsToken={false} so large pastes do not mount ChatPastedTextToken HoverCard portals inside contentEditable`,
              );
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });

  it("should render AgentComposer cleanly with a very large multi-line draft", () => {
    const noop = () => {};
    const harness: ComposerHarness = {
      agents: [{ id: "claude", label: "Claude", command: "claude", description: "Claude", isAvailable: true }],
      agentId: "claude",
      onAgentChange: noop,
      canSwitchAgent: true,
      modes: null,
      configOptions: [],
      usage: null,
      onSetMode: noop,
      onSetConfig: noop,
      speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
    };
    const hugeDraft = "Large pasted prompt line with markdown `code` and /slash @mention.\n".repeat(1600);

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        mode: "dark",
        children: createElement(AgentComposer, {
          value: hugeDraft,
          onChange: noop,
          onSubmit: noop,
          onStop: noop,
          agentLabel: "Claude",
          status: "ready",
          isBusy: false,
          isDisabled: false,
          isStarting: false,
          commands: [],
          harness,
        }),
      }),
    );

    expect(html).toContain('contentEditable="true"');
    expect(html).not.toContain("data-astryx-token");
  });
});

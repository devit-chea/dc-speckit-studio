import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { AgentComposer, type ComposerRuntimeConfig } from "../src/index.js";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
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

describe("agent-chat-ui large-paste safety", () => {
  it("should disable pasteAsToken on every ChatComposer and ChatComposerInput in packages/agent-chat-ui/src", () => {
    const violations: string[] = [];
    let composerCount = 0;
    let inputCount = 0;

    for (const file of collectTsxFiles(SRC_DIR)) {
      const rel = path.relative(SRC_DIR, file);
      const source = readFileSync(file, "utf8");
      if (!source.includes("ChatComposer")) continue;

      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText();
          if (tag === "ChatComposer") {
            composerCount += 1;
            const inputAttr = getJsxAttribute(node, "input");
            if (!inputAttr) {
              violations.push(`${rel}: <ChatComposer> must pass explicit input={<ChatComposerInput pasteAsToken={false} />}`);
            }
          }
          if (tag === "ChatComposerInput") {
            inputCount += 1;
            const pasteAttr = getJsxAttribute(node, "pasteAsToken");
            if (!isFalseBooleanAttribute(pasteAttr)) {
              violations.push(`${rel}: <ChatComposerInput> must set pasteAsToken={false}`);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(composerCount).toBeGreaterThan(0);
    expect(inputCount).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  it("should render AgentComposer cleanly with a 100k+ character multi-line draft", () => {
    const noop = () => {};
    const runtime: ComposerRuntimeConfig = {
      agents: [{ id: "bot", label: "Bot", description: "Assistant", isAvailable: true }],
      agentId: "bot",
      onAgentChange: noop,
      canSwitchAgent: true,
      modes: null,
      configOptions: [],
      usage: null,
      onSetMode: noop,
      onSetConfig: noop,
    };
    const hugeDraft = "Large pasted prompt line with markdown `code` and /slash @mention.\n".repeat(1600);

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: neutralTheme,
        mode: "dark",
        children: createElement(AgentComposer, {
          value: hugeDraft,
          onChange: noop,
          onSubmit: noop,
          onStop: noop,
          agentLabel: "Bot",
          status: "ready",
          isBusy: false,
          isDisabled: false,
          isStarting: false,
          runtime,
        }),
      }),
    );

    expect(html).toContain('contentEditable="true"');
    expect(html).not.toContain("data-astryx-token");
  });
});

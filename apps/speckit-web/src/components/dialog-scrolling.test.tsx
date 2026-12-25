import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../astryx-themes";
import type { SandboxServiceClient } from "../sandbox/sandbox-client";
import { CreateSandboxDialog } from "./sandbox/create-sandbox-dialog";
import { PruneSandboxDialog } from "./sandbox/prune-sandbox-dialog";
import { AddProjectDialog } from "./shell/add-project-dialog";
import { SettingsDialog } from "./settings";

const COMPONENTS_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Full-viewport pan-and-zoom SVG canvas; intentionally non-scrolling. */
const NON_SCROLLING_DIALOG_FILES = new Set(["mermaid-canvas-dialog.tsx"]);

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

function jsxTagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText();
}

function hasDescendantTag(root: ts.Node, tagName: string): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (found) return;
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (jsxTagName(node) === tagName) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function firstJsxElementChild(el: ts.JsxElement): ts.JsxElement | ts.JsxSelfClosingElement | null {
  for (const child of el.children) {
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
      return child;
    }
  }
  return null;
}

function renderInTheme(element: ReactElement): string {
  return renderToStaticMarkup(createElement(Theme, { theme: themes[defaultThemeSlug], children: element }));
}

describe("web dialog scrolling layout", () => {
  it("should wrap every standard Dialog component in Layout with a scrollable LayoutContent", () => {
    const violations: string[] = [];

    for (const file of collectTsxFiles(COMPONENTS_DIR)) {
      const rel = path.relative(COMPONENTS_DIR, file);
      if (NON_SCROLLING_DIALOG_FILES.has(rel)) continue;

      const source = readFileSync(file, "utf8");
      if (!source.includes("@astryxdesign/core/Dialog")) continue;

      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      let dialogCount = 0;

      const visit = (node: ts.Node) => {
        if (ts.isJsxElement(node) && jsxTagName(node.openingElement) === "Dialog") {
          dialogCount += 1;
          const firstChild = firstJsxElementChild(node);
          const firstChildTag = firstChild
            ? jsxTagName(ts.isJsxElement(firstChild) ? firstChild.openingElement : firstChild)
            : "(none)";

          if (firstChildTag !== "Layout") {
            violations.push(`${rel}: <Dialog> direct child is <${firstChildTag}> instead of <Layout>`);
          }
          if (!hasDescendantTag(node, "LayoutContent")) {
            violations.push(`${rel}: <Dialog> is missing <LayoutContent> for scrolling overflow`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);

      expect(dialogCount, `${rel} imports Dialog but rendered no <Dialog> JSX element`).toBeGreaterThan(0);
    }

    expect(violations).toEqual([]);
  });

  it("should render scrollable astryx-layout and astryx-layout-content inside modal dialogs", () => {
    const noop = () => {};
    const fakeSandboxClient = {} as SandboxServiceClient;

    const renderedDialogs: { name: string; html: string }[] = [
      {
        name: "SettingsDialog",
        html: renderInTheme(
          createElement(SettingsDialog, {
            isOpen: true,
            onOpenChange: noop,
            colorMode: "dark",
            onColorModeChange: noop,
            chatWidth: "default",
            onChatWidthChange: noop,
            isAutoTitleEnabled: true,
            onAutoTitleEnabledChange: noop,
            serverUrl: "",
            gatewayUrl: "",
            sandboxUrl: "",
            token: "tok",
            onSaveConnection: noop,
          }),
        ),
      },
      {
        name: "CreateSandboxDialog",
        html: renderInTheme(
          createElement(CreateSandboxDialog, {
            isOpen: true,
            onOpenChange: noop,
            client: fakeSandboxClient,
            harnesses: [{ id: "claude-code", kit: "claude-code", description: "Claude Code" }],
            projects: [],
            onCreated: noop,
          }),
        ),
      },
      {
        name: "AddProjectDialog",
        html: renderInTheme(
          createElement(AddProjectDialog, {
            isOpen: true,
            onOpenChange: noop,
            client: null,
            onAdded: noop,
          }),
        ),
      },
      {
        name: "PruneSandboxDialog",
        html: renderInTheme(
          createElement(PruneSandboxDialog, {
            isOpen: true,
            onOpenChange: noop,
            client: fakeSandboxClient,
            onPruned: noop,
          }),
        ),
      },
    ];

    for (const { name, html } of renderedDialogs) {
      expect(html, `${name} should render an Astryx dialog container`).toContain("astryx-dialog");
      expect(html, `${name} should render Layout inside Dialog`).toMatch(/\bastryx-layout\b(?!-)/);
      expect(html, `${name} should render a scrollable LayoutContent inside Dialog`).toContain("astryx-layout-content");
    }
  });

  it("should render the Automatic session titles Switch inside SettingsDialog reflecting its enabled state (US4)", () => {
    const noop = () => {};
    const htmlOn = renderInTheme(
      createElement(SettingsDialog, {
        isOpen: true,
        onOpenChange: noop,
        colorMode: "dark",
        onColorModeChange: noop,
        chatWidth: "default",
        onChatWidthChange: noop,
        isAutoTitleEnabled: true,
        onAutoTitleEnabledChange: noop,
        serverUrl: "",
        gatewayUrl: "",
        sandboxUrl: "",
        token: "tok",
        onSaveConnection: noop,
        initialSection: "chat",
      }),
    );
    expect(htmlOn).toContain("Automatic session titles");
    expect(htmlOn).toContain('role="switch"');
    expect(htmlOn).toContain("checked");

    const htmlOff = renderInTheme(
      createElement(SettingsDialog, {
        isOpen: true,
        onOpenChange: noop,
        colorMode: "dark",
        onColorModeChange: noop,
        chatWidth: "default",
        onChatWidthChange: noop,
        isAutoTitleEnabled: false,
        onAutoTitleEnabledChange: noop,
        serverUrl: "",
        gatewayUrl: "",
        sandboxUrl: "",
        token: "tok",
        onSaveConnection: noop,
        initialSection: "chat",
      }),
    );
    expect(htmlOff).toContain("Automatic session titles");
    expect(htmlOff).not.toMatch(/role="switch"[^>]*checked/);
  });
});

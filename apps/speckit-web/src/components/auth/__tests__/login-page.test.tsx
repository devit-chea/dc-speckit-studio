import { Theme } from "@astryxdesign/core/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../app";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { StatusScreen } from "../../shell/status-screen";
import { LoginPage, type LoginPageProps } from "../login-page";
import { INVALID_API_KEY_MESSAGE, REVOKED_SAVED_KEY_MESSAGE, UNREACHABLE_SERVER_MESSAGE } from "../verify-api-key";

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

const baseProps: LoginPageProps = {
  initialBaseUrl: "",
  initialAcpUrl: "",
  initialSandboxUrl: "",
  initialErdUrl: "",
  colorMode: "light",
  onToggleColorMode: vi.fn(),
  onAuthenticated: vi.fn(),
};

describe("LoginPage — US1", () => {
  it("should render standalone main landmark, Spec Kit Studio identity, h1 heading, masked API key input, disabled Sign in button when empty, theme toggle, and persistence disclosure", () => {
    const html = renderWithTheme(<LoginPage {...baseProps} />);

    expect(html).toContain('role="main"');
    expect(html).toMatch(/<h1\b|aria-level="1"/);
    expect(html).toContain("Spec Kit Studio");
    expect(html).toContain("Sign in with API key");
    expect(html).toContain("API key");
    expect(html).toContain('type="password"');
    expect(html).toContain("~/.local/state/speckit-rest/token");
    expect(html).toContain("Sign in");
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Switch to dark mode");
    expect(html).toContain("Saved across tabs in this browser until you sign out");
  });

  it("should render inline unauthorized error and revocation notices without echoing any raw API key", () => {
    const unauthorizedHtml = renderWithTheme(
      <LoginPage
        {...baseProps}
        initialError={{ kind: "unauthorized", message: INVALID_API_KEY_MESSAGE }}
      />,
    );
    expect(unauthorizedHtml).toContain(INVALID_API_KEY_MESSAGE);

    const revokedHtml = renderWithTheme(
      <LoginPage {...baseProps} notice={REVOKED_SAVED_KEY_MESSAGE} />,
    );
    expect(revokedHtml).toContain(REVOKED_SAVED_KEY_MESSAGE);

    const unreachableHtml = renderWithTheme(
      <LoginPage
        {...baseProps}
        initialError={{ kind: "unreachable", message: UNREACHABLE_SERVER_MESSAGE }}
      />,
    );
    expect(unreachableHtml).toContain(UNREACHABLE_SERVER_MESSAGE);
  });
});

describe("LoginPage Server endpoints disclosure — US3", () => {
  it("should keep Server endpoints collapsed by default when initialBaseUrl is blank and auto-expand when a custom URL or unreachable error is present", () => {
    const defaultHtml = renderWithTheme(<LoginPage {...baseProps} />);
    expect(defaultHtml).toContain("Server endpoints");
    expect(defaultHtml).toContain('aria-expanded="false"');

    const customUrlHtml = renderWithTheme(
      <LoginPage {...baseProps} initialBaseUrl="https://studio.example.com" />,
    );
    expect(customUrlHtml).toContain('aria-expanded="true"');
    expect(customUrlHtml).toContain("speckit-rest URL");
    expect(customUrlHtml).toContain("Agent gateway URL");
    expect(customUrlHtml).toContain("Sandbox service URL");
    expect(customUrlHtml).toContain("ERD service URL");
    expect(customUrlHtml).toContain("https://studio.example.com");

    const unreachableHtml = renderWithTheme(
      <LoginPage
        {...baseProps}
        initialError={{ kind: "unreachable", message: UNREACHABLE_SERVER_MESSAGE }}
      />,
    );
    expect(unreachableHtml).toContain('aria-expanded="true"');
  });
});

describe("App signed-out first paint — US1", () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const originalSessionStorage = globalThis.sessionStorage;

  beforeEach(() => {
    const localStorage = makeMemoryStorage();
    const sessionStorage = makeMemoryStorage();
    Object.defineProperty(globalThis, "localStorage", { value: localStorage, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: sessionStorage, configurable: true });
    Object.defineProperty(globalThis, "window", {
      value: {
        location: { hash: "#/projects/demo/spaces?kind=constitution" },
        history: { replaceState: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: originalLocalStorage, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: originalSessionStorage, configurable: true });
  });

  it("should render standalone LoginPage on first paint when no API key is saved without flashing AppShell or Settings", () => {
    const html = renderToStaticMarkup(createElement(App));

    expect(html).toContain("Sign in with API key");
    expect(html).toContain('type="password"');
    expect(html).not.toContain("astryx-app-shell");
    expect(html).not.toContain("astryx-side-nav");
    expect(html).not.toContain("Save connection");
    expect(html).not.toContain("Connect your speckit-rest server");
  });

  it("should render Retry and Sign out actions on transient offline StatusScreen errors — US4", () => {
    const html = renderWithTheme(
      <StatusScreen
        kind="error"
        detail="Failed to fetch"
        onAction={vi.fn()}
        secondaryActionLabel="Sign out"
        onSecondaryAction={vi.fn()}
      />,
    );
    expect(html).toContain("Can&#x27;t reach speckit-rest");
    expect(html).toContain("Retry");
    expect(html).toContain("Sign out");
  });
});

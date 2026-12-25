import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppErrorBoundary } from "./app-error-boundary";

describe("AppErrorBoundary", () => {
  it("should render children normally when no error has been caught", () => {
    const html = renderToStaticMarkup(
      createElement(AppErrorBoundary, null, createElement("p", null, "Healthy workspace")),
    );
    expect(html).toContain("Healthy workspace");
    expect(html).not.toContain("Something went wrong");
  });

  it("should derive error state from a thrown render error and render a recoverable fallback UI", () => {
    const error = new Error("Failed to execute 'removeChild' on 'Node'");
    const derived = AppErrorBoundary.getDerivedStateFromError(error);
    expect(derived).toEqual({ error });

    const boundary = new AppErrorBoundary({ children: createElement("p", null, "Hidden") });
    boundary.state = derived;
    const html = renderToStaticMarkup(boundary.render());

    expect(html).toContain("Something went wrong");
    expect(html).toContain("Failed to execute");
    expect(html).toContain("Try again");
    expect(html).toContain("Reload page");
  });
});

import { useEffect, useState } from "react";

export type MermaidColorScheme = "light" | "dark";

let nextRenderId = 0;
let renderQueue: Promise<unknown> = Promise.resolve();
let mermaidPromise: Promise<typeof import("mermaid").default> | null = null;
let initializedScheme: MermaidColorScheme | null = null;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import("mermaid").then((mod) => mod.default);
  }
  return mermaidPromise;
}

export function readDocumentColorScheme(): MermaidColorScheme {
  if (typeof document === "undefined") return "light";
  const root = document.documentElement;
  const scheme =
    root.getAttribute("data-theme") ?? root.getAttribute("data-astryx-scheme");
  return scheme === "dark" ? "dark" : "light";
}

export function useDocumentColorScheme(): MermaidColorScheme {
  const [scheme, setScheme] = useState<MermaidColorScheme>(
    readDocumentColorScheme,
  );
  useEffect(() => {
    const sync = () => setScheme(readDocumentColorScheme());
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-astryx-scheme"],
    });
    return () => observer.disconnect();
  }, []);
  return scheme;
}

/**
 * Serializes Mermaid renders across concurrent diagrams so global theme
 * configuration and generated SVG IDs never collide.
 */
export function renderMermaidSvg(
  code: string,
  scheme: MermaidColorScheme,
): Promise<string> {
  const task = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    if (initializedScheme !== scheme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: scheme === "dark" ? "redux-dark-color" : "redux-color",
        fontFamily: "var(--font-family-body), system-ui, sans-serif",
      });
      initializedScheme = scheme;
    }
    const id = `sk-mermaid-${++nextRenderId}`;
    try {
      const { svg } = await mermaid.render(id, code);
      return svg;
    } catch (error) {
      // Clean up any stray temp node Mermaid may have inserted before throwing.
      document.getElementById(`d${id}`)?.remove();
      throw error;
    }
  });
  // Keep the queue alive even if one diagram has invalid syntax.
  renderQueue = task.catch(() => undefined);
  return task;
}

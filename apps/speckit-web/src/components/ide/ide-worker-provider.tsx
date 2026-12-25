import { WorkerPoolContextProvider } from "@pierre/diffs/react";
import { useMemo, type ReactNode } from "react";

interface IdeWorkerProviderProps {
  children: ReactNode;
}

/**
 * Shared off-thread syntax highlighting & diff worker pool for the Read-Only Online IDE.
 * Uses `@pierre/highlights` (WASM) via `@pierre/diffs/worker/worker-portable.js`, with
 * automatic fallback to Shiki and main-thread fast path for small files (< 25 KB).
 */
export function IdeWorkerProvider({ children }: IdeWorkerProviderProps) {
  const poolOptions = useMemo(
    () => ({
      workerFactory: () =>
        new Worker(new URL("@pierre/diffs/worker/worker-portable.js", import.meta.url), {
          type: "module",
        }),
      mainThreadMaxCharacters: 25_000,
    }),
    [],
  );

  const highlighterOptions = useMemo(
    () => ({
      preferredHighlighter: "highlights" as const,
      theme: { dark: "pierre-dark" as const, light: "pierre-light" as const },
    }),
    [],
  );

  if (typeof Worker === "undefined") {
    return <>{children}</>;
  }

  return (
    <WorkerPoolContextProvider poolOptions={poolOptions} highlighterOptions={highlighterOptions}>
      {children}
    </WorkerPoolContextProvider>
  );
}

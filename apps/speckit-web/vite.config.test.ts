import { EventEmitter } from "node:events";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { HttpProxy, ProxyOptions } from "vite";
import { describe, expect, it, vi } from "vitest";
import config, { ALLOWED_HOSTS, isAllowedProxyOrigin } from "./vite.config";

describe("vite studio proxy config", () => {
  it("should allow speckit-studio.ai-agentic.dev on both dev and preview servers", () => {
    expect(ALLOWED_HOSTS).toContain("speckit-studio.ai-agentic.dev");
    expect(config.server?.allowedHosts).toContain("speckit-studio.ai-agentic.dev");
    expect(config.preview?.allowedHosts).toContain("speckit-studio.ai-agentic.dev");
  });

  it("should accept loopback and allowed proxy origins", () => {
    expect(isAllowedProxyOrigin("http://127.0.0.1:5173")).toBe(true);
    expect(isAllowedProxyOrigin("http://localhost:4173")).toBe(true);
    expect(isAllowedProxyOrigin("http://[::1]:5173")).toBe(true);
    expect(isAllowedProxyOrigin("https://speckit-studio.ai-agentic.dev")).toBe(true);
    expect(isAllowedProxyOrigin("http://speckit-studio.ai-agentic.dev")).toBe(true);
    expect(isAllowedProxyOrigin("https://speckit-studio.ai-agentic.dev:8443")).toBe(true);
    expect(isAllowedProxyOrigin("HTTPS://SPECKIT-STUDIO.AI-AGENTIC.DEV")).toBe(true);
  });

  it("should reject untrusted or malformed origins", () => {
    expect(isAllowedProxyOrigin("https://evil.example")).toBe(false);
    expect(isAllowedProxyOrigin("https://speckit-studio.ai-agentic.dev.evil.com")).toBe(false);
    expect(isAllowedProxyOrigin("https://evil-speckit-studio.ai-agentic.dev")).toBe(false);
    expect(isAllowedProxyOrigin("https://speckit-studio.ai-agentic.dev/path")).toBe(false);
    expect(isAllowedProxyOrigin("https://speckit-studio.ai-agentic.dev/")).toBe(false);
    expect(isAllowedProxyOrigin("https://user:pass@speckit-studio.ai-agentic.dev")).toBe(false);
    expect(isAllowedProxyOrigin("javascript:alert(1)")).toBe(false);
    expect(isAllowedProxyOrigin("null")).toBe(false);
  });

  it("should rewrite Origin to the backend target for speckit-studio.ai-agentic.dev and keep untrusted origins intact", () => {
    const restProxy = config.server?.proxy?.["/v1"] as ProxyOptions;
    const emitter = new EventEmitter();
    restProxy.configure?.(emitter as unknown as HttpProxy.Server, restProxy);

    const allowedSetHeader = vi.fn();
    emitter.emit(
      "proxyReq",
      { setHeader: allowedSetHeader } as unknown as ClientRequest,
      { headers: { origin: "https://speckit-studio.ai-agentic.dev" } } as IncomingMessage,
    );
    expect(allowedSetHeader).toHaveBeenCalledWith("origin", "http://127.0.0.1:8765");

    const blockedSetHeader = vi.fn();
    emitter.emit(
      "proxyReq",
      { setHeader: blockedSetHeader } as unknown as ClientRequest,
      { headers: { origin: "https://evil.example" } } as IncomingMessage,
    );
    expect(blockedSetHeader).not.toHaveBeenCalled();
  });
});

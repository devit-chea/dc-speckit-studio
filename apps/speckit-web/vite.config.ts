import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

const restTarget = process.env.VITE_SPECKIT_REST_URL || "http://127.0.0.1:8765";
const acpTarget = process.env.VITE_SPECKIT_ACP_URL || "http://127.0.0.1:8766";
const sandboxTarget = process.env.VITE_SPECKIT_SANDBOX_URL || "http://127.0.0.1:8767";
const erdTarget = process.env.VITE_SPECKIT_ERD_URL || "http://127.0.0.1:8768";
const systemDesignTarget = process.env.VITE_SPECKIT_SYSTEM_DESIGN_URL || "http://127.0.0.1:8769";
const ideTarget = process.env.VITE_SPECKIT_IDE_URL || "http://127.0.0.1:8770";

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);

export const ALLOWED_HOSTS: readonly string[] = ["speckit-studio.ai-agentic.dev"];

/** Allow loopback and explicitly allowed reverse-proxy origins to pass through the Vite proxy. */
export function isAllowedProxyOrigin(origin: string, allowedHosts: readonly string[] = ALLOWED_HOSTS): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash || origin.endsWith("/")) {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(hostname)) return true;
  return allowedHosts.some((host) => {
    const normalized = host.toLowerCase();
    return normalized.startsWith(".")
      ? hostname === normalized.slice(1) || hostname.endsWith(normalized)
      : hostname === normalized;
  });
}

function makeProxy(target: string): ProxyOptions {
  const targetOrigin = new URL(target).origin;
  return {
    target,
    changeOrigin: true,
    configure(proxy) {
      proxy.on("proxyReq", (proxyReq, req) => {
        const origin = req.headers.origin;
        if (typeof origin === "string" && isAllowedProxyOrigin(origin)) {
          proxyReq.setHeader("origin", targetOrigin);
        }
      });
    },
  };
}

// Order matters: /v1/acp, /v1/sandbox, /v1/erd, /v1/system-design, and /v1/ide must match before speckit-rest's /v1.
const proxyConfig = {
  "/v1/acp": makeProxy(acpTarget),
  "/v1/sandbox": makeProxy(sandboxTarget),
  "/v1/erd": makeProxy(erdTarget),
  "/v1/system-design": makeProxy(systemDesignTarget),
  "/v1/ide": makeProxy(ideTarget),
  "/v1": makeProxy(restTarget),
  "/healthz": makeProxy(restTarget),
  "/docs": makeProxy(restTarget),
};

const allowedHosts = [...ALLOWED_HOSTS];

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    allowedHosts,
    proxy: proxyConfig,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    allowedHosts,
    proxy: proxyConfig,
  },
});

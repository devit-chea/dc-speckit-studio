#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  AcpDelegationClient,
  ErdClient,
  SpecKitRestClient,
  SpecKitSystemDesignClient,
} from "@speckit-studio/client";
import { parseArgs } from "node:util";
import { loadMcpConfig } from "./config.js";
import { createMcpServer, MCP_VERSION } from "./server.js";

const HELP = `speckit-mcp ${MCP_VERSION} - Read/Write MCP server backed by speckit-rest

Usage: speckit-mcp [options]

Options:
  --url <url>                 Base URL of speckit-rest (default: http://127.0.0.1:8765)
  --erd-url <url>             Base URL of speckit-erd (default: http://127.0.0.1:8768)
  --system-design-url <url>   Base URL of speckit-system-design (default: http://127.0.0.1:8769)
  --acp-url <url>             Base URL of speckit-acp (default: http://127.0.0.1:8766)
  --api-key-file <path>       Path to speckit-rest API key file
  --readonly                  Expose read-only MCP tools only (omit all write tools)
  -h, --help                  Show this help

Environment:
  SPECKIT_REST_URL, SPECKIT_ERD_URL, SPECKIT_SYSTEM_DESIGN_URL, SPECKIT_ACP_URL,
  SPECKIT_ACP_PARENT_SESSION_ID, SPECKIT_REST_API_KEY, SPECKIT_ERD_API_KEY,
  SPECKIT_SYSTEM_DESIGN_API_KEY, SPECKIT_REST_API_KEY_FILE, SPECKIT_MCP_READONLY
`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      "erd-url": { type: "string" },
      "system-design-url": { type: "string" },
      "acp-url": { type: "string" },
      "api-key-file": { type: "string" },
      readonly: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help) {
    process.stdout.write(HELP);
    return;
  }

  const cfg = loadMcpConfig(process.env, {
    ...(values.url ? { restUrl: values.url } : {}),
    ...(values["erd-url"] ? { erdUrl: values["erd-url"] } : {}),
    ...(values["system-design-url"] ? { systemDesignUrl: values["system-design-url"] } : {}),
    ...(values["acp-url"] ? { acpUrl: values["acp-url"] } : {}),
    ...(values["api-key-file"] ? { apiKeyFile: values["api-key-file"] } : {}),
    ...(values.readonly ? { readonly: true } : {}),
  });

  const client = new SpecKitRestClient({
    baseUrl: cfg.restUrl,
    ...(cfg.apiKey ? { apiKey: cfg.apiKey } : { apiKeyFile: cfg.apiKeyFile }),
  });

  const erdClient = new ErdClient({
    baseUrl: cfg.erdUrl,
    ...(cfg.apiKey ? { apiKey: cfg.apiKey } : { apiKeyFile: cfg.apiKeyFile }),
  });

  const systemDesignClient = new SpecKitSystemDesignClient({
    baseUrl: cfg.systemDesignUrl,
    ...(cfg.apiKey ? { apiKey: cfg.apiKey } : { apiKeyFile: cfg.apiKeyFile }),
  });

  const acpClient = new AcpDelegationClient({
    baseUrl: cfg.acpUrl,
    ...(cfg.apiKey ? { apiKey: cfg.apiKey } : { apiKeyFile: cfg.apiKeyFile }),
  });

  const server = createMcpServer({
    client,
    erdClient,
    systemDesignClient,
    acpClient,
    ...(cfg.parentSessionId ? { parentSessionId: cfg.parentSessionId } : {}),
    readonly: cfg.readonly,
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `speckit-mcp ${MCP_VERSION} connected over stdio -> rest=${cfg.restUrl}, erd=${cfg.erdUrl}, sd=${cfg.systemDesignUrl}, acp=${cfg.acpUrl} (${cfg.readonly ? "read-only" : "read-write"})\n`,
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`speckit-mcp error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

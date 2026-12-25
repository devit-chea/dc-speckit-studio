import { Body, Controller, HttpCode, Inject, Post } from "@nestjs/common";
import { z } from "zod";
import { McpBridgeService } from "./mcp-bridge.service.js";

const jsonRpcBodySchema = z.looseObject(
  {
    jsonrpc: z.string().optional(),
    method: z.string().optional(),
  },
  { error: "Request body must be a JSON-RPC 2.0 object" },
);

@Controller("v1/mcp")
export class McpController {
  constructor(@Inject(McpBridgeService) private readonly bridge: McpBridgeService) {}

  @Post()
  @HttpCode(200)
  async rpc(@Body({ schema: jsonRpcBodySchema }) body: Record<string, unknown>) {
    return this.bridge.send(body);
  }
}

import { Module } from "@nestjs/common";
import { McpBridgeService } from "./mcp-bridge.service.js";
import { McpController } from "./mcp.controller.js";

@Module({
  controllers: [McpController],
  providers: [McpBridgeService],
})
export class McpModule {}

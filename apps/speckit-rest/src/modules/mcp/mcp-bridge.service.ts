import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { SpecifyMcpBridge } from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";

/**
 * NestJS lifecycle adapter around `@speckit-studio/specify-cli`'s `SpecifyMcpBridge`.
 */
@Injectable()
export class McpBridgeService implements OnApplicationShutdown {
  private readonly bridge: SpecifyMcpBridge;

  constructor(@Inject(APP_CONFIG_KEY) config: Config) {
    this.bridge = new SpecifyMcpBridge({
      bin: config.specifyBin,
      cwd: config.roots[0] ?? process.cwd(),
      timeoutMs: Math.min(config.timeoutMs, 30_000),
    });
  }

  onApplicationShutdown(): void {
    this.close();
  }

  send(rpc: Record<string, unknown>): Promise<unknown> {
    return this.bridge.send(rpc);
  }

  close(): void {
    this.bridge.close();
  }
}

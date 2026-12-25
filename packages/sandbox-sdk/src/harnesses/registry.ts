import { AntigravityHarness } from "./antigravity.js";
import type { SandboxHarness } from "./base.js";
import { ClaudeCodeHarness } from "./claude-code.js";
import { OpencodeHarness } from "./opencode.js";
import type { HarnessHostContext, HarnessInfo, PreparedHarness } from "./types.js";

/**
 * Extensible registry of `SandboxHarness` implementations indexed by id and kit.
 * Built-in harnesses (`claude-code`, `opencode`, `agy`) are registered via `createDefault()`.
 */
export class SandboxHarnessRegistry {
  private readonly byId = new Map<string, SandboxHarness>();
  private readonly byKit = new Map<string, SandboxHarness>();

  constructor(initial: readonly SandboxHarness[] = []) {
    for (const harness of initial) this.register(harness);
  }

  static createDefault(): SandboxHarnessRegistry {
    return new SandboxHarnessRegistry([new ClaudeCodeHarness(), new OpencodeHarness(), new AntigravityHarness()]);
  }

  register(harness: SandboxHarness): this {
    const prevById = this.byId.get(harness.id);
    if (prevById) this.byKit.delete(prevById.kit);
    const prevByKit = this.byKit.get(harness.kit);
    if (prevByKit) this.byId.delete(prevByKit.id);
    this.byId.set(harness.id, harness);
    this.byKit.set(harness.kit, harness);
    return this;
  }

  get(idOrKit: string): SandboxHarness | undefined {
    return this.byId.get(idOrKit) ?? this.byKit.get(idOrKit);
  }

  has(idOrKit: string): boolean {
    return this.get(idOrKit) !== undefined;
  }

  list(): HarnessInfo[] {
    return [...this.byId.values()].map((harness) => harness.toInfo());
  }

  prepare(idOrKit: string, context: HarnessHostContext): PreparedHarness {
    const harness = this.get(idOrKit);
    return harness ? harness.prepare(context) : { env: {}, loopbackPorts: [], files: [] };
  }
}

import type { CommandSpec } from "../types.js";
import { CORE_COMMANDS, EVENTS_AND_ARTIFACTS_COMMANDS } from "./core.js";
import { EXTENSION_COMMANDS } from "./extensions.js";
import { INTEGRATION_COMMANDS } from "./integrations.js";
import { PRESET_AND_BUNDLE_COMMANDS } from "./presets-bundles.js";
import { WORKFLOW_COMMANDS } from "./workflows.js";

/**
 * Complete declarative catalog of all 93 wrapped `specify` CLI commands.
 * Preserves the exact canonical ordering verified by `test/drift.test.ts`.
 */
export const COMMANDS: readonly CommandSpec[] = [
  ...CORE_COMMANDS,
  ...EXTENSION_COMMANDS,
  ...PRESET_AND_BUNDLE_COMMANDS,
  ...INTEGRATION_COMMANDS,
  ...EVENTS_AND_ARTIFACTS_COMMANDS,
  ...WORKFLOW_COMMANDS,
];

/** CLI commands deliberately not exposed as stateless command routes, with rationale. */
export const EXCLUDED_COMMANDS: Record<string, string> = {
  mcp: "Starts a stdio MCP server; meaningless over HTTP.",
  init: "Disabled: projects are added only via POST /v1/projects/register with a validated root .specify directory.",
};

/** CLI options deliberately not exposed, keyed by "<command words> <flag>". */
export const EXCLUDED_OPTIONS: Record<string, string> = {};

export function findCommand(id: string): CommandSpec | undefined {
  return COMMANDS.find((c) => c.id === id);
}

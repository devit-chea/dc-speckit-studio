import type { AvailableCommand } from "./types";

/**
 * Slash command for a Spec Kit phase in the agent's own naming. Harnesses install
 * Spec Kit commands as `speckit.plan` or `speckit-plan`; prefer whichever the agent
 * advertised, falling back to Spec Kit's canonical dotted name.
 */
export function phaseCommand(phaseId: string, commands: AvailableCommand[]): string {
  const candidates = [`speckit.${phaseId}`, `speckit-${phaseId}`, `speckit_${phaseId}`];
  const advertised = commands.find((c) => candidates.includes(c.name));
  return `/${advertised?.name ?? candidates[0]}`;
}

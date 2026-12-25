import { Badge } from "@astryxdesign/core/Badge";
import type { SandboxSummary } from "../../acp/types";

interface SandboxBadgeProps {
  sandbox: SandboxSummary;
}

/** Accessible text badge marking sandboxed sessions and their isolation mode (FR-015). */
export function SandboxBadge({ sandbox }: SandboxBadgeProps) {
  const modeLabel = sandbox.mode === "clone" ? "isolated copy" : "shared";
  return <Badge label={`Sandboxed · ${modeLabel}`} variant="info" />;
}

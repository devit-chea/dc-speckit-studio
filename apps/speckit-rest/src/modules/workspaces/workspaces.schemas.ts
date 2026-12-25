import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

export const slugParamSchema = z
  .string()
  .regex(SLUG_RE, "Invalid slug (expected lowercase letters, digits, and hyphens)");

export const writeWorkspaceContentSchema = optionalBodyObject({
  content: z
    .string({ error: '"content" must be a string' })
    .refine((v) => !v.includes("\0"), '"content" contains a NUL byte'),
});
export type WriteWorkspaceContentDto = z.infer<typeof writeWorkspaceContentSchema>;

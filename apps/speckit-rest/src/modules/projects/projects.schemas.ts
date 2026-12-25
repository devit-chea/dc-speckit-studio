import { z } from "zod";
import { optionalBodyObject, withValidationCode } from "../../common/zod-validation.pipe.js";

const MAX_DENY_NETWORK = 50;
const DENY_HOST_RE = /^[A-Za-z0-9*.-]{1,253}(:\d{1,5})?$/;

export const registerProjectSchema = optionalBodyObject({
  path: z.string({ error: '"path" must be a non-empty string' }).trim().min(1, '"path" must be a non-empty string'),
  id: z.string({ error: '"id" must be a string' }).optional(),
});
export type RegisterProjectDto = z.infer<typeof registerProjectSchema>;

export const validateProjectSchema = optionalBodyObject({
  path: z.unknown().optional(),
  id: z.unknown().optional(),
});
export type ValidateProjectDto = z.infer<typeof validateProjectSchema>;

const sandboxPatchSchema = z.strictObject({
  isDefaultEnabled: z.boolean({ error: "isDefaultEnabled must be a boolean" }).optional(),
  defaultMode: z.enum(["shared", "clone"], { error: 'defaultMode must be "shared" or "clone"' }).optional(),
  isJobsSandboxed: z.boolean({ error: "isJobsSandboxed must be a boolean" }).optional(),
  denyNetwork: z
    .array(
      z
        .string({ error: "denyNetwork entries must be strings" })
        .regex(DENY_HOST_RE, "Invalid denyNetwork entry: must be a hostname or host:port"),
      { error: "denyNetwork must be an array of host patterns" },
    )
    .max(MAX_DENY_NETWORK, `denyNetwork may contain at most ${MAX_DENY_NETWORK} entries`)
    .transform((entries) => [...new Set(entries)])
    .optional(),
});

export const patchProjectSettingsSchema = withValidationCode(
  z.strictObject(
    {
      sandbox: sandboxPatchSchema,
    },
    { error: "Request body must be a JSON object with a sandbox object" },
  ),
  "invalid_input",
);
export type PatchProjectSettingsDto = z.infer<typeof patchProjectSettingsSchema>;

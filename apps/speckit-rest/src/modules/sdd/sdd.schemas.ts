import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";

const boolish = z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]);
const intish = z.union([z.number().int(), z.string().regex(/^\d+$/)]);

export const sddDispatchSchema = optionalBodyObject({
  args: z.string().optional(),
  prompt: z.string().optional(),
  feature: z.string().optional(),
  integration: z.string().optional(),
  model: z.string().optional(),
  reasoning_effort: z.string().optional(),
  context_size: z.string().optional(),
  capture: boolish.optional(),
  stream: boolish.optional(),
  timeout: intish.optional(),
  sync: boolish.optional(),
});

export const createSessionSchema = optionalBodyObject({
  command: z.string().optional(),
  message: z.string().optional(),
  feature: z.string().optional(),
  integration: z.string().optional(),
  model: z.string().optional(),
  stream: boolish.optional(),
  sync: boolish.optional(),
});

export const replySessionSchema = optionalBodyObject({
  message: z.string({ error: '"message" must be a non-empty string' }),
  stream: boolish.optional(),
  sync: boolish.optional(),
});

export const writeSddContentSchema = optionalBodyObject({
  content: z
    .string({ error: '"content" must be a string' })
    .refine((v) => !v.includes("\0"), '"content" contains a NUL byte'),
});

export const setActiveFeatureSchema = optionalBodyObject({
  feature: z.string({ error: '"feature" must be a string' }),
});

export const createFeatureSchema = optionalBodyObject({
  description: z.string({ error: '"description" must be a non-empty string' }),
  short_name: z.string().optional(),
  number: intish.optional(),
  timestamp: boolish.optional(),
  allow_existing_branch: boolish.optional(),
  dry_run: boolish.optional(),
});

export const setupPlanOrTasksSchema = optionalBodyObject({
  persist: boolish.optional(),
});

export const prerequisitesQuerySchema = optionalBodyObject({
  require_spec: boolish.optional(),
  require_tasks: boolish.optional(),
  include_tasks: boolish.optional(),
  paths_only: boolish.optional(),
  template: z.string().optional(),
});

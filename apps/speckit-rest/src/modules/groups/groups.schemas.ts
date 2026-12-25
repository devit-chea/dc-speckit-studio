import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";

export const createGroupSchema = optionalBodyObject({
  name: z.unknown(),
  id: z.unknown().optional(),
  description: z.unknown().optional(),
});
export type CreateGroupDto = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = optionalBodyObject({
  name: z.unknown().optional(),
  description: z.unknown().optional(),
});
export type UpdateGroupDto = z.infer<typeof updateGroupSchema>;

export const deleteGroupSchema = optionalBodyObject({
  confirm: z.boolean().optional(),
});
export type DeleteGroupDto = z.infer<typeof deleteGroupSchema>;

export const initGroupSchema = optionalBodyObject({
  integration: z.unknown().optional(),
  integrations: z.unknown().optional(),
  script: z.unknown().optional(),
});
export type InitGroupDto = z.infer<typeof initGroupSchema>;

export const linkGroupMemberSchema = optionalBodyObject({
  path: z.unknown(),
  alias: z.unknown().optional(),
});
export type LinkGroupMemberDto = z.infer<typeof linkGroupMemberSchema>;

export const updateGroupMemberSchema = optionalBodyObject({
  alias: z.unknown().optional(),
  path: z.unknown().optional(),
});
export type UpdateGroupMemberDto = z.infer<typeof updateGroupMemberSchema>;

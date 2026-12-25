import { z } from "zod";

const SAFE_GIT_REF_RE = /^[A-Za-z0-9._/@^~-]+$/;
const COMMIT_SHA_RE = /^[0-9a-fA-F]{4,40}$/;

function isSafeGitRef(ref: string): boolean {
  if (!ref || ref.length > 200) return false;
  if (ref.startsWith("-") || ref.includes("..") || ref.includes("@{") || ref.includes("//")) return false;
  return SAFE_GIT_REF_RE.test(ref);
}

const boolString = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .optional()
  .transform((v) => v === true || v === "true" || v === "1");

const safeGitRefSchema = z
  .string()
  .trim()
  .refine(isSafeGitRef, { message: "Invalid Git reference" });

export const summaryQuerySchema = z.object({
  commitLimit: z.coerce.number().int().min(1).max(100).default(30),
});
export type SummaryQueryDto = z.infer<typeof summaryQuerySchema>;

export const treeQuerySchema = z
  .object({
    mode: z.enum(["explorer", "changes"]).default("explorer"),
    includeIgnored: boolString.default(false),
    scope: z.enum(["working", "branch", "commit"]).default("working"),
    stage: z.enum(["all", "staged", "unstaged"]).default("all"),
    baseRef: safeGitRefSchema.optional(),
    commitSha: z.string().trim().regex(COMMIT_SHA_RE, "Invalid commit SHA").optional(),
  })
  .superRefine((val, ctx) => {
    if (val.scope === "branch" && !val.baseRef) {
      ctx.addIssue({ code: "custom", path: ["baseRef"], message: "baseRef is required when scope=branch" });
    }
    if (val.scope === "commit" && !val.commitSha) {
      ctx.addIssue({ code: "custom", path: ["commitSha"], message: "commitSha is required when scope=commit" });
    }
  });
export type TreeQueryDto = z.infer<typeof treeQuerySchema>;

export const fileQuerySchema = z.object({
  path: z.string().min(1, "path is required").max(1024),
  ref: safeGitRefSchema.optional(),
  revealSecret: boolString.default(false),
  force: boolString.default(false),
});
export type FileQueryDto = z.infer<typeof fileQuerySchema>;

export const rawQuerySchema = z.object({
  path: z.string().min(1, "path is required").max(1024),
  ref: safeGitRefSchema.optional(),
  revealSecret: boolString.default(false),
});
export type RawQueryDto = z.infer<typeof rawQuerySchema>;

export const diffQuerySchema = z
  .object({
    path: z.string().min(1, "path is required").max(1024),
    scope: z.enum(["working", "branch", "commit"]).default("working"),
    stage: z.enum(["all", "staged", "unstaged"]).default("all"),
    baseRef: safeGitRefSchema.optional(),
    commitSha: z.string().trim().regex(COMMIT_SHA_RE, "Invalid commit SHA").optional(),
    revealSecret: boolString.default(false),
    force: boolString.default(false),
  })
  .superRefine((val, ctx) => {
    if (val.scope === "branch" && !val.baseRef) {
      ctx.addIssue({ code: "custom", path: ["baseRef"], message: "baseRef is required when scope=branch" });
    }
    if (val.scope === "commit" && !val.commitSha) {
      ctx.addIssue({ code: "custom", path: ["commitSha"], message: "commitSha is required when scope=commit" });
    }
  });
export type DiffQueryDto = z.infer<typeof diffQuerySchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, "Search query is required").max(256),
  isRegex: boolString.default(false),
  isCaseSensitive: boolString.default(false),
  isWholeWord: boolString.default(false),
  includeGlob: z.string().trim().max(200).optional(),
  excludeGlob: z.string().trim().max(200).optional(),
  maxMatches: z.coerce.number().int().min(1).max(500).default(200),
});
export type SearchQueryDto = z.infer<typeof searchQuerySchema>;

import type { z } from "zod";
import { badRequest } from "../../common/errors.js";

export * from "@speckit-studio/contracts/system-design";

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const res = schema.safeParse(input);
  if (!res.success) {
    throw badRequest("validation_error", "Request validation failed", {
      issues: res.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return res.data;
}

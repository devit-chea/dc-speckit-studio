import type { PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";
import { badRequest } from "./errors.js";

export class ZodQueryPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      throw badRequest("invalid_query", issues[0]?.message || "Invalid query parameters", { issues });
    }
    return result.data;
  }
}

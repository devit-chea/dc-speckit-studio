import { Injectable, type PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { ApiError } from "./errors.js";

@Injectable()
export class ZodValidationPipe<T> implements PipeTransform {
  constructor(
    private readonly schema: z.ZodType<T>,
    private readonly errorCode = "invalid_request",
  ) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) =>
        i.path.length > 0 ? `${i.path.join(".")}: ${i.message}` : i.message,
      );
      throw new ApiError(400, this.errorCode, issues[0] ?? "Invalid request payload", { issues });
    }
    return parsed.data;
  }
}

export function parseWithZod<T>(schema: z.ZodType<T>, value: unknown, errorCode = "invalid_request"): T {
  return new ZodValidationPipe(schema, errorCode).transform(value);
}

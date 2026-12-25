import {
  Injectable,
  StandardSchemaValidationPipe,
  type ArgumentMetadata,
} from "@nestjs/common";
import { z } from "zod";
import { ApiError } from "./errors.js";

const SCHEMA_ERROR_CODES = new WeakMap<object, string>();

/**
 * Tag a Standard Schema (e.g., Zod schema) with a custom API error code
 * (defaults to `"invalid_request"` when untagged).
 */
export function withValidationCode<T extends z.ZodType>(schema: T, code: string): T {
  SCHEMA_ERROR_CODES.set(schema as object, code);
  return schema;
}

/**
 * Wraps a strict Zod object schema so empty/missing HTTP bodies (`undefined` or `null`)
 * default to `{}`, while still rejecting arrays, primitives, and unknown properties.
 */
export function optionalBodyObject<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess(
    (v) => (v === undefined || v === null ? {} : v),
    z.strictObject(shape),
  );
}

/**
 * Global NestJS v12 `StandardSchemaValidationPipe` customized to emit the canonical
 * `{ ok: false, error: { code, message, details } }` envelope via `ApiError`.
 */
@Injectable()
export class ApiValidationPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({ transform: true });
  }

  override async transform<T = unknown>(value: T, metadata: ArgumentMetadata): Promise<T> {
    const schema = metadata.schema;
    if (!schema || !this.toValidate(metadata)) {
      return value;
    }
    this.stripProtoKeys(value);
    const result = await this.validate<T>(value, schema, this.validateOptions);
    if (result.issues) {
      const code = SCHEMA_ERROR_CODES.get(schema as object) ?? "invalid_request";
      const messages = this.formatIssueMessages(result.issues);
      const message = messages[0] ?? "Invalid request";
      throw new ApiError(400, code, message, { issues: messages });
    }
    return this.isTransformEnabled ? result.value : value;
  }
}

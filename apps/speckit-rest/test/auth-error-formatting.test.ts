import { UnauthorizedException } from "@nestjs/common";
import { AuthenticationError } from "@nestjs/authentication";
import { describe, expect, it } from "vitest";
import { formatErrorResponse } from "../src/common/errors.js";

describe("formatErrorResponse (authentication errors)", () => {
  it("should format AuthenticationError as 401 unauthorized envelope", () => {
    const formatted = formatErrorResponse(
      new AuthenticationError("Token expired", {
        code: "invalid_token",
        challenge: 'Bearer realm="speckit-rest"',
      }),
    );

    expect(formatted).toEqual({
      status: 401,
      body: {
        ok: false,
        error: {
          code: "unauthorized",
          message: "Missing or invalid API key",
        },
      },
      shouldLog: false,
    });
  });

  it("should format UnauthorizedException as 401 unauthorized envelope", () => {
    const formatted = formatErrorResponse(new UnauthorizedException({ errorCode: "missing_credentials" }));

    expect(formatted).toEqual({
      status: 401,
      body: {
        ok: false,
        error: {
          code: "unauthorized",
          message: "Missing or invalid API key",
        },
      },
      shouldLog: false,
    });
  });
});

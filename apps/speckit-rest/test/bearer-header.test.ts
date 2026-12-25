import { describe, expect, it } from "vitest";
import { parseBearerHeader } from "../src/modules/auth/auth.helpers.js";

describe("parseBearerHeader", () => {
  it("should return absent when header is missing or blank", () => {
    expect(parseBearerHeader(undefined)).toEqual({ kind: "absent" });
    expect(parseBearerHeader("")).toEqual({ kind: "absent" });
    expect(parseBearerHeader("   \t  ")).toEqual({ kind: "absent" });
  });

  it("should return other-scheme when Authorization uses a non-Bearer scheme", () => {
    expect(parseBearerHeader("Basic dXNlcjpwYXNz")).toEqual({ kind: "other-scheme" });
    expect(parseBearerHeader("Digest realm=foo")).toEqual({ kind: "other-scheme" });
    expect(parseBearerHeader("Token abc123")).toEqual({ kind: "other-scheme" });
  });

  it("should return malformed for empty, whitespace-only, or multi-segment Bearer headers", () => {
    expect(parseBearerHeader("Bearer")).toEqual({ kind: "malformed" });
    expect(parseBearerHeader("Bearer   ")).toEqual({ kind: "malformed" });
    expect(parseBearerHeader("bearer\t")).toEqual({ kind: "malformed" });
    expect(parseBearerHeader("Bearer token-one token-two")).toEqual({ kind: "malformed" });
  });

  it("should return trimmed token for valid case-insensitive Bearer headers", () => {
    expect(parseBearerHeader("Bearer secret-token")).toEqual({ kind: "token", token: "secret-token" });
    expect(parseBearerHeader("bearer secret-token")).toEqual({ kind: "token", token: "secret-token" });
    expect(parseBearerHeader("BEARER   secret-token  ")).toEqual({ kind: "token", token: "secret-token" });
  });
});

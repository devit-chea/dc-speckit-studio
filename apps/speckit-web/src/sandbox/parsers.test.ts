import { describe, expect, it } from "vitest";
import { parseCommandLine, parseEnvLines, parseLineList, validateSandboxName } from "./parsers";

describe("validateSandboxName", () => {
  it("should accept valid alphanumeric names with dots, underscores, and hyphens", () => {
    expect(validateSandboxName("my-sandbox_01.dev")).toBeNull();
  });

  it("should reject empty or invalid names", () => {
    expect(validateSandboxName("   ")).not.toBeNull();
    expect(validateSandboxName("-leading-dash")).not.toBeNull();
    expect(validateSandboxName("has spaces")).not.toBeNull();
  });
});

describe("parseLineList", () => {
  it("should split, trim, deduplicate, and skip empty lines", () => {
    expect(parseLineList("  /repo/a \n\n/repo/b\r\n/repo/a  ")).toEqual(["/repo/a", "/repo/b"]);
  });
});

describe("parseEnvLines", () => {
  it("should parse KEY=VALUE lines and ignore comments and blanks", () => {
    const result = parseEnvLines("# comment\nFOO=bar\nAPI_URL=https://example.com?a=1&b=2\n\n");
    expect(result).toEqual({
      env: { FOO: "bar", API_URL: "https://example.com?a=1&b=2" },
      error: null,
    });
  });

  it("should report an error on malformed lines", () => {
    expect(parseEnvLines("MISSING_EQUALS").error).toContain("Line 1");
    expect(parseEnvLines("123BAD=val").error).toContain("invalid environment variable name");
  });
});

describe("parseCommandLine", () => {
  it("should split unquoted arguments on whitespace", () => {
    expect(parseCommandLine("git status --short")).toEqual({
      argv: ["git", "status", "--short"],
      error: null,
    });
  });

  it("should preserve quoted arguments and escaped characters", () => {
    expect(parseCommandLine(`sh -c "echo 'hello world'"`)).toEqual({
      argv: ["sh", "-c", "echo 'hello world'"],
      error: null,
    });
    expect(parseCommandLine(`echo hello\\ world`)).toEqual({
      argv: ["echo", "hello world"],
      error: null,
    });
  });

  it("should return an error for unclosed quotes", () => {
    expect(parseCommandLine(`echo "unterminated`).error).toContain("Unclosed quote");
  });
});

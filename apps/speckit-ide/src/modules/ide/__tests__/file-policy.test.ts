import { describe, expect, it } from "vitest";
import { FilePolicyService } from "../file-policy.service.js";

describe("FilePolicyService", () => {
  const policy = new FilePolicyService();

  it("should classify secret-pattern files while allowing template examples", () => {
    expect(policy.isSecretPath(".env")).toBe(true);
    expect(policy.isSecretPath(".env.local")).toBe(true);
    expect(policy.isSecretPath("config/.env.production")).toBe(true);
    expect(policy.isSecretPath("certs/server.pem")).toBe(true);
    expect(policy.isSecretPath("keys/private.key")).toBe(true);
    expect(policy.isSecretPath("ssh/id_rsa")).toBe(true);
    expect(policy.isSecretPath("client_secret.json")).toBe(true);

    expect(policy.isSecretPath(".env.example")).toBe(false);
    expect(policy.isSecretPath(".env.sample")).toBe(false);
    expect(policy.isSecretPath(".env.template")).toBe(false);
    expect(policy.isSecretPath("ssh/id_rsa.pub")).toBe(false);
    expect(policy.isSecretPath("src/auth.ts")).toBe(false);
  });

  it("should detect binary buffers, images, long lines, and merge conflict markers", () => {
    expect(policy.isBinaryBuffer(Buffer.from("hello world\n"))).toBe(false);
    expect(policy.isBinaryBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0a]))).toBe(true);

    expect(policy.getImageMimeType("assets/logo.png")).toBe("image/png");
    expect(policy.getImageMimeType("assets/icon.svg")).toBe("image/svg+xml");
    expect(policy.isSvgPath("assets/icon.svg")).toBe(true);
    expect(policy.getImageMimeType("src/app.ts")).toBeNull();

    expect(policy.hasLongLines("a".repeat(2500))).toBe(true);
    expect(policy.hasLongLines("short line\nanother\n")).toBe(false);

    const conflicted = "<<<<<<< HEAD\nfoo\n=======\nbar\n>>>>>>> feat\n";
    expect(policy.hasMergeConflictMarkers(conflicted)).toBe(true);
    expect(policy.hasMergeConflictMarkers("plain code\n")).toBe(false);
  });
});

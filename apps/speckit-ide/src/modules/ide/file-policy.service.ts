import path from "node:path";
import { Injectable } from "@nestjs/common";

export const DEFAULT_INLINE_FILE_BYTES = 1_500_000; // 1.5 MB
export const FORCED_INLINE_FILE_BYTES = 5_000_000; // 5 MB hard ceiling
export const INLINE_DIFF_CONTEXT_BYTES = 256 * 1024; // 256 KB instant context threshold
export const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB raw image ceiling
export const MAX_SEARCH_FILE_BYTES = 1_000_000; // 1 MB per-file search cap
export const LONG_LINE_THRESHOLD = 2_000; // Minified line warning threshold

const ENV_TEMPLATE_ALLOWLIST = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
]);

const SECRET_EXACT_BASENAMES = new Set([
  ".env",
  ".npmrc",
  ".netrc",
  ".pypirc",
  "credentials.json",
  "service-account.json",
]);

const SECRET_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"]);

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
};

/**
 * Centralized file classification & security policy (FR-018, FR-021, SC-004).
 */
@Injectable()
export class FilePolicyService {
  isSecretPath(relativePosix: string): boolean {
    const base = path.posix.basename(relativePosix).toLowerCase();
    if (ENV_TEMPLATE_ALLOWLIST.has(base)) return false;
    if (SECRET_EXACT_BASENAMES.has(base)) return true;
    if (base.startsWith(".env.")) return true;
    if (base.startsWith("id_rsa") || base.startsWith("id_ed25519") || base.startsWith("id_ecdsa")) {
      return !base.endsWith(".pub");
    }
    const ext = path.posix.extname(base);
    if (SECRET_EXTENSIONS.has(ext)) return true;
    if (base.includes("secret") && ext === ".json") return true;
    return false;
  }

  getImageMimeType(relativePosix: string): string | null {
    const ext = path.posix.extname(relativePosix).toLowerCase();
    return IMAGE_MIME_BY_EXT[ext] ?? null;
  }

  isSvgPath(relativePosix: string): boolean {
    return path.posix.extname(relativePosix).toLowerCase() === ".svg";
  }

  getLanguageHint(relativePosix: string): string | null {
    const base = path.posix.basename(relativePosix);
    const ext = path.posix.extname(base).slice(1).toLowerCase();
    if (ext) return ext;
    const lower = base.toLowerCase();
    if (lower === "dockerfile") return "dockerfile";
    if (lower === "makefile") return "makefile";
    return null;
  }

  /**
   * Inspects up to the first 8 KB for NUL bytes or excessive non-printable control characters.
   */
  isBinaryBuffer(buf: Buffer): boolean {
    const sampleLen = Math.min(buf.length, 8192);
    if (sampleLen === 0) return false;
    let suspicious = 0;
    for (let i = 0; i < sampleLen; i++) {
      const byte = buf[i]!;
      if (byte === 0) return true;
      if (byte < 7 || (byte > 14 && byte < 32 && byte !== 27)) {
        suspicious++;
      }
    }
    return suspicious / sampleLen > 0.1;
  }

  hasLongLines(content: string): boolean {
    let start = 0;
    while (start < content.length) {
      const nl = content.indexOf("\n", start);
      const end = nl === -1 ? content.length : nl;
      if (end - start > LONG_LINE_THRESHOLD) return true;
      if (nl === -1) break;
      start = nl + 1;
    }
    return false;
  }

  hasMergeConflictMarkers(content: string): boolean {
    return /^<{7}\s/m.test(content) && /^={7}$/m.test(content) && /^>{7}\s/m.test(content);
  }

  countLines(content: string): number {
    if (content.length === 0) return 0;
    let count = 1;
    for (let i = 0; i < content.length; i++) {
      if (content.charCodeAt(i) === 10) count++;
    }
    return content.endsWith("\n") ? count - 1 : count;
  }

  getInlineCap(force: boolean): number {
    return force ? FORCED_INLINE_FILE_BYTES : DEFAULT_INLINE_FILE_BYTES;
  }
}

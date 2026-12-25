import fs from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import { forbidden, notFound, payloadTooLarge, unsupportedMediaType } from "../../common/errors.js";
import { FilePolicyService, MAX_RAW_IMAGE_BYTES } from "./file-policy.service.js";
import { GitRepoService } from "./git-repo.service.js";
import { PathGuardService } from "./path-guard.service.js";

export interface ReadOnlyFileDocument {
  path: string;
  ref: string | null;
  sizeBytes: number;
  lineCount: number | null;
  languageHint: string | null;
  kind: "text" | "image" | "binary" | "empty";
  isSecret: boolean;
  isMasked: boolean;
  isTruncated: boolean;
  hasLongLines: boolean;
  content: string | null;
  imageMeta: { mimeType: string; rawUrl: string; isSvg: boolean } | null;
}

export interface RawImagePayload {
  buffer: Buffer;
  mimeType: string;
}

/**
 * Strictly read-only file and sandboxed image reader (FR-011, FR-017, FR-018, FR-021).
 */
@Injectable()
export class FileReaderService {
  constructor(
    @Inject(PathGuardService) private readonly pathGuard: PathGuardService,
    @Inject(FilePolicyService) private readonly filePolicy: FilePolicyService,
    @Inject(GitRepoService) private readonly gitRepo: GitRepoService,
  ) {}

  async readFile(opts: {
    projectId: string;
    canonicalRoot: string;
    rawPath: string;
    ref?: string;
    revealSecret: boolean;
    force: boolean;
  }): Promise<ReadOnlyFileDocument> {
    const relPath = this.pathGuard.normalizeRelativePath(opts.rawPath);
    const isSecret = this.filePolicy.isSecretPath(relPath);
    const languageHint = this.filePolicy.getLanguageHint(relPath);
    const imageMime = this.filePolicy.getImageMimeType(relPath);
    const isSvg = this.filePolicy.isSvgPath(relPath);

    // Resolve size & existence first (even for masked secrets so missing files still 404 cleanly)
    let sizeBytes: number;
    let buf: Buffer | null = null;
    const capBytes = this.filePolicy.getInlineCap(opts.force);

    if (opts.ref) {
      const refBuf = await this.gitRepo.readFileAtRef(opts.canonicalRoot, opts.ref, relPath);
      sizeBytes = refBuf.length;
      if (!isSecret || opts.revealSecret) {
        buf = refBuf;
      }
    } else {
      const contained = await this.pathGuard.resolveExistingFile(opts.canonicalRoot, relPath);
      const stat = await fs.stat(contained.absolutePath);
      if (!stat.isFile()) {
        throw notFound("file_not_found", `"${relPath}" is not a regular file`);
      }
      sizeBytes = stat.size;
      if ((!isSecret || opts.revealSecret) && sizeBytes <= capBytes) {
        buf = await fs.readFile(contained.absolutePath);
      }
    }

    if (isSecret && !opts.revealSecret) {
      return {
        path: relPath,
        ref: opts.ref ?? null,
        sizeBytes,
        lineCount: null,
        languageHint,
        kind: sizeBytes === 0 ? "empty" : imageMime && !isSvg ? "image" : "text",
        isSecret: true,
        isMasked: true,
        isTruncated: false,
        hasLongLines: false,
        content: null,
        imageMeta: null,
      };
    }

    if (sizeBytes === 0) {
      return {
        path: relPath,
        ref: opts.ref ?? null,
        sizeBytes: 0,
        lineCount: 0,
        languageHint,
        kind: "empty",
        isSecret,
        isMasked: false,
        isTruncated: false,
        hasLongLines: false,
        content: "",
        imageMeta: null,
      };
    }

    const rawUrl = `/v1/ide/projects/${encodeURIComponent(opts.projectId)}/raw?path=${encodeURIComponent(relPath)}${opts.ref ? `&ref=${encodeURIComponent(opts.ref)}` : ""}${opts.revealSecret ? "&revealSecret=true" : ""}`;

    // Raster images return image metadata without attempting UTF-8 decoding
    if (imageMime && !isSvg) {
      return {
        path: relPath,
        ref: opts.ref ?? null,
        sizeBytes,
        lineCount: null,
        languageHint,
        kind: "image",
        isSecret,
        isMasked: false,
        isTruncated: sizeBytes > MAX_RAW_IMAGE_BYTES,
        hasLongLines: false,
        content: null,
        imageMeta: { mimeType: imageMime, rawUrl, isSvg: false },
      };
    }

    if (sizeBytes > capBytes || buf === null) {
      return {
        path: relPath,
        ref: opts.ref ?? null,
        sizeBytes,
        lineCount: null,
        languageHint,
        kind: "text",
        isSecret,
        isMasked: false,
        isTruncated: true,
        hasLongLines: false,
        content: null,
        imageMeta: isSvg && imageMime ? { mimeType: imageMime, rawUrl, isSvg: true } : null,
      };
    }

    if (this.filePolicy.isBinaryBuffer(buf)) {
      return {
        path: relPath,
        ref: opts.ref ?? null,
        sizeBytes,
        lineCount: null,
        languageHint,
        kind: "binary",
        isSecret,
        isMasked: false,
        isTruncated: false,
        hasLongLines: false,
        content: null,
        imageMeta: null,
      };
    }

    const content = buf.toString("utf8");
    return {
      path: relPath,
      ref: opts.ref ?? null,
      sizeBytes,
      lineCount: this.filePolicy.countLines(content),
      languageHint,
      kind: "text",
      isSecret,
      isMasked: false,
      isTruncated: false,
      hasLongLines: this.filePolicy.hasLongLines(content),
      content,
      imageMeta: isSvg && imageMime ? { mimeType: imageMime, rawUrl, isSvg: true } : null,
    };
  }

  async readRawImage(opts: {
    canonicalRoot: string;
    rawPath: string;
    ref?: string;
    revealSecret: boolean;
  }): Promise<RawImagePayload> {
    const relPath = this.pathGuard.normalizeRelativePath(opts.rawPath);
    const mimeType = this.filePolicy.getImageMimeType(relPath);
    if (!mimeType) {
      throw unsupportedMediaType("unsupported_media_type", `Raw streaming is allowed for images only ("${relPath}")`);
    }
    if (this.filePolicy.isSecretPath(relPath) && !opts.revealSecret) {
      throw forbidden("secret_masked", "Secret file content requires explicit reveal confirmation");
    }

    let buffer: Buffer;
    if (opts.ref) {
      buffer = await this.gitRepo.readFileAtRef(opts.canonicalRoot, opts.ref, relPath);
    } else {
      const contained = await this.pathGuard.resolveExistingFile(opts.canonicalRoot, relPath);
      const stat = await fs.stat(contained.absolutePath);
      if (!stat.isFile()) throw notFound("file_not_found", `"${relPath}" is not a regular file`);
      if (stat.size > MAX_RAW_IMAGE_BYTES) {
        throw payloadTooLarge("file_too_large", "Image exceeds 10 MB preview ceiling");
      }
      buffer = await fs.readFile(contained.absolutePath);
    }

    if (buffer.length > MAX_RAW_IMAGE_BYTES) {
      throw payloadTooLarge("file_too_large", "Image exceeds 10 MB preview ceiling");
    }
    return { buffer, mimeType };
  }
}

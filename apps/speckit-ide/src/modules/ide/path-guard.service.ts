import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { badRequest, forbidden, notFound } from "../../common/errors.js";

export interface ContainedPath {
  relativePosix: string;
  absolutePath: string;
}

function isWithinRoot(canonicalRoot: string, candidate: string): boolean {
  const rel = path.relative(canonicalRoot, candidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Strictly enforces canonical path containment inside a flat project root (FR-017, FR-021).
 * Rejects null bytes, absolute paths, `..` traversal, `.git` segments, and symlink escapes.
 */
@Injectable()
export class PathGuardService {
  normalizeRelativePath(rawPath: string): string {
    if (typeof rawPath !== "string" || rawPath.length === 0) {
      throw badRequest("invalid_path", "File path is required");
    }
    if (rawPath.includes("\0") || /[\u0000-\u001f\u007f]/.test(rawPath)) {
      throw forbidden("path_outside_project", "Path contains invalid control characters");
    }

    const unified = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (unified.startsWith("/") || /^[A-Za-z]:\//.test(unified)) {
      throw forbidden("path_outside_project", "Absolute paths are not permitted");
    }

    const segments = unified.split("/").filter((seg) => seg.length > 0 && seg !== ".");
    if (segments.length === 0) {
      throw badRequest("invalid_path", "Path must reference a file inside the project");
    }

    for (const seg of segments) {
      if (seg === "..") {
        throw forbidden("path_outside_project", "Path traversal outside project root is forbidden");
      }
      if (seg === ".git") {
        throw forbidden("path_outside_project", "Access to internal .git metadata is forbidden");
      }
    }

    return segments.join("/");
  }

  /**
   * Resolves a relative path on disk, verifying via fs.realpath that neither the file
   * nor any symlinked ancestor escapes `canonicalRoot`.
   */
  async resolveExistingFile(canonicalRoot: string, rawPath: string): Promise<ContainedPath> {
    const relativePosix = this.normalizeRelativePath(rawPath);
    const joined = path.resolve(canonicalRoot, ...relativePosix.split("/"));
    if (!isWithinRoot(canonicalRoot, joined)) {
      throw forbidden("path_outside_project", `Path "${relativePosix}" escapes project root`);
    }

    let realFile: string;
    try {
      realFile = await fs.realpath(joined);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        throw notFound("file_not_found", `File "${relativePosix}" does not exist`);
      }
      if (code === "EACCES" || code === "EPERM") {
        throw forbidden("file_unreadable", `Cannot read file "${relativePosix}"`);
      }
      throw err;
    }

    if (!isWithinRoot(canonicalRoot, realFile)) {
      throw forbidden("path_outside_project", `Symlink "${relativePosix}" resolves outside project root`);
    }

    // Re-check resolved segments against .git in case a symlink points into .git/
    const resolvedRel = path.relative(canonicalRoot, realFile).split(path.sep);
    if (resolvedRel.includes(".git")) {
      throw forbidden("path_outside_project", "Access to internal .git metadata is forbidden");
    }

    return { relativePosix, absolutePath: realFile };
  }

  /** Checks a candidate disk entry during directory traversal without throwing. */
  async isSafeDescendant(canonicalRoot: string, candidateAbs: string): Promise<boolean> {
    try {
      const real = await fs.realpath(candidateAbs);
      if (!isWithinRoot(canonicalRoot, real)) return false;
      const segs = path.relative(canonicalRoot, real).split(path.sep);
      return !segs.includes(".git");
    } catch {
      return false;
    }
  }
}

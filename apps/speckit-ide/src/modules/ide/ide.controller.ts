import { Controller, Get, Headers, Inject, Param, Query, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { IDE_PROJECT_RESOLVER } from "../../common/tokens.js";
import { ZodQueryPipe } from "../../common/zod-pipe.js";
import { FileReaderService } from "./file-reader.service.js";
import { GitRepoService } from "./git-repo.service.js";
import {
  diffQuerySchema,
  fileQuerySchema,
  rawQuerySchema,
  searchQuerySchema,
  summaryQuerySchema,
  treeQuerySchema,
  type DiffQueryDto,
  type FileQueryDto,
  type RawQueryDto,
  type SearchQueryDto,
  type SummaryQueryDto,
  type TreeQueryDto,
} from "./ide.schemas.js";
import type { ProjectResolver } from "./project-resolver.service.js";
import { ProjectSearchService } from "./project-search.service.js";
import { TreeScannerService } from "./tree-scanner.service.js";

function extractBearer(authHeader?: string): string {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return "";
  return authHeader.slice(7).trim();
}

@Controller("v1/ide/projects/:projectId")
export class IdeController {
  constructor(
    @Inject(IDE_PROJECT_RESOLVER) private readonly projectResolver: ProjectResolver,
    @Inject(GitRepoService) private readonly gitRepo: GitRepoService,
    @Inject(TreeScannerService) private readonly treeScanner: TreeScannerService,
    @Inject(FileReaderService) private readonly fileReader: FileReaderService,
    @Inject(ProjectSearchService) private readonly searchService: ProjectSearchService,
  ) {}

  @Get("summary")
  async getSummary(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(summaryQuerySchema)) query: SummaryQueryDto,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const snapshot = await this.gitRepo.getSnapshot(project.id, project.canonicalRoot, query.commitLimit);
    return { ok: true, snapshot };
  }

  @Get("tree")
  async getTree(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(treeQuerySchema)) query: TreeQueryDto,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const tree = await this.treeScanner.scanTree({
      projectId: project.id,
      canonicalRoot: project.canonicalRoot,
      mode: query.mode,
      includeIgnored: query.includeIgnored,
      scope: {
        kind: query.scope,
        stage: query.stage,
        ...(query.baseRef ? { baseRef: query.baseRef } : {}),
        ...(query.commitSha ? { commitSha: query.commitSha } : {}),
      },
    });
    return { ok: true, tree };
  }

  @Get("file")
  async getFile(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(fileQuerySchema)) query: FileQueryDto,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const file = await this.fileReader.readFile({
      projectId: project.id,
      canonicalRoot: project.canonicalRoot,
      rawPath: query.path,
      ...(query.ref ? { ref: query.ref } : {}),
      revealSecret: query.revealSecret,
      force: query.force,
    });
    return { ok: true, file };
  }

  @Get("raw")
  async getRawImage(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(rawQuerySchema)) query: RawQueryDto,
    @Res() reply: FastifyReply,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const { buffer, mimeType } = await this.fileReader.readRawImage({
      canonicalRoot: project.canonicalRoot,
      rawPath: query.path,
      ...(query.ref ? { ref: query.ref } : {}),
      revealSecret: query.revealSecret,
    });
    reply
      .header("Content-Type", mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
      .header("Cache-Control", "private, no-store")
      .send(buffer);
  }

  @Get("diff")
  async getDiff(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(diffQuerySchema)) query: DiffQueryDto,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const diff = await this.gitRepo.getFileDiff({
      projectId: project.id,
      canonicalRoot: project.canonicalRoot,
      rawPath: query.path,
      scope: {
        kind: query.scope,
        stage: query.stage,
        ...(query.baseRef ? { baseRef: query.baseRef } : {}),
        ...(query.commitSha ? { commitSha: query.commitSha } : {}),
      },
      revealSecret: query.revealSecret,
      force: query.force,
    });
    return { ok: true, diff };
  }

  @Get("search")
  async searchProject(
    @Param("projectId") projectId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Query(new ZodQueryPipe(searchQuerySchema)) query: SearchQueryDto,
  ) {
    const project = await this.projectResolver.resolveFlatProject(extractBearer(authHeader), projectId);
    const search = await this.searchService.search({
      projectId: project.id,
      canonicalRoot: project.canonicalRoot,
      query: query.q,
      isRegex: query.isRegex,
      isCaseSensitive: query.isCaseSensitive,
      isWholeWord: query.isWholeWord,
      ...(query.includeGlob ? { includeGlob: query.includeGlob } : {}),
      ...(query.excludeGlob ? { excludeGlob: query.excludeGlob } : {}),
      maxMatches: query.maxMatches,
    });
    return { ok: true, search };
  }
}

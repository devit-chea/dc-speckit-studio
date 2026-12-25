import { Module } from "@nestjs/common";
import { FilePolicyService } from "./file-policy.service.js";
import { FileReaderService } from "./file-reader.service.js";
import { GitRepoService } from "./git-repo.service.js";
import { IdeController } from "./ide.controller.js";
import { PathGuardService } from "./path-guard.service.js";
import { ProjectSearchService } from "./project-search.service.js";
import { TreeScannerService } from "./tree-scanner.service.js";

@Module({
  controllers: [IdeController],
  providers: [
    PathGuardService,
    FilePolicyService,
    GitRepoService,
    TreeScannerService,
    FileReaderService,
    ProjectSearchService,
  ],
  exports: [
    PathGuardService,
    FilePolicyService,
    GitRepoService,
    TreeScannerService,
    FileReaderService,
    ProjectSearchService,
  ],
})
export class IdeModule {}

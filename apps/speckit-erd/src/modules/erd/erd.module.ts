import { Module } from "@nestjs/common";
import { ErdArchiveService } from "./erd-archive.service.js";
import { ErdConversationService } from "./erd-conversation.service.js";
import { ErdConversationsController } from "./erd-conversations.controller.js";
import { ErdDiagramService } from "./erd-diagram.service.js";
import { SchemaImpactService } from "./erd-impact.service.js";
import { ErdLifecycleController } from "./erd-lifecycle.controller.js";
import { ErdProjectService } from "./erd-project.service.js";
import { ErdProjectsController } from "./erd-projects.controller.js";
import { ErdProposalService } from "./erd-proposal.service.js";
import { ErdRepositoryService } from "./erd-repository.service.js";
import { ErdSchemaController } from "./erd-schema.controller.js";
import { ErdSchemaService } from "./erd-schema.service.js";
import { ErdSnapshotService } from "./erd-snapshot.service.js";
import { SchemaValidatorService } from "./erd-validator.service.js";
import { ErdWorkspaceSyncService } from "./erd-workspace-sync.service.js";

@Module({
  controllers: [ErdProjectsController, ErdSchemaController, ErdLifecycleController, ErdConversationsController],
  providers: [
    ErdRepositoryService,
    SchemaValidatorService,
    SchemaImpactService,
    ErdWorkspaceSyncService,
    ErdProjectService,
    ErdDiagramService,
    ErdSnapshotService,
    ErdSchemaService,
    ErdProposalService,
    ErdConversationService,
    ErdArchiveService,
  ],
  exports: [ErdRepositoryService, ErdProjectService, ErdArchiveService],
})
export class ErdModule {}

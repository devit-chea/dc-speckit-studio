import { Module } from "@nestjs/common";
import { SdArchiveService } from "./sd-archive.service.js";
import { SdCapacityService } from "./sd-capacity.service.js";
import { SdConversationService } from "./sd-conversation.service.js";
import { SdConversationsController } from "./sd-conversations.controller.js";
import { SdGovernanceRepository } from "./sd-governance.repository.js";
import { SdImpactService } from "./sd-impact.service.js";
import { SdLifecycleController } from "./sd-lifecycle.controller.js";
import { SdModelController } from "./sd-model.controller.js";
import { SdModelRepository } from "./sd-model.repository.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdProjectService } from "./sd-project.service.js";
import { SdProjectsController } from "./sd-projects.controller.js";
import { SdProposalService } from "./sd-proposal.service.js";
import { SdShareRateLimiter } from "./sd-share-rate-limiter.js";
import { SdSharedAccessController } from "./sd-shared-access.controller.js";
import { SdSharesController } from "./sd-shares.controller.js";
import { SdSharesRepository } from "./sd-shares.repository.js";
import { SdSharesService } from "./sd-shares.service.js";
import { SdSnapshotService } from "./sd-snapshot.service.js";
import { SdValidatorService } from "./sd-validator.service.js";
import { SdViewRepository } from "./sd-view.repository.js";
import { SdViewService } from "./sd-view.service.js";
import { SdViewsController } from "./sd-views.controller.js";
import { SdWorkspaceSyncService } from "./sd-workspace-sync.service.js";

@Module({
  controllers: [
    SdProjectsController,
    SdModelController,
    SdViewsController,
    SdLifecycleController,
    SdConversationsController,
    SdSharesController,
    SdSharedAccessController,
  ],
  providers: [
    SdProjectRepository,
    SdModelRepository,
    SdViewRepository,
    SdGovernanceRepository,
    SdSharesRepository,
    SdShareRateLimiter,
    SdCapacityService,
    SdValidatorService,
    SdImpactService,
    SdWorkspaceSyncService,
    SdModelService,
    SdProjectService,
    SdViewService,
    SdSnapshotService,
    SdProposalService,
    SdConversationService,
    SdArchiveService,
    SdSharesService,
  ],
  exports: [
    SdProjectService,
    SdModelService,
    SdViewService,
    SdProposalService,
    SdConversationService,
    SdArchiveService,
    SdSharesService,
  ],
})
export class SystemDesignModule {}

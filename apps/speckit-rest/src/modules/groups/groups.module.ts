import { Module } from "@nestjs/common";
import { ProjectsModule } from "../projects/projects.module.js";
import { GroupMembersService } from "./group-members.service.js";
import { GroupRegistry } from "./group-registry.service.js";
import { GroupSkillService } from "./group-skill.service.js";
import { GroupsController } from "./groups.controller.js";
import { GroupsInitService } from "./groups-init.service.js";

@Module({
  imports: [ProjectsModule],
  controllers: [GroupsController],
  providers: [GroupMembersService, GroupSkillService, GroupRegistry, GroupsInitService],
  exports: [GroupRegistry],
})
export class GroupsModule {}

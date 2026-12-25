import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from "@nestjs/common";
import { statusFor } from "@speckit-studio/specify-cli";
import { httpResponse } from "../../common/http-response.js";
import { Mutating } from "../auth/auth.decorators.js";
import { SddCommandsService } from "./sdd-commands.service.js";
import { SddFilesService } from "./sdd-files.service.js";
import { SddSessionsService } from "./sdd-sessions.service.js";
import {
  createFeatureSchema,
  createSessionSchema,
  prerequisitesQuerySchema,
  replySessionSchema,
  sddDispatchSchema,
  setActiveFeatureSchema,
  setupPlanOrTasksSchema,
  writeSddContentSchema,
} from "./sdd.schemas.js";

@Controller("v1/projects/:projectId/sdd")
export class SddController {
  constructor(
    @Inject(SddFilesService) private readonly files: SddFilesService,
    @Inject(SddCommandsService) private readonly commands: SddCommandsService,
    @Inject(SddSessionsService) private readonly sessions: SddSessionsService,
  ) {}

  // ---- 1. Core SDD slash commands + ad-hoc prompt ----
  @Post("constitution")
  @Mutating()
  runConstitution(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.constitution", projectId, body);
  }
  @Post("specify")
  @Mutating()
  runSpecify(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.specify", projectId, body);
  }
  @Post("clarify")
  @Mutating()
  runClarify(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.clarify", projectId, body);
  }
  @Post("plan")
  @Mutating()
  runPlan(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.plan", projectId, body);
  }
  @Post("checklist")
  @Mutating()
  runChecklist(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.checklist", projectId, body);
  }
  @Post("tasks")
  @Mutating()
  runTasks(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.tasks", projectId, body);
  }
  @Post("analyze")
  @Mutating()
  runAnalyze(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.analyze", projectId, body);
  }
  @Post("implement")
  @Mutating()
  runImplement(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.implement", projectId, body);
  }
  @Post("converge")
  @Mutating()
  runConverge(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.dispatchCommand("speckit.converge", projectId, body);
  }
  @Post("commands/:command")
  @Mutating()
  runCustomCommand(
    @Param("projectId") projectId: string,
    @Param("command") command: string,
    @Body({ schema: sddDispatchSchema }) body: unknown,
  ) {
    return this.commands.dispatchCommand(command, projectId, body);
  }
  @Post("prompt")
  @Mutating()
  runPrompt(@Param("projectId") projectId: string, @Body({ schema: sddDispatchSchema }) body: unknown) {
    return this.commands.handleDispatch("prompt", undefined, projectId, body);
  }

  // ---- 2. Multi-turn SDD sessions ----
  @Get("sessions")
  listSessions(@Param("projectId") projectId: string) {
    return this.sessions.list(projectId);
  }
  @Get("sessions/:sessionId")
  getSession(@Param("projectId") projectId: string, @Param("sessionId") sessionId: string) {
    return this.sessions.get(projectId, sessionId);
  }
  @Delete("sessions/:sessionId")
  @Mutating()
  deleteSession(@Param("projectId") projectId: string, @Param("sessionId") sessionId: string) {
    return this.sessions.remove(projectId, sessionId);
  }
  @Post("sessions")
  @Mutating()
  createSession(@Param("projectId") projectId: string, @Body({ schema: createSessionSchema }) body: unknown) {
    return this.sessions.create(projectId, body);
  }
  @Post("sessions/:sessionId/reply")
  @Mutating()
  replySession(
    @Param("projectId") projectId: string,
    @Param("sessionId") sessionId: string,
    @Body({ schema: replySessionSchema }) body: unknown,
  ) {
    return this.sessions.replyToSession(projectId, sessionId, body);
  }

  // ---- 3. Status, constitution, features & files ----
  @Get("status")
  getStatus(@Param("projectId") projectId: string) {
    return this.files.getStatus(projectId);
  }
  @Get("constitution")
  readConstitution(@Param("projectId") projectId: string) {
    return this.files.readConstitution(projectId);
  }
  @Put("constitution")
  @Mutating()
  writeConstitution(
    @Param("projectId") projectId: string,
    @Body({ schema: writeSddContentSchema }) body: unknown,
  ) {
    return this.files.writeConstitution(projectId, body);
  }
  @Get("features")
  listFeatures(@Param("projectId") projectId: string) {
    return this.files.listFeatures(projectId);
  }
  @Get("features/:feature")
  getFeature(@Param("projectId") projectId: string, @Param("feature") feature: string) {
    return this.files.getFeature(projectId, feature);
  }
  @Put("active-feature")
  @Mutating()
  setActiveFeature(
    @Param("projectId") projectId: string,
    @Body({ schema: setActiveFeatureSchema }) body: unknown,
  ) {
    return this.files.setActiveFeature(projectId, body);
  }
  @Get("features/:feature/files/*")
  readFeatureFile(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Param("*") filePath: string,
  ) {
    return this.files.readFeatureFile(projectId, feature, filePath);
  }
  @Put("features/:feature/files/*")
  @Mutating()
  writeFeatureFile(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Param("*") filePath: string,
    @Body({ schema: writeSddContentSchema }) body: unknown,
  ) {
    return this.files.writeFeatureFile(projectId, feature, filePath, body);
  }

  // ---- 4. Helper scripts ----
  @Get("templates/:name")
  async resolveTemplate(@Param("projectId") projectId: string, @Param("name") name: string) {
    const env = await this.files.resolveTemplate(projectId, name);
    return httpResponse(env, statusFor(env));
  }
  @Post("features")
  async createFeature(
    @Param("projectId") projectId: string,
    @Body({ schema: createFeatureSchema }) body: unknown,
  ) {
    const { env, dryRun } = await this.files.createFeature(projectId, body, () => this.commands.ensureWritable());
    return httpResponse(env, env.ok ? (dryRun ? 200 : 201) : statusFor(env));
  }
  @Post("features/:feature/setup-plan")
  @Mutating()
  async setupPlan(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Body({ schema: setupPlanOrTasksSchema }) body: unknown,
  ) {
    const env = await this.files.setupPlanOrTasks(projectId, feature, "setup-plan", body);
    return httpResponse(env, statusFor(env));
  }
  @Post("features/:feature/setup-tasks")
  @Mutating()
  async setupTasks(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Body({ schema: setupPlanOrTasksSchema }) body: unknown,
  ) {
    const env = await this.files.setupPlanOrTasks(projectId, feature, "setup-tasks", body);
    return httpResponse(env, statusFor(env));
  }
  @Get("features/:feature/prerequisites")
  async checkPrerequisites(
    @Param("projectId") projectId: string,
    @Param("feature") feature: string,
    @Query({ schema: prerequisitesQuerySchema }) query: unknown,
  ) {
    const env = await this.files.checkPrerequisites(projectId, feature, query);
    return httpResponse(env, statusFor(env));
  }
}

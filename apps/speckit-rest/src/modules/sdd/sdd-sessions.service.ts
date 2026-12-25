import crypto from "node:crypto";
import fsSync from "node:fs";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import {
  COMMAND_NAME_RE,
  extractAssistantText,
  statusFor,
  toBool,
  type Envelope,
} from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { badRequest, notFound } from "../../common/errors.js";
import { httpResponse } from "../../common/http-response.js";
import { JobStore } from "../jobs/job-store.service.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import { SddCommandsService } from "./sdd-commands.service.js";
import {
  optionalId,
  optionalString,
  rejectUnknownKeys,
  requireBodyObj,
  requireInitialized,
  requireString,
  resolveFeatureDir,
} from "./sdd-parsers.js";

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
  at: string;
  jobId?: string;
}

export interface SddSession {
  id: string;
  project: string;
  command: string;
  feature?: string;
  integration: string;
  model?: string;
  createdAt: string;
  updatedAt: string;
  turns: SessionTurn[];
}

const SESSION_CREATE_KEYS = new Set(["command", "message", "feature", "integration", "model", "stream", "sync"]);
const SESSION_REPLY_KEYS = new Set(["message", "stream", "sync"]);

function formatSessionTranscript(session: SddSession, latestMessage: string): string {
  const lines = [
    `Continue this multi-turn Spec Kit session (id: ${session.id}, command: ${session.command}).`,
    `Previous turns:`,
  ];
  for (const t of session.turns) {
    lines.push(`[${t.role.toUpperCase()}]: ${t.text}`);
  }
  lines.push(`[USER]: ${latestMessage}`);
  lines.push(`Respond to the latest user message and apply any requested updates to the project artifacts.`);
  return lines.join("\n\n");
}

@Injectable()
export class SddSessionsService {
  private readonly sessions = new Map<string, SddSession>();
  private readonly persistPath: string | undefined;

  constructor(
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
    @Inject(ProjectRegistry) private readonly projects: ProjectRegistry,
    @Inject(JobStore) private readonly jobs: JobStore,
    @Inject(SddCommandsService) private readonly commands: SddCommandsService,
  ) {
    this.persistPath = config.stateDir ? path.resolve(path.join(config.stateDir, "sessions.json")) : undefined;
    if (this.persistPath && fsSync.existsSync(this.persistPath)) {
      try {
        const arr = JSON.parse(fsSync.readFileSync(this.persistPath, "utf8")) as SddSession[];
        if (Array.isArray(arr)) {
          for (const s of arr) if (s?.id) this.sessions.set(s.id, s);
        }
      } catch {
        /* ignore corrupt state */
      }
    }
  }

  private save(): void {
    if (!this.persistPath) return;
    try {
      fsSync.mkdirSync(path.dirname(this.persistPath), { recursive: true, mode: 0o700 });
      const tmp = `${this.persistPath}.${process.pid}.${Date.now()}.tmp`;
      fsSync.writeFileSync(tmp, JSON.stringify([...this.sessions.values()]), { mode: 0o600 });
      fsSync.renameSync(tmp, this.persistPath);
    } catch {
      /* best-effort persistence */
    }
  }

  private put(s: SddSession): void {
    this.sessions.set(s.id, s);
    this.save();
  }

  async list(projectId: string) {
    await this.projects.resolve(projectId);
    const list = [...this.sessions.values()]
      .filter((s) => s.project === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { ok: true, sessions: list };
  }

  async get(projectId: string, sessionId: string) {
    await this.projects.resolve(projectId);
    const s = this.sessions.get(sessionId);
    if (!s || s.project !== projectId) throw notFound("Session not found");
    return { ok: true, session: s };
  }

  async remove(projectId: string, sessionId: string) {
    await this.projects.resolve(projectId);
    const s = this.sessions.get(sessionId);
    if (!s || s.project !== projectId) throw notFound("Session not found");
    this.sessions.delete(sessionId);
    this.save();
    return { ok: true, deleted: sessionId };
  }

  async create(projectId: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);

    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, SESSION_CREATE_KEYS);
    const command = optionalString(body, "command", 128) ?? "speckit.clarify";
    if (command !== "prompt" && !COMMAND_NAME_RE.test(command)) {
      throw badRequest(`Invalid session command "${command}" (expected "prompt" or speckit.<name>)`);
    }
    const message = optionalString(body, "message") ?? "";
    if (command === "prompt" && !message.trim()) throw badRequest(`"message" is required when command is "prompt"`);

    const feature = optionalString(body, "feature", 128);
    if (feature) await resolveFeatureDir(projectDir, feature);
    const integration = optionalId(body, "integration") ?? "auto";
    const model = optionalId(body, "model");
    const stream = body["stream"] !== undefined && toBool("stream", body["stream"]);
    const sync = body["sync"] !== undefined && toBool("sync", body["sync"]);

    const now = new Date().toISOString();
    const session: SddSession = {
      id: crypto.randomUUID(),
      project: projectId,
      command,
      ...(feature ? { feature } : {}),
      integration,
      ...(model ? { model } : {}),
      createdAt: now,
      updatedAt: now,
      turns: [{ role: "user", text: message, at: now }],
    };
    this.put(session);

    const recordAssistant = (env: Envelope) => {
      session.turns.push({ role: "assistant", text: extractAssistantText(env), at: new Date().toISOString() });
      session.updatedAt = new Date().toISOString();
      this.put(session);
    };

    const { label, execute } = this.commands.buildDispatcher({
      kind: command === "prompt" ? "prompt" : "command",
      ...(command !== "prompt" ? { commandName: command } : {}),
      projectDir,
      inputValue: message,
      ...(feature ? { feature } : {}),
      integration,
      ...(model ? { model } : {}),
      stream,
      capture: !stream,
      onComplete: recordAssistant,
    });

    if (!sync) {
      const view = this.jobs.create({ command: `${label} (session)`, project: projectId }, (ctl) =>
        execute({ timeoutMs: this.config.jobTimeoutMs, signal: ctl.signal, onChunk: ctl.log }, ctl.markRunning),
      );
      session.turns[0]!.jobId = view.id;
      this.put(session);
      return httpResponse(
        {
          ok: true,
          session,
          job: view,
          links: {
            session: `/v1/projects/${projectId}/sdd/sessions/${session.id}`,
            reply: `/v1/projects/${projectId}/sdd/sessions/${session.id}/reply`,
            job: `/v1/jobs/${view.id}`,
            events: `/v1/jobs/${view.id}/events`,
          },
        },
        202,
        { Location: `/v1/jobs/${view.id}` },
      );
    }

    const env = await execute({ timeoutMs: this.config.jobTimeoutMs });
    return httpResponse({ ...env, session }, env.ok ? 201 : statusFor(env));
  }

  async replyToSession(projectId: string, sessionId: string, rawBody: unknown) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);

    const session = this.sessions.get(sessionId);
    if (!session || session.project !== projectId) throw notFound("Session not found");

    const body = requireBodyObj(rawBody);
    rejectUnknownKeys(body, SESSION_REPLY_KEYS);
    const message = requireString(body, "message");
    if (!message.trim()) throw badRequest(`"message" must not be empty`);
    const stream = body["stream"] !== undefined && toBool("stream", body["stream"]);
    const sync = body["sync"] !== undefined && toBool("sync", body["sync"]);

    const promptWithHistory = formatSessionTranscript(session, message);
    const userTurn: SessionTurn = { role: "user", text: message, at: new Date().toISOString() };
    session.turns.push(userTurn);
    session.updatedAt = userTurn.at;
    this.put(session);

    const recordAssistant = (env: Envelope) => {
      session.turns.push({ role: "assistant", text: extractAssistantText(env), at: new Date().toISOString() });
      session.updatedAt = new Date().toISOString();
      this.put(session);
    };

    const { label, execute } = this.commands.buildDispatcher({
      kind: session.command === "prompt" ? "prompt" : "command",
      ...(session.command !== "prompt" ? { commandName: session.command } : {}),
      projectDir,
      inputValue: promptWithHistory,
      ...(session.feature ? { feature: session.feature } : {}),
      integration: session.integration,
      ...(session.model ? { model: session.model } : {}),
      stream,
      capture: !stream,
      onComplete: recordAssistant,
    });

    if (!sync) {
      const view = this.jobs.create({ command: `${label} (reply)`, project: projectId }, (ctl) =>
        execute({ timeoutMs: this.config.jobTimeoutMs, signal: ctl.signal, onChunk: ctl.log }, ctl.markRunning),
      );
      userTurn.jobId = view.id;
      this.put(session);
      return httpResponse(
        {
          ok: true,
          session,
          job: view,
          links: { self: `/v1/jobs/${view.id}`, events: `/v1/jobs/${view.id}/events` },
        },
        202,
        { Location: `/v1/jobs/${view.id}` },
      );
    }

    const env = await execute({ timeoutMs: this.config.jobTimeoutMs });
    return httpResponse({ ...env, session }, statusFor(env));
  }
}

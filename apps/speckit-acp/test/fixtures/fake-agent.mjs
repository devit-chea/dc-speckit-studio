// Minimal ACP agent used by tests: echoes prompts, asks permission when the
// prompt mentions "permission", asks a question (ACP elicitation) for "ask <scenario>",
// publishes a plan for "plan", and reports its cwd so tests can check it.
// Like real agents, it keeps its own conversation history (shared by every instance
// in the process), so a new instance can load, resume, or delete a saved session.
import { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError } from "@agentclientprotocol/sdk";
import crypto from "node:crypto";
import fs from "node:fs";
import { Readable, Writable } from "node:stream";

/** sessionId → { cwd, mcpServerCount, exchanges: [{ prompt, reply }] }. The agent's own "history". */
export const fakeConversations = new Map();

function loadPersistedConversations() {
  const file = process.env.FAKE_AGENT_STATE_FILE;
  if (!file || !fs.existsSync(file)) return;
  try {
    const entries = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const [k, v] of entries) fakeConversations.set(k, v);
  } catch { /* ignore */ }
}

function savePersistedConversations() {
  const file = process.env.FAKE_AGENT_STATE_FILE;
  if (!file) return;
  fs.writeFileSync(file, JSON.stringify([...fakeConversations.entries()]), "utf8");
}

loadPersistedConversations();

/** What the most recent client declared in `initialize`, so tests can check what the gateway advertises. */
export const lastClientCapabilities = { value: null };
/** The prompt content blocks received on the most recent `session/prompt` request. */
export const lastPromptBlocks = { value: null };

/** Every capability on, as Claude Code declares (research R1); tests turn pieces off. */
export const ALL_CAPABILITIES = { loadSession: true, resume: true, delete: true, image: true };

function agentCapabilities({ loadSession, resume, delete: canDelete, image, steering, meta }) {
  const sessionCapabilities = {};
  if (resume) sessionCapabilities.resume = {};
  if (canDelete) sessionCapabilities.delete = {};
  const result = { loadSession, sessionCapabilities };
  if (image !== undefined || steering !== undefined) {
    result.promptCapabilities = {
      ...(image !== undefined ? { image } : {}),
      ...(steering !== undefined ? { steering } : {}),
    };
  }
  if (meta !== undefined) {
    result._meta = meta;
  }
  return result;
}

const MODES = {
  currentModeId: "ask",
  availableModes: [
    { id: "ask", name: "Ask", description: "Ask before editing" },
    { id: "yolo", name: "YOLO", description: "Edit without asking" },
  ],
};

function configOptions(state) {
  return [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: state.model,
      options: [
        {
          group: "fast",
          name: "Fast",
          options: [
            { value: "neon-mini", name: "Neon Mini" },
            { value: "text-only", name: "Text Only", _meta: { vision: false } },
          ],
        },
        {
          group: "smart",
          name: "Smart",
          options: [{ value: "neon-4", name: "Gemini 4 Neon", _meta: { vision: true } }],
        },
      ],
    },
    {
      id: "effort",
      name: "Reasoning",
      category: "thought_level",
      type: "select",
      currentValue: state.effort,
      options: [
        { value: "low", name: "Low" },
        { value: "extra", name: "Extra" },
      ],
    },
    { id: "web", name: "Web search", type: "boolean", currentValue: state.web },
  ];
}

/** Elicitation requests by scenario, shaped like real agents send them (Antigravity's `ask_question`). */
export const QUESTION_FIXTURES = {
  choice: {
    mode: "form",
    message: "What kind of middleware would you like me to code?",
    requestedSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          title: "Middleware kind",
          oneOf: [
            { const: "1", title: "(Recommended) Add a new Fastify hook" },
            { const: "2", title: "Extract the existing hooks" },
            { const: "3", title: "Add Express-style middleware support" },
            { const: "4", title: "Write a standalone example" },
          ],
        },
        kind_other: { type: "string", title: "Other", description: "Optional free-form answer" },
      },
      required: ["kind"],
    },
  },
  form: {
    mode: "form",
    message: "A few details before I start.",
    requestedSchema: {
      type: "object",
      title: "Project setup",
      properties: {
        name: { type: "string", title: "Feature name", minLength: 2, maxLength: 40, pattern: "^[a-z-]+$" },
        email: { type: "string", title: "Owner email", format: "email" },
        due: { type: "string", title: "Due date", format: "date" },
        port: { type: "integer", title: "Port", minimum: 1, maximum: 65535, default: 8080 },
        ratio: { type: "number", title: "Sample ratio", minimum: 0, maximum: 1 },
        withTests: { type: "boolean", title: "Include tests", default: true },
        platforms: {
          type: "array",
          title: "Platforms",
          minItems: 1,
          maxItems: 2,
          items: { type: "string", enum: ["web", "ios", "android"] },
        },
      },
      required: ["name", "port", "platforms"],
    },
  },
  url: { mode: "url", message: "Sign in to continue.", elicitationId: "auth-1", url: "https://example.com/auth" },
  http: { mode: "url", message: "Open this page.", elicitationId: "plain-1", url: "http://example.com/page" },
  withdraw: { mode: "form", message: "Never mind soon.", requestedSchema: { type: "object", properties: { x: { type: "string" } } } },
  weird: { mode: "_custom", message: "Something new." },
};

const PLAN_STEPS = [
  [
    { content: "Read the spec", priority: "high", status: "completed" },
    { content: "Write the code", priority: "medium", status: "in_progress" },
    { content: "Run the tests", priority: "low", status: "pending" },
  ],
  [
    { content: "Read the spec", priority: "high", status: "completed" },
    { content: "Write the code", priority: "medium", status: "completed" },
    { content: "Run the tests", priority: "low", status: "in_progress" },
  ],
];

/**
 * @param {{
 *   capabilities?: { loadSession: boolean, resume: boolean, delete: boolean, image?: boolean },
 *   rawCapabilities?: object,
 *   hangOnDelete?: boolean,
 *   nativeTitle?: string | null | ((text: string, turnIndex: number) => string | null | undefined),
 *   nativeTitleDelayMs?: number,
 *   nativeTitleAsync?: boolean,
 *   titleResponse?: string | ((promptText: string) => string),
 *   titleDelayMs?: number,
 *   titleError?: string | Error,
 *   titleTimeout?: boolean,
 *   titleRequestPermission?: boolean,
 *   titleRequestElicitation?: boolean,
 *   titleChunkSpamBytes?: number,
 *   turnDelayMs?: number,
 *   rateLimits?: object,
 *   counters?: {
 *     spawns: number,
 *     titleSpawns: number,
 *     titlePrompts: string[],
 *     deletes: number,
 *     titleDeletes: number,
 *     cancels: number,
 *     permissionOutcomes: string[],
 *     elicitationOutcomes: string[],
 *     mcpServerCounts: number[],
 *     clientCapabilities: unknown[],
 *   },
 * }} [options]
 *   `rawCapabilities` replaces the declared capabilities verbatim (to test malformed declarations);
 *   `hangOnDelete` never answers session/delete (to test the gateway's timeout).
 */
export function createFakeAgent(options = {}) {
  const capabilities = options.capabilities ?? ALL_CAPABILITIES;
  const cancelled = new Set();
  const titleSessions = new Set();
  const pendingTimers = new Set();
  const state = { model: "neon-mini", effort: "low", web: false };
  const counters = options.counters ?? null;
  if (counters) counters.spawns += 1;
  let cwd = "";
  let turnIndex = 0;
  /** Active top-level prompt turn per sessionId, used to simulate concurrent mid-turn steering. */
  const activeTurns = new Map();

  const sleep = (ms, sessionId) =>
    new Promise((resolve) => {
      if (ms <= 0) return resolve();
      const timer = setTimeout(() => {
        pendingTimers.delete(timer);
        resolve();
      }, ms);
      timer.unref?.();
      pendingTimers.add(timer);
      if (sessionId && cancelled.has(sessionId)) {
        clearTimeout(timer);
        pendingTimers.delete(timer);
        resolve();
      }
    });

  const requireConversation = (sessionId) => {
    const conversation = fakeConversations.get(sessionId);
    if (!conversation) throw RequestError.sessionNotFound(sessionId);
    return conversation;
  };
  const open = (sessionId, params) => {
    const conversation = requireConversation(sessionId);
    cwd = params.cwd;
    conversation.mcpServerCount = params.mcpServers?.length ?? 0;
    return conversation;
  };

  return agent({ name: "fake-agent" })
    .onRequest(methods.agent.initialize, (ctx) => {
      const clientCaps = ctx.params.clientCapabilities ?? null;
      lastClientCapabilities.value = clientCaps;
      if (counters) counters.clientCapabilities.push(clientCaps);
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: options.rawCapabilities ?? agentCapabilities(capabilities),
        agentInfo: options.agentInfo ?? { name: "fake-agent", title: "Fake Agent", version: "1.0.0" },
      };
    })
    .onRequest(methods.agent.session.new, (ctx) => {
      cwd = ctx.params.cwd;
      const sessionId = crypto.randomUUID();
      const mcpCount = ctx.params.mcpServers.length;
      if (counters) counters.mcpServerCounts.push(mcpCount);
      fakeConversations.set(sessionId, { cwd, mcpServerCount: mcpCount, exchanges: [] });
      savePersistedConversations();
      return { sessionId, modes: MODES, configOptions: configOptions(state) };
    })
    .onRequest(methods.agent.session.load, async (ctx) => {
      if (!capabilities.loadSession) throw RequestError.methodNotFound(methods.agent.session.load);
      const { sessionId } = ctx.params;
      const conversation = open(sessionId, ctx.params);
      // Replay the history as session/update notifications before answering, as ACP requires.
      for (const { prompt, images, reply } of conversation.exchanges) {
        for (const image of images ?? []) {
          await ctx.client.notify(methods.client.session.update, {
            sessionId,
            update: { sessionUpdate: "user_message_chunk", content: { type: "image", mimeType: image.mimeType, data: image.data } },
          });
        }
        if (prompt || !(images && images.length > 0)) {
          await ctx.client.notify(methods.client.session.update, {
            sessionId,
            update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: prompt } },
          });
        }
        await ctx.client.notify(methods.client.session.update, {
          sessionId,
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: reply } },
        });
      }
      return { modes: MODES, configOptions: configOptions(state) };
    })
    .onRequest(methods.agent.session.resume, (ctx) => {
      if (!capabilities.resume) throw RequestError.methodNotFound(methods.agent.session.resume);
      open(ctx.params.sessionId, ctx.params);
      return { modes: MODES, configOptions: configOptions(state) };
    })
    .onRequest(methods.agent.session.delete, (ctx) => {
      if (!capabilities.delete) throw RequestError.methodNotFound(methods.agent.session.delete);
      if (options.hangOnDelete) return new Promise(() => {});
      requireConversation(ctx.params.sessionId);
      fakeConversations.delete(ctx.params.sessionId);
      if (counters) {
        counters.deletes += 1;
        if (titleSessions.has(ctx.params.sessionId)) counters.titleDeletes += 1;
      }
      savePersistedConversations();
      return {};
    })
    .onRequest(methods.agent.session.setMode, () => ({}))
    .onRequest(methods.agent.session.setConfigOption, (ctx) => {
      state[ctx.params.configId] = ctx.params.value;
      // Picking the big model raises the reasoning level, like real harnesses that couple options.
      if (ctx.params.configId === "model" && ctx.params.value === "neon-4") state.effort = "extra";
      return { configOptions: configOptions(state) };
    })
    .onNotification(methods.agent.session.cancel, (ctx) => {
      cancelled.add(ctx.params.sessionId);
      const active = activeTurns.get(ctx.params.sessionId);
      if (active) active.wakeCancel();
      if (counters) counters.cancels += 1;
    })
    .onRequest(methods.agent.session.prompt, async (ctx) => {
      const { sessionId } = ctx.params;
      const text = ctx.params.prompt.map((b) => (b.type === "text" ? b.text : "")).join("");
      const images = ctx.params.prompt
        .filter((b) => b.type === "image")
        .map((b) => ({ mimeType: b.mimeType, data: b.data }));
      const say = (message) =>
        ctx.client.notify(methods.client.session.update, {
          sessionId,
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: message } },
        });

      const isTitlePrompt = text.includes("<user_prompt>");
      if (isTitlePrompt) {
        titleSessions.add(sessionId);
        if (counters) {
          counters.titleSpawns += 1;
          counters.titlePrompts.push(text);
        }
        if (options.titleTimeout) {
          await new Promise((resolve) => {
            const check = setInterval(() => {
              if (cancelled.has(sessionId)) {
                clearInterval(check);
                resolve();
              }
            }, 15);
            check.unref?.();
          });
          return { stopReason: "cancelled" };
        }
        if (options.titleDelayMs) {
          await sleep(options.titleDelayMs, sessionId);
          if (cancelled.has(sessionId)) return { stopReason: "cancelled" };
        }
        if (options.titleError) {
          const msg = options.titleError instanceof Error ? options.titleError.message : String(options.titleError);
          throw RequestError.internalError(msg);
        }
        if (options.titleRequestPermission) {
          const res = await ctx.client.request(methods.client.session.requestPermission, {
            sessionId,
            toolCall: { toolCallId: "title-perm-1", title: "Run shell", kind: "execute", status: "pending" },
            options: [
              { optionId: "allow", name: "Allow", kind: "allow_once" },
              { optionId: "reject", name: "Reject", kind: "reject_once" },
            ],
          });
          if (counters) {
            counters.permissionOutcomes.push(res.outcome.outcome === "selected" ? res.outcome.optionId : res.outcome.outcome);
          }
        }
        if (options.titleRequestElicitation) {
          const res = await ctx.client.request(methods.client.elicitation.create, {
            sessionId,
            mode: "form",
            message: "Need secret?",
            requestedSchema: { type: "object", properties: { s: { type: "string" } } },
          });
          if (counters) counters.elicitationOutcomes.push(res.action);
        }
        if (options.titleChunkSpamBytes && options.titleChunkSpamBytes > 0) {
          const chunk = "A".repeat(1024);
          const count = Math.ceil(options.titleChunkSpamBytes / 1024);
          for (let i = 0; i < count; i += 1) {
            await say(chunk);
          }
          return { stopReason: "end_turn" };
        }
        const reply =
          typeof options.titleResponse === "function"
            ? options.titleResponse(text)
            : options.titleResponse !== undefined
              ? options.titleResponse
              : `echo: ${text}`;
        await say(reply);
        return { stopReason: "end_turn" };
      }

      lastPromptBlocks.value = ctx.params.prompt;
      if (counters?.prompts) counters.prompts.push({ text, images });

      // Concurrent `session/prompt` while a turn is already running simulates mid-turn steering.
      const existingActive = activeTurns.get(sessionId);
      if (existingActive) {
        if (counters?.steers) counters.steers.push({ text, images });
        const steerMode = options.steerMode ?? "shared";
        if (steerMode === "reject-fast" || text.includes("reject-steer")) {
          throw RequestError.internalError(
            options.steerError ??
              `Can't add this prompt to session ${sessionId}: steering rejected`,
          );
        }
        if (steerMode === "reject-when-waiting" && existingActive.isWaitingForInput) {
          throw RequestError.internalError(
            options.steerError ??
              `Can't add this prompt to session ${sessionId}: the running prompt is waiting for a permission or question answer; answer it or send session/cancel, then send this prompt again`,
          );
        }
        if (steerMode === "reject-late") {
          await sleep(options.steerLateRejectDelayMs ?? 120, sessionId);
          throw RequestError.internalError(options.steerError ?? "Late steering error");
        }
        const steerImgSummary =
          images.length > 0 ? ` [images: ${images.map((i) => `${i.mimeType}:${i.data.length}`).join(",")}]` : "";
        const steerReply = `steered: ${text}${steerImgSummary}`;
        await say(steerReply);
        fakeConversations.get(sessionId)?.exchanges.push({ prompt: text, images, reply: steerReply });
        savePersistedConversations();
        if (steerMode === "immediate-ack") {
          return { stopReason: "end_turn" };
        }
        // "shared": stay open until the primary turn settles or cancels.
        await existingActive.done;
        return { stopReason: cancelled.has(sessionId) ? "cancelled" : "end_turn" };
      }

      cancelled.delete(sessionId);
      let resolveDone;
      let wakeCancel = () => {};
      const done = new Promise((resolve) => {
        resolveDone = resolve;
      });
      const activeEntry = {
        done,
        isWaitingForInput: false,
        wakeCancel: () => wakeCancel(),
      };
      activeTurns.set(sessionId, activeEntry);

      try {
      turnIndex += 1;
      const currentTurn = turnIndex;

      if (options.turnDelayMs) {
        await new Promise((resolve) => {
          if (cancelled.has(sessionId)) return resolve();
          const timer = setTimeout(() => {
            pendingTimers.delete(timer);
            resolve();
          }, options.turnDelayMs);
          timer.unref?.();
          pendingTimers.add(timer);
          wakeCancel = () => {
            clearTimeout(timer);
            pendingTimers.delete(timer);
            resolve();
          };
        });
        if (cancelled.has(sessionId)) return { stopReason: "cancelled" };
      }
      if (options.waitForTurnGate) {
        await new Promise((resolve) => {
          if (cancelled.has(sessionId)) return resolve();
          wakeCancel = resolve;
          Promise.resolve(options.waitForTurnGate(sessionId, text)).then(resolve, resolve);
        });
        if (cancelled.has(sessionId)) return { stopReason: "cancelled" };
      }

      const emitNativeTitle = async () => {
        if (options.nativeTitle === undefined) return;
        const resolved =
          typeof options.nativeTitle === "function" ? options.nativeTitle(text, currentTurn) : options.nativeTitle;
        if (resolved === undefined) return;
        try {
          await ctx.client.notify(methods.client.session.update, {
            sessionId,
            update: { sessionUpdate: "session_info_update", title: resolved },
          });
        } catch {
          /* client already closed */
        }
      };

      if (options.nativeTitle !== undefined && options.nativeTitleAsync) {
        const timer = setTimeout(() => {
          pendingTimers.delete(timer);
          void emitNativeTitle();
        }, options.nativeTitleDelayMs ?? 0);
        timer.unref?.();
        pendingTimers.add(timer);
      } else if (options.nativeTitle !== undefined) {
        if (options.nativeTitleDelayMs) await sleep(options.nativeTitleDelayMs, sessionId);
        await emitNativeTitle();
      }

      const imageSummary = images.length > 0 ? ` [images: ${images.map((i) => `${i.mimeType}:${i.data.length}`).join(",")}]` : "";
      const reply = text
        ? `echo: ${text}${imageSummary} (cwd ${cwd})`
        : `echo:${imageSummary} (cwd ${cwd})`;
      await say(reply);
      fakeConversations.get(sessionId)?.exchanges.push({ prompt: text, images, reply });
      savePersistedConversations();
      await ctx.client.notify(methods.client.session.update, {
        sessionId,
        update: {
          sessionUpdate: "usage_update",
          used: 42_000,
          size: 200_000,
          cost: { amount: 0.03, currency: "USD" },
          ...(options.rateLimits ? { _meta: { rate_limits: options.rateLimits } } : {}),
        },
      });
      if (text.includes("permission")) {
        activeEntry.isWaitingForInput = true;
        const res = await ctx.client.request(methods.client.session.requestPermission, {
          sessionId,
          toolCall: { toolCallId: "tool-1", title: "Write spec.md", kind: "edit", status: "pending" },
          options: [
            { optionId: "allow", name: "Allow", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        });
        activeEntry.isWaitingForInput = false;
        await say(`permission: ${res.outcome.outcome === "selected" ? res.outcome.optionId : "cancelled"}`);
        if (res.outcome.outcome === "cancelled" || cancelled.has(sessionId)) return { stopReason: "cancelled" };
      }
      if (text.includes("plan")) {
        for (const entries of PLAN_STEPS) {
          await ctx.client.notify(methods.client.session.update, { sessionId, update: { sessionUpdate: "plan", entries } });
        }
      }
      const scenario = /\bask (\w+)/.exec(text)?.[1];
      const fixture = scenario ? QUESTION_FIXTURES[scenario] : undefined;
      if (fixture) {
        const request = { sessionId, ...(scenario === "choice" ? { toolCallId: "tool-ask" } : {}), ...fixture };
        // "withdraw" gives up on its own question, as an agent does when it stops waiting.
        const abort = new AbortController();
        if (scenario === "withdraw") setTimeout(() => abort.abort(), 50);
        activeEntry.isWaitingForInput = true;
        try {
          const res = await ctx.client.request(methods.client.elicitation.create, request, { cancellationSignal: abort.signal });
          activeEntry.isWaitingForInput = false;
          await say(`elicitation: ${res.action} ${JSON.stringify(res.content ?? null)}`);
          if (res.action === "accept" && fixture.mode === "url") {
            await ctx.client.notify(methods.client.elicitation.complete, { elicitationId: fixture.elicitationId });
          }
          if (res.action === "cancel" || cancelled.has(sessionId)) return { stopReason: "cancelled" };
        } catch {
          activeEntry.isWaitingForInput = false;
          await say("elicitation: withdrawn");
        }
      }
      return { stopReason: "end_turn" };
      } finally {
        if (activeTurns.get(sessionId) === activeEntry) {
          activeTurns.delete(sessionId);
        }
        resolveDone();
      }
    });
}

function optionsFromEnv() {
  const opts = {};
  if (process.env.FAKE_AGENT_TITLE_RESPONSE !== undefined) opts.titleResponse = process.env.FAKE_AGENT_TITLE_RESPONSE;
  if (process.env.FAKE_AGENT_TITLE_DELAY_MS) opts.titleDelayMs = Number(process.env.FAKE_AGENT_TITLE_DELAY_MS);
  if (process.env.FAKE_AGENT_TITLE_ERROR) opts.titleError = process.env.FAKE_AGENT_TITLE_ERROR;
  if (process.env.FAKE_AGENT_TITLE_TIMEOUT === "1" || process.env.FAKE_AGENT_TITLE_TIMEOUT === "true") opts.titleTimeout = true;
  if (process.env.FAKE_AGENT_NATIVE_TITLE !== undefined) opts.nativeTitle = process.env.FAKE_AGENT_NATIVE_TITLE;
  if (process.env.FAKE_AGENT_NATIVE_TITLE_DELAY_MS) opts.nativeTitleDelayMs = Number(process.env.FAKE_AGENT_NATIVE_TITLE_DELAY_MS);
  if (process.env.FAKE_AGENT_TURN_DELAY_MS) opts.turnDelayMs = Number(process.env.FAKE_AGENT_TURN_DELAY_MS);
  return opts;
}

// Run as a stdio agent when executed directly (used by the child-process test).
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  createFakeAgent(optionsFromEnv()).connect(
    ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
  );
}

import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AgentComposer,
  ComposerOptionsMenuContent,
  createComposerDraftStore,
  shouldCancelTurnOnEscape,
  type AgentComposerProps,
  type ComposerRuntimeConfig,
} from "../src/index.js";

function makeRuntime(overrides: Partial<ComposerRuntimeConfig> = {}): ComposerRuntimeConfig {
  return {
    agents: [
      {
        id: "support-bot",
        label: "Support Assistant",
        description: "Handles customer tickets",
        isAvailable: true,
      },
    ],
    hasLoadedAgents: true,
    agentId: "support-bot",
    onAgentChange: vi.fn(),
    canSwitchAgent: true,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: vi.fn(),
    onSetConfig: vi.fn(),
    ...overrides,
  };
}

function renderGeneric(props: Partial<AgentComposerProps> = {}) {
  return renderToStaticMarkup(
    createElement(Theme, {
      theme: neutralTheme,
      children: createElement(AgentComposer, {
        draftStore: createComposerDraftStore(""),
        onSubmit: vi.fn(),
        onStop: vi.fn(),
        agentLabel: "Support Assistant",
        status: "ready",
        isBusy: false,
        isDisabled: false,
        isStarting: false,
        runtime: makeRuntime(),
        ...props,
      }),
    }),
  );
}

describe("Generic AgentComposer (non-Studio consumer)", () => {
  it("should render cleanly with minimal props and omit optional options menu, attachments, and drawers", () => {
    const html = renderGeneric();
    expect(html).toContain("Support Assistant · Ready");
    expect(html).toContain('aria-label="Message Support Assistant"');
    expect(html).not.toContain('aria-label="Attach images"');
    expect(html).not.toContain('aria-label="Agent options"');
    expect(html).not.toContain('data-steering-drawer="true"');
  });

  it("should support custom domain commands, mentions, options menu, header metadata, and drawers without modifying package code", () => {
    const html = renderGeneric({
      draftStore: createComposerDraftStore("Draft reply"),
      commands: [{ name: "summarize", description: "Summarize ticket thread" }],
      mentions: [
        {
          id: "ticket-42",
          label: "Ticket #42",
          subtitle: "Billing inquiry",
          badge: { label: "Priority", variant: "warning" },
          keywords: ["billing", "urgent"],
        },
      ],
      headerMeta: createElement("span", { "data-custom-meta": "true" }, "EU-West Region"),
      footerLeadingActions: createElement("button", { type: "button", "aria-label": "Custom mic" }, "Mic"),
      drawer: createElement("div", { "data-custom-drawer": "true" }, "Customer Context"),
      trailingDrawer: createElement("div", { "data-custom-trailing": "true" }, "Dictation Status"),
      optionsMenu: {
        sections: [
          {
            id: "policies",
            title: "Policies",
            items: [
              {
                kind: "checkbox",
                id: "redact-pii",
                label: "Redact PII",
                checked: true,
                onChange: vi.fn(),
              },
            ],
          },
        ],
      },
      containerDataAttributes: { "data-consumer-id": "helpdesk-1" },
    });

    expect(html).toContain('data-consumer-id="helpdesk-1"');
    expect(html).toContain('data-custom-meta="true"');
    expect(html).toContain("EU-West Region");
    expect(html).toContain('aria-label="Custom mic"');
    expect(html).toContain('data-custom-drawer="true"');
    expect(html).toContain('data-custom-trailing="true"');
    expect(html).toContain('aria-label="Agent options"');
    expect(html).toContain("Message Support Assistant — / for commands, @ for mentions");

    const menuHtml = renderToStaticMarkup(
      createElement(Theme, {
        theme: neutralTheme,
        children: createElement(ComposerOptionsMenuContent, {
          sections: [
            {
              id: "policies",
              title: "Policies",
              items: [
                {
                  kind: "checkbox",
                  id: "redact-pii",
                  label: "Redact PII",
                  checked: true,
                  onChange: vi.fn(),
                },
                {
                  kind: "radio-group",
                  id: "tone",
                  label: "Tone",
                  value: "friendly",
                  onChange: vi.fn(),
                  options: [
                    { value: "friendly", label: "Friendly" },
                    { value: "formal", label: "Formal" },
                  ],
                },
              ],
            },
          ],
        }),
      }),
    );
    expect(menuHtml).toContain("Policies");
    expect(menuHtml).toContain("Redact PII");
    expect(menuHtml).toContain("Friendly");
    expect(menuHtml).toContain("Formal");
  });

  it("should show generic empty-catalog notice when no agents are configured", () => {
    const html = renderGeneric({
      status: null,
      runtime: makeRuntime({ agents: [], agentId: "", hasLoadedAgents: true }),
    });
    expect(html).toContain("No agents configured.");
    expect(html).toContain("No agents available");
  });

  it("should render vision gating warning and disable attach when session does not support images", () => {
    const html = renderGeneric({
      attachments: {
        images: [
          {
            id: "img-1",
            name: "screen.png",
            mimeType: "image/png",
            byteSize: 1024,
            data: "AA==",
            previewUrl: "blob:screen",
          },
        ],
        error: null,
        vision: { isSupported: false, reason: "Text-only model active." },
        onAddFiles: vi.fn(),
        onRemoveImage: vi.fn(),
      },
    });
    expect(html).toContain("Text-only model active.");
    expect(html).toContain("Remove staged images or switch to a vision-capable agent or model to send.");
    const attachBtn = html.match(/<button[^>]*aria-label="Attach images"[^>]*>/)?.[0];
    expect(attachBtn).toContain("disabled");
  });

  it("should render steering queue items, dual controls, and working-ring stop button", () => {
    const html = renderGeneric({
      isBusy: true,
      draftStore: createComposerDraftStore("Focus on unit tests"),
      runtime: makeRuntime({
        steering: {
          isSupported: true,
          isBlockedByInteraction: false,
          items: [
            { id: "s-1", text: "Skip docs", at: "2026-12-22T10:00:00Z", status: "pending" },
            { id: "s-2", text: "In flight", at: "2026-12-22T10:00:01Z", status: "submitting" },
          ],
          onEditItem: vi.fn(),
          onSubmitItem: vi.fn(),
          onCancelItem: vi.fn(),
        },
      }),
    });
    expect(html).toContain('data-working-ring="true"');
    expect(html).toContain("acu-working-ring");
    expect(html).toContain('data-steer-send="true"');
    expect(html).toContain('data-steering-drawer="true"');
    expect(html).toContain("Skip docs");
    expect(html).toContain("Sending…");
  });

  it("should render compact placeholders and isolate two side-by-side composer instances", () => {
    const storeA = createComposerDraftStore("First panel draft");
    const storeB = createComposerDraftStore("");

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: neutralTheme,
        children: createElement(
          "div",
          null,
          createElement(AgentComposer, {
            draftStore: storeA,
            onSubmit: vi.fn(),
            onStop: vi.fn(),
            agentLabel: "Agent One",
            status: "ready",
            isBusy: false,
            isDisabled: false,
            isStarting: false,
            isCompact: true,
            runtime: makeRuntime({ agentId: "support-bot" }),
            containerDataAttributes: { "data-instance": "one" },
          }),
          createElement(AgentComposer, {
            draftStore: storeB,
            onSubmit: vi.fn(),
            onStop: vi.fn(),
            agentLabel: "Agent Two",
            status: "ready",
            isBusy: true,
            isDisabled: false,
            isStarting: false,
            isCompact: true,
            runtime: makeRuntime({ agentId: "support-bot" }),
            containerDataAttributes: { "data-instance": "two" },
          }),
        ),
      }),
    );

    expect(html).toContain('data-instance="one"');
    expect(html).toContain('data-instance="two"');
    expect(html).toContain("Agent One · Ready");
    expect(html).toContain("Agent Two · Working");
    expect(html).toContain("Ask Agent One");
  });

  it("should allow Escape cancellation only when no overlay is open and event is unhandled", () => {
    const emptyDoc = { querySelector: () => null };
    const openMenuDoc = { querySelector: () => ({}) as Element };

    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: false }, emptyDoc)).toBe(true);
    expect(shouldCancelTurnOnEscape({ key: "Enter", defaultPrevented: false }, emptyDoc)).toBe(false);
    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: true }, emptyDoc)).toBe(false);
    expect(shouldCancelTurnOnEscape({ key: "Escape", defaultPrevented: false }, openMenuDoc)).toBe(false);
  });
});

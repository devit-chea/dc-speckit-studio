# `@speckit-studio/agent-chat-ui`

Generic, domain-agnostic agent chat composer UI and headless core primitives built for reuse across agentic web applications.

## Entrypoints

| Import Path | Purpose | Runtime Dependencies |
| --- | --- | --- |
| `@speckit-studio/agent-chat-ui` | Generic `AgentComposer`, standalone drawers (`ComposerImageDrawer`, `ComposerSteeringDrawer`), `ComposerOptionsMenu`, `ComposerUsageMeter`, `ComposerWorkingStopButton`, `DefaultAgentIcon`, `useComposerDraftValue`, plus all core exports. | Peer deps: `react`, `@astryxdesign/core`, `lucide-react` |
| `@speckit-studio/agent-chat-ui/core` | Headless, zero-UI primitives: `createComposerDraftStore`, `deriveComposerControls` (`harnessControls`), `tidyChoiceDescription`, `formatTokens`, image validation/staging utilities, `shouldCancelTurnOnEscape`, and domain-neutral types. | **0** |
| `@speckit-studio/agent-chat-ui/styles.css` | Self-contained visual states (`.acu-working-ring` with `prefers-reduced-motion: reduce`, `.acu-composer-drop-active`) using design-system CSS tokens with safe fallbacks. | None |

## Quickstart

Import the stylesheet once at your application entry point:

```ts
import "@speckit-studio/agent-chat-ui/styles.css";
```

Render `AgentComposer` with an isolated `ComposerDraftStore` (recommended so keystrokes never re-render parent pages or conversation transcripts):

```tsx
import { useMemo } from "react";
import {
  AgentComposer,
  createComposerDraftStore,
  type ComposerRuntimeConfig,
} from "@speckit-studio/agent-chat-ui";

export function ChatFooter() {
  const draftStore = useMemo(() => createComposerDraftStore(""), []);

  const runtime: ComposerRuntimeConfig = {
    agents: [
      { id: "assistant", label: "Assistant", description: "General helper", isAvailable: true },
    ],
    hasLoadedAgents: true,
    agentId: "assistant",
    onAgentChange: () => {},
    canSwitchAgent: true,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: () => {},
    onSetConfig: () => {},
  };

  return (
    <AgentComposer
      draftStore={draftStore}
      onSubmit={() => {
        const text = draftStore.getDraft().trim();
        if (!text) return;
        // send prompt...
        draftStore.clear();
      }}
      onStop={() => {}}
      agentLabel="Assistant"
      status="ready"
      isBusy={false}
      isDisabled={false}
      isStarting={false}
      commands={[{ name: "summarize", description: "Summarize this conversation" }]}
      mentions={[{ id: "doc-1", label: "README.md", subtitle: "docs/README.md" }]}
      runtime={runtime}
    />
  );
}
```

## Customization & Extension Slots

- **Triggers (`/` commands, `@` mentions, custom triggers)**: Pass `commands`, `commandTrigger`, `mentions`, `mentionTrigger`, and `extraTriggers`. Commands are de-duplicated by name in caller order.
- **Agent iconography**: Provide `renderAgentIcon={(agent, size) => ...}` or rely on the default renderer (`DefaultAgentIcon`), which renders safe `https://` `iconUrl` images with a `Bot` fallback.
- **Declarative options menu**: Pass `optionsMenu={{ sections: [...] }}` with `"checkbox"` and `"radio-group"` items. Empty sections are omitted; when no visible sections exist, the Options button is hidden automatically.
- **Attachments & vision gating**: Pass `attachments` backed by `stageImageFiles`, `removeStagedImage`, `clearStagedImagesList`, and `applyDraftSendOutcome` from `@speckit-studio/agent-chat-ui/core`.
- **Mid-turn steering**: Provide `runtime.steering` (`isSupported`, `isBlockedByInteraction`, `items`, `onEditItem`, `onSubmitItem`, `onCancelItem`).
- **Voice dictation / custom integrations**: Use `inputHandleRef` (focus + `insertText`), `onBeforeSubmit` (cancel active recording before send), `footerLeadingActions`, `trailingDrawer`, and `containerDataAttributes`.
- **Drawers, header metadata & copy**: Use `drawer`, `trailingDrawer`, `headerMeta`, `footerTrailingActions`, `statusBanner`, `labels`, `isCompact`, and `elevation`.

## Standalone Verification

Run build, static typecheck, and unit/component/boundary tests independently of any host app:

```bash
pnpm --filter @speckit-studio/agent-chat-ui build
pnpm --filter @speckit-studio/agent-chat-ui typecheck
pnpm --filter @speckit-studio/agent-chat-ui test
```

## Why

When the link to an attached server blips, an automation being typed, a bot's chat draft, memory edits and an open trigger editor are thrown away, and a Run tab can close itself. The person sees "Loading automations" flash and then a blank form (issue #1063). A reconnect hands the workspace a new connection, and the per-server automation and bot projections restart from nothing with status `loading`; the tabs read that as "not loaded yet", unmount their forms, and a Run tab that sees definitions before runs decides its run was removed.

## What Changes

- The automation and bot projections for a server carry what they last read across a change of connection: a reconnect, and the moment in between when the server is still attached but has no connection. They are re-read on the new connection and replaced as answers arrive.
- While a server is attached but disconnected, its projection stays on show instead of being dropped.
- An automation's runs are unknown until the first runs read answers; a Run tab does not judge its run missing until then.
- Automation editor and new automation tabs, Run tabs and bot tabs stay mounted across a reconnect, so their unsaved state survives.
- Inside a bot tab, a new connection no longer resets what is shown for the same bot: the chat keeps its messages and open thread while it re-reads, messages not yet stored by the server stay in the outbox and are sent or retried over the new connection, and a new memory being written keeps its text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: adds a requirement that a reconnect keeps automation tabs, their unsaved edits and an open Run tab as they were.
- `terminay-bots`: adds a requirement that a reconnect keeps bot tabs and what is being typed in them.

## Impact

- `src/workspace/useServerProjections.ts` (new): the shared per-server controller loop that carries a projection across a restart and keeps it while disconnected.
- `src/workspace/automations/useServerAutomations.ts`, `src/workspace/bots/useServerBots.ts`: seed a restarted controller from the previous projection.
- `src/App.tsx`: the automation and bot projections receive an attached server's entry even while it has no connection.
- `src/workspace/bots/BotChat.tsx`, `src/workspace/bots/useBotOutbox.ts`, `src/workspace/bots/BotTab.tsx`, `src/workspace/bots/BotMemoriesPanel.tsx`: key what they show by server and bot, not by connection object.
- `src/workspace/automations/AutomationPanels.tsx`: the Run tab waits for the first runs read.
- New Chromium test `scripts/reconnect-keeps-state.test.mjs` with harness `scripts/reconnect-keeps-state-harness.tsx`, wired into `test:scripts:browser`; a reconnect case in `scripts/bots-ui.test.mjs`; an E2E case in `e2e/automations-ui.spec.ts`.
- No protocol, server or privilege change.

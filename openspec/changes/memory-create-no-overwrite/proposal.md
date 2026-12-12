## Why

A user who creates a memory in a bot's Memories tab can silently destroy another memory. The new memory's file name comes from its title (`Deploy notes` → `deploy-notes.md`), nothing checks whether that file already exists, and the server's memory write replaces whatever is there. Creating "Deploy notes" on a bot that already has `deploy-notes.md` throws away the old memory's text with no warning (issue #1062).

## What Changes

- The memory write command (`bots.memory.write`) gains an optional boolean `create`. A create claims the file name with an exclusive create in the bot's home and only then writes the text, so it never replaces a file that already exists. When the name is taken it refuses with a `conflict` error naming the file, and changes nothing.
- The Memories tab's **Create memory** sends `create`. A taken name is reported on the Title field, which gets focus; the draft keeps its title and text so the user can pick another title. The tab also checks the names it has already loaded before sending, so the answer is immediate and a server that predates `create` cannot overwrite a listed memory.
- Saving an existing memory or the index writes it in place, as before.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `terminay-bots`: adds a requirement that creating a memory never replaces an existing file.

## Impact

- `packages/server-core/src/botService/memories.ts` (`BotMemories.write`) and `botProtocol.ts` (`bots.memory.write` handler).
- `packages/client-core/src/bots.ts` (`writeMemory` option).
- `src/workspace/bots/BotMemoriesPanel.tsx` (create path, Title field error, in-flight guard).
- Tests: `packages/server-core/test/bot-memories.test.mjs`, `bot-protocol.test.mjs`, `packages/client-core/test/bots.test.mjs`, `scripts/bots-ui.test.mjs`, `e2e/bots.spec.ts`.
- No change to the confined file helper (`docker/terminay-bot/bin/terminay-files`) or the bot image.

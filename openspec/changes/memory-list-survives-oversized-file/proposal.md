## Why

When a bot writes one memory file larger than 1 MiB (for example a 1.2 MiB `memories/log.md`), the Memories tab fails to load at all, and if the bot has any pinned memory every execution fails to start: a chat message reports "The execution could not start. Check sign-in and the container engine", and triggers and mentions fail with the read error (#1051). The memory listing reads every memory whole with a 1 MiB limit and no per-file guard, and the context block for a session builds the whole listing just to find the pinned memories, so one oversized or unreadable file takes everything down with it.

## What Changes

- Listing memories reads only a bounded head of each memory for its title (and, when searching, its first 1 MiB for the search), so a memory of any size is listed.
- A memory that cannot be read is still listed, titled by its file name, and the failure is logged; an index that cannot be read is left out and logged; the other memories still list.
- The session context block reads only the pinned memories, each no further than the pinned budget still left, so an unpinned memory never affects an execution and a pinned memory over 1 MiB reaches the session cut to the 16 KiB budget.
- A pinned memory that is gone is left out of the context block; one that cannot be read is left out and logged. The execution still starts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds two requirements: one memory, whatever its size or state, never hides the other memories from the Memories tab (One memory never hides the others) and never stops an execution from starting (One memory never stops an execution).

## Impact

- `packages/server-core/src/botService/memories.ts`: `BotMemories.list()` and `BotMemories.context()`.
- `packages/server-core/test/bot-memories-oversized.test.mjs`: new regression tests, including a dispatch-level one through `BotService.send`.
- No protocol, client or UI change: the Memories tab already renders whatever the listing returns, and opening a memory over 1 MiB keeps its existing error.

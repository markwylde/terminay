## Why

While any bot on a server streams, the Memories tab says "Loading memories" for as long as the stream lasts, and the Triggers tab reads its three lists again for every streamed chunk, sometimes showing an older answer after a newer one (#1066). Both tabs re-read whenever the server's revision moves, and that revision moves on every transcript append of every bot on the server. Memories restarts a 150 ms wait on each move, so it never reads; Triggers starts three reads per move, unthrottled and unordered.

## What Changes

- The Memories and Triggers tabs re-read for server changes at most about once a second: at once after a quiet second, otherwise once that second is up, so the latest state always shows. This is the rule the Sessions tab already follows.
- While a read is out, a server change waits for it instead of starting another, and only the newest read started may update the tab, so an older answer or error never replaces a newer one.
- A change the user makes in the tab (a new search; pinning, creating, saving or deleting a memory; a trigger action or editor save) or a different bot still reads at once.
- One small live-read controller, shared by both tabs and by the bot tab's Memories and Triggers counts, holds the throttle and the sequence guard; it is unit-tested with fake timers.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds "Memories keeps up with streaming sessions".
- `bot-triggers`: adds "Triggers tab keeps up with streaming sessions".

## Impact

- `src/workspace/bots/BotMemoriesPanel.tsx`, `src/workspace/bots/BotTriggersPanel.tsx`, and `useTabCounts` in `src/workspace/bots/BotTab.tsx`.
- New `src/workspace/bots/liveReads.ts` with `liveReads.test.ts`, run by `test:workspace-models`.
- `scripts/bots-ui-harness.tsx` gains a revision bump and controllable triggers replies; `scripts/bots-ui.test.mjs` gains the reproduction tests.
- The new requirements are synced into `openspec/specs/` in the same pull request, as `scripts/spec-coverage.mjs` reads only main specs; the change is archived afterwards.
- Renderer only: no protocol, server or preload change.

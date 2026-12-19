## Why

With no container engine on the server, Settings › Bots tells the user the same thing twice and stops mid-sentence: "No container engine was found. Install Docker or Podman, then check again. Install Docker or Podman on the server". The Engine row above it reads "Offline, unavailable" beside a mark that looks like a bare dash, which names neither the problem nor the next step (#1331).

The card joins two texts written for the same reason: its own sentences, and the `detail` fragment the server sends with the status. The dash is the design system's Offline mark, a word that means a connection was lost, not that nothing is installed.

## What Changes

- The Container engine card explains an unavailable engine once, in full sentences, for every reason the server can give. It no longer appends the server's fragment.
- When several engines are running and none is chosen, the card and the Bots page banner say that and ask the user to choose one, instead of saying an engine is not running.
- The Engine row says what state the engine is in with the status word that fits the reason (Needs you, Stopped or Failed) and a short cause, never Offline.
- With no engine chosen, the row's value says "None found" only when none was found, and "None in use" otherwise.
- The sentences for a remote engine and an unsupported engine mode say what to do, without repeating themselves.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: new requirements for how an unavailable engine is explained in Settings › Bots, on the Bots page and in a bot's recovery card, and for the status its Engine row shows.
- `bot-container-engine`: a stopped pinned engine reads Stopped in the Engine row, not unavailable.

## Impact

- `src/workspace/bots/botsModel.ts` (words and status for an unavailable engine), `useBotEngine.ts`, `BotEngineSummary.tsx`.
- Tests: `src/workspace/bots/botsModel.test.ts`, `scripts/bots-ui.test.mjs`, a new `e2e/bots-no-engine.spec.ts`.
- No server, protocol, design system or Electron change.

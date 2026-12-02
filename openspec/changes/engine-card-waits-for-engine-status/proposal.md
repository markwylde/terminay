## Why

Opening a bot's Chat on the phone shows an **Engine** card with only **Check
again** while the messages are still loading (Gitea #721). Nothing is wrong:
the engine status has not arrived yet. The card reads as a warning that the
engine is down, then disappears a moment later. It should appear only when the
engine or image actually needs the user.

The cause is in the bot views' recovery area: it treats an engine status that
has not been read yet the same as an unavailable engine, so the engine card
shows from the first render until the first status read returns.

## What Changes

- The engine card above a bot's Chat and Configure panels stays hidden until
  the server has answered a status read. It appears only when that answer says
  the engine is unavailable or the image is missing or failed, or when a status
  read or an engine action has failed.
- Once shown, the card stays while a **Check again** or other engine action it
  started is running, so it does not flicker away and back.
- An error from an earlier connection does not carry over to a new one.
- On the phone Bots page, the Container engine row says only **Checking…**
  until the status arrives, instead of **No engine · Checking…**, and
  **Could not check** if the read fails.
- Nothing else changes: the wide Bots dashboard engine section, the server's
  checks, and the card's content and actions are as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-engine-recovery`: **Individual bot views expose recovery** states that
  the engine card shows only for a known problem, never while the status is
  being read.

## Impact

- `src/workspace/bots/BotRecovery.tsx`, `EngineSummary` in
  `src/workspace/bots/BotsSection.tsx`, `useBotEngine.ts`,
  `BotsCompactPage.tsx`, and a pure decision in `src/workspace/bots/botsModel.ts`.
- The e2e socket-engine fixture
  (`packages/server-core/test/fixtures/bot-socket-server.mjs`) gains an
  `info-delay` file that slows its `/info` reply, so the loading window can be
  tested.
- Tests: `src/workspace/bots/botsModel.test.ts`, `e2e/bots.spec.ts`.

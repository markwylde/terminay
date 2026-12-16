## Why

Settings › Bots shows the server's container engine but gives the user almost no control over it. The user cannot rebuild a current bot image from scratch, for example to refresh its base system. They cannot see which socket the engine in use is reached through. They cannot point the server at a socket that discovery does not find, and they cannot delete the image to free disk. Every one of these needs a shell on the server today.

## What Changes

- **Rebuild image**: offered while an image exists and no build runs. Asks for confirmation, then builds without the engine's layer cache and pulls the base image again. Bot containers on the old image count as out of date, so each takes the update before its next run, as other image changes do.
- **Socket row**: the summary shows the socket address of the engine in use, or of the pinned engine.
- **Use another socket**: the user types a local Unix socket path. The server probes it like a discovered socket, refuses anything that is not a local Docker-compatible engine (the reason shows under the field), and pins it. Replacing a different pinned engine asks for confirmation.
- **Delete image**: asks for confirmation, then deletes `terminay-bot:local` without force. Refused while a build runs or while any bot container exists. The next bot to start builds the image again.
- New engine operations `bots.engine.use-socket` and `bots.image.remove`. `bots.image.build` takes an optional `clean` flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-container-engine`: the Socket row, a user-named socket, a clean rebuild, deleting the image, and the authority these need.
- `bot-environment`: a container is also out of date when it runs an image other than the current bot image.

## Impact

- `packages/protocol/src/botEngine.ts`: new operation names.
- `packages/client-core/src/botEngine.ts`: `build({clean})`, `useSocket`, `removeImage`.
- `packages/server-core/src/botService/`: `engineService.ts` (clean build, delete, use socket, image ID), `engine.ts` (public probe, pinned address in discovery, `Image` on resources), `image.ts` (clean build arguments), `socketDriver.ts` (`nocache`/`pull`), `environment.ts` and `composition.ts` (image-ID currency), `buildProgress.ts` (drop a completed record).
- `src/workspace/bots/`: `useBotEngine.ts` and `BotEngineSummary.tsx`.
- Tests: server-core and client-core unit tests, `scripts/bots-ui.test.mjs` and its harness, `e2e/bots.spec.ts`.

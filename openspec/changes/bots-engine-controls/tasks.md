## 1. Protocol and client-core

- [x] 1.1 Add `useSocket: 'bots.engine.use-socket'` and `remove: 'bots.image.remove'` to `BOT_ENGINE_OPERATIONS`. Verify: protocol builds.
- [x] 1.2 `BotEngineClient`: `build({clean})` (31-minute deadline when clean), `useSocket(address, confirmed)` returning `{confirm?: {kind, address}}`, and `removeImage()`. Verify: `packages/client-core/test/bot-engine.test.mjs` asserts the payloads and the parsed confirm result.

## 2. Server

- [x] 2.1 `socketDriver.ts`: `build` maps `--no-cache`/`--pull` onto `nocache`/`pull`. `image.ts`: `buildBotImage(…, {clean})` passes them with a 30-minute deadline. Verify: a socket-transport test asserts the `/build` query.
- [x] 2.2 `engine.ts`: a public `inspect(address)` probe (platform guard, 10 s deadline per request, standalone transport; a trial `check` that leaves the live engine alone on failure); `discover()` also probes the pinned address when it was not found; `EngineResource.Image`. Verify: bot-engine tests for the pinned named address appearing as a candidate.
- [x] 2.3 `engineService.ts`: `useSocket` (payload validation, reason-coded refusals, `{confirm}` without changes, restore the old pin on failure, refused during a build), `build({clean})` (refused while any build runs), `removeImage()` (refused during a build or while any non-helper bot container exists, a non-forced DELETE with a conflict mapped to the same refusal, holds the build slot, image becomes `missing`, completed build record dropped), and the current image ID recorded on refresh and build. Register the operations. Verify: `bot-engine-service.test.mjs` against the fake socket server covers each refusal, confirmation, success, restoring the old pin, and deletion; `bot-composition.test.mjs` adds the new commands to the forbidden list for restricted callers.
- [x] 2.4 `buildProgress.ts`: a way to drop a completed record. Verify: unit test.
- [x] 2.5 `environment.ts`: `botContainerCurrent` takes an image ID (normalising `sha256:`, undefined never makes a container out of date); `currentImageId` hook at all call sites; wired in `composition.ts`. Update the test fixtures (`bot-socket-server.mjs`, `bot-driver.mjs`) to report container `Image`. Verify: bot-environment tests for a clean rebuild with the same fingerprint recreating, and an unknown ID not recreating.

## 3. UI

- [x] 3.1 `useBotEngine`: `rebuildImage`, `deleteImage`, `useSocket(address)` returning the refusal or a confirmation request. Verify: typecheck.
- [x] 3.2 `EngineSummary` (full only): Socket row; Rebuild image and Delete image behind `useConfirm`; Use another socket as an inline field with the refusal under it, confirming a switch; visible when the last build failed. Update `scripts/bots-ui-harness.tsx`. Verify: `scripts/bots-ui.test.mjs` cases for each action, refusal, confirmation and the Socket row; `npm run check:ui` does not rise; checked at 390px touch and 960px mouse.

## 4. Verification

- [x] 4.1 Add ADR-0188 to `openspec/adr/README.md`. Verify: the row is present.
- [x] 4.2 Extend `e2e/bots.spec.ts` for Settings › Bots: the Socket row; Rebuild confirmed starts a build; Delete refused while bot containers exist; Use another socket refusing a TCP address. Verify: `npm run test:e2e` for the bots spec, with screenshots.
- [ ] 4.3 `openspec validate bots-engine-controls`, plus `openspec validate --all` with no new failures, lint, typecheck and unit tests. Open a Gitea PR and read back every CI status as success or skipped.

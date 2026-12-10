## 1. Reproduce

- [x] 1.1 Add an `inspect` override to the bot test runtime fixture and tests in `packages/server-core/test/bot-cleanup-recovery.test.mjs` for a stopped container, a missing container, an unreachable engine and a foreign same-named container. Verified: on unchanged code the stopped and missing cases fail with the unconfirmed-cleanup error (bot stays blocked).
- [x] 1.2 Tighten those tests: the stopped and missing cases assert no `terminay-run --kill` ran on retry and the admitted message completes, and the in-container kill fails only for the blocked sessions. Add cases for a paused container, a running foreign container (no exec into it), foreign labels naming another server or bot, a container with no `State`, and recovery through Retry (`retryUserMessage`). Verified: the new recovery cases fail and the stay-blocked cases pass on unchanged code.

## 2. Fix

- [x] 2.1 Type `Paused` and `Restarting` on `EngineResource.State` in `packages/server-core/src/botService/engine.ts`. Verified: server-core typechecks.
- [x] 2.2 In `retryCleanup` (`packages/server-core/src/botService/service.ts`), inspect `terminay-bot-<botId>` once through `hooks.driver()`: missing, or `ownedResource` with `hooks.serverId ?? 'server'` and definitely stopped, records `queue.cleaned` and the runner note for every unconfirmed session without any exec; a foreign container, an unclear state or a throwing inspect stays blocked with `BOT_CLEANUP_UNCONFIRMED`; a running managed container keeps the per-session `terminay-run --kill` path. Verified: every test in `bot-cleanup-recovery.test.mjs` passes.
- [x] 2.3 Give `relayDriver()` in `packages/server-core/test/fixtures/bot-runtime-relay.mjs` an `inspect` that reports a running managed container. Verified: `bot-triggers.test.mjs` passes.
- [x] 2.4 Fail closed on a running-path container that is not plainly running (Docker paused, restarting), on a running managed container found by label under another name, and when a concurrent cleanup failure leaves the bot blocked after the retry. Verified: renamed, Docker-paused, restarting, removing, created and dead cases in `bot-cleanup-recovery.test.mjs` pass.

## 3. Check

- [x] 3.1 Build workspace deps (`npx turbo run build --filter=@terminay/server-core...`), then run server-core's suite under `timeout 1200 npm run test:ci -w @terminay/server-core`, plus `npm run lint` and the workspace typecheck. Verified: all exit 0.
- [x] 3.2 Run `openspec validate fix-bot-cleanup-stopped-container` and `openspec validate --specs`, and `openspec validate --all` to confirm it reports no failure in this change. Verified: this change and all specs valid.

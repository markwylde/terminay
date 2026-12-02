## 1. Recovery card

- [x] 1.1 Add `engineNeedsAttention({ status, error, busy })` to `src/workspace/bots/botsModel.ts`; verified by `botsModel.test.ts` cases: unread status hidden, read error shown, busy shown, unavailable shown, missing and failed image shown, current, outdated and building image hidden.
- [x] 1.2 Replace `EngineSummary`'s `hideReady` with a plain `hidden` flag and pass `!engineNeedsAttention(...)` from `BotRecovery.tsx`; verified by the type check and the e2e test in 2.1.
- [x] 1.3 Clear `useBotEngine`'s error and busy flag when its client changes, ignore an earlier connection's action results, and keep busy until the status read after an action has answered; verified by the type check and code review.
- [x] 1.4 Show only "Checking…" (or "Could not check" after a failed read) in the phone Container engine row until the status arrives; verified by the type check and the phone e2e screenshot.

## 2. Verification

- [x] 2.1 Add an `info-delay` file to the e2e socket-engine fixture and a `e2e/bots.spec.ts` test that reloads with the delay set and asserts a bot's Chat shows no engine card or **Check again** while the status is unread, and still none once it arrives; verified with `npm run test:e2e`.
- [x] 2.2 Capture phone-width screenshots of a bot's Chat while the status is unread and after it arrives; verified by viewing the images.
- [x] 2.3 Run `npm run test:workspace-models`, `npm run lint`, the type check and `openspec validate engine-card-waits-for-engine-status`; verified by clean exits.

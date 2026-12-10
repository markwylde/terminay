## 1. Reproduce

- [x] 1.1 Add a held-post control to `scripts/bots-ui-harness.tsx` (`holdPosts`, `__heldPosts`, `__releasePost`), storing on release or, with `'stored'`, at once. Verified: the reproduction tests below drive it.
- [x] 1.2 Add Chromium tests in `scripts/bots-ui.test.mjs` for: composer clears at once; text typed during a post is sent on its own; Enter during a post sends next in order; sending row then stored once; failure with Retry under the same key; Discard; thread reply typed on. Verified: all seven fail on unchanged code, posts `["first","firstsecond"]` and `["one","onetwo"]`.

## 2. Outbox model

- [ ] 2.1 Add `src/workspace/bots/outboxModel.ts` with pure transitions (`add`, `next`, `start`, `succeed`, `fail`, `retry`, `discard`, `shown`) and the stored-message match by thread and sequence. Verified by 2.2.
- [ ] 2.2 Add `src/workspace/bots/outboxModel.test.ts` covering order, one-at-a-time, failure not blocking later entries, retry keeping its key and tokens and going to the back, discard, match before answer, and failure after match dropping the entry; add it to `test:workspace-models`. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/bots/outboxModel.test.ts` passes.

## 3. Sending through the outbox

- [ ] 3.1 Add `src/workspace/bots/useBotOutbox.ts`: posts entries one at a time (uploads and tokens per file, then `client.post` with the entry's key and thread), reports answers, keeps going after unmount and applies state only while mounted. Verified by the bots UI tests in 1.2.
- [ ] 3.2 Change `BotComposer` to build an entry and hand it to `onSend`, clearing draft and pending files at once; drop the `sending` state and **Posting…**; keep large-image and empty checks; show a sign-in notice passed in by the chat. Verified: bots UI tests 1.2 and the existing composer tests pass.
- [ ] 3.3 In `BotChat`, own the outbox, render top-level entries after the transcript, pass thread entries and handlers to `BotThreadPanel`, and route sign-in notices to the right composer. Verified: bots UI tests 1.2 pass, including the thread test.
- [ ] 3.4 Add an outgoing row (sending, failed with reason, Retry, Discard, Open Sign-in) styled with design-system tokens in `bots.css`, following the terminay-ui rules. Verified: `npm run check:ui` passes and screenshots of sending, failed and sent states are reviewed.

## 4. Existing tests and docs

- [ ] 4.1 Update `scripts/bots-ui.test.mjs` tests that expected a refused post to keep its draft (`composer keeps a grown draft when posting fails`, the not-signed-in refusal) to the failed-row behaviour. Verified: `npm run test:bots-ui` passes.
- [ ] 4.2 Update the composer section of `e2e/bots.spec.ts` where a refused send kept the draft and files, and the not-signed-in refusal test, to read the failed row. Verified: `npm run test:e2e -- e2e/bots.spec.ts` passes in Docker.
- [ ] 4.3 Update any user documentation that describes a failed send keeping the draft. Verified: `grep` finds no stale wording.

## 5. Checks

- [ ] 5.1 `npm run lint`, typecheck, `npm run test:workspace-models`, `npm run test:bots-ui`, `openspec validate --all`. Verified: all pass.
- [ ] 5.2 Capture screenshots of the sending, failed (with Retry) and sent states with `BOTS_UI_SCREENSHOTS`. Verified: images attached to the PR.

## 1. Reproduce

- [x] 1.1 Add a held-post control to `scripts/bots-ui-harness.tsx` (`holdPosts`, `__heldPosts`, `__releasePost`), storing on release or, with `'stored'`, at once. Verified: the reproduction tests below drive it.
- [x] 1.2 Add Chromium tests in `scripts/bots-ui.test.mjs` for: composer clears at once; text typed during a post is sent on its own; Enter during a post sends next in order; sending row then stored once; failure with Retry under the same key; Discard; thread reply typed on. Verified: all fail on unchanged code, with posts `["first","firstsecond"]` and `["one","onetwo"]`.
- [x] 1.3 Split the sending-row test: the sending state with `holdPosts: true`, and "stored before it is answered shows once" with `holdPosts: 'stored'`. Verified: both pass after the fix.

## 2. Outbox model

- [x] 2.1 Add `src/workspace/bots/outboxModel.ts` with pure transitions (`add`, `next`, `start`, `succeed`, `fail`, `retry`, `discard`, `forget`, `seen`, `shown`) and the stored-message match by place and sequence, skipping banner-origin messages; a failure always shows as not sent. Verified by 2.2.
- [x] 2.2 Add `src/workspace/bots/outboxModel.test.ts` covering order, one at a time, failure not blocking later entries, retry keeping its key and going to the back, a renewed key after expired uploads, discard, matching before the answer, banner messages never matching, a failure after a match still showing, and forgetting on clear and root deletion; add it to `test:workspace-models`. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/bots/outboxModel.test.ts` passes.

## 3. Sending through the outbox

- [x] 3.1 Add `src/workspace/bots/useBotOutbox.ts`: posts entries one at a time (upload per file, keeping tokens, then `client.post` with the entry's key and thread), clears tokens and renews the key on "no longer available", keeps going after unmount and applies state only while mounted. Verified: unit tests 2.2 and bots UI tests 1.2 and 4.3.
- [x] 3.2 Change `BotComposer` to hand an entry to `onSend` and clear its draft and pending files at once; drop `sending`, **Posting…**, `clearSentDraft` and the unused `chatSendAttempt`; show a notice passed in by the chat, with Open Sign-in only for "not signed in"; fold regardless of messages still sending. Verified: bots UI tests pass.
- [x] 3.3 In `BotChat`, own the outbox, track the highest known sequence (roots' latest replies and the panel's replies included), render top-level entries after the transcript, pass thread entries and handlers to `BotThreadPanel`, forget entries on clear and root deletion, route sign-in notices to the right composer, hide the empty state while a message is sending, and keep the log following new outgoing rows. Verified: bots UI tests 1.2 and 4.3.
- [x] 3.4 Add `BotOutgoing.tsx` (sending; not sent with reason as an alert, Retry, Discard, Open Sign-in; image thumbnails and file chips) inside a `bots-tx bots-tx--chat` container, styled in `botPanels.css` with design-system tokens. Verified: `npm run check:ui` passes and screenshots of sending, failed and sent states at 960px and 390px are reviewed.

## 4. Existing tests and docs

- [x] 4.1 Update `scripts/bots-ui.test.mjs`: `composer keeps a grown draft when posting fails` (now a failed row with an empty composer), the not-signed-in refusal (Open Sign-in on the failed row), and `a pending post preserves text typed for the next message` (wait for the message, not the button label). Verified: `npm run test:bots-ui` passes.
- [x] 4.2 Update `e2e/bots.spec.ts` where a refused send (long file name) kept the draft and files: expect the failed row, Discard it, and re-attach the image for the image-only send. Leave the not-signed-in e2e test as the accepted-post composer notice. Verified: `npm run test:e2e -- e2e/bots.spec.ts` passes in Docker.
- [x] 4.3 Add bots UI tests: a failure does not hold up a later message; Retry waits behind a waiting message; Retry with an image reuses its token; Open Sign-in on a refused post; files-only send clears at once; a failed thread reply shows when its panel reopens; Clear chat discards a failed message. Verified: `npm run test:bots-ui` passes.
- [x] 4.4 Update any user documentation that describes a failed send keeping the draft. Verified: `grep -rn "Posting…\|keeps the draft" docs src` finds no stale wording.

## 5. Checks

- [x] 5.1 Build workspace dependencies (`npm run build:shared`, design-system and protocol), then `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:workspaces`, `npm run test:workspace-models`, `npm run test:bots-ui`, `npm run test:ui-adherence`, `npm run check:ui`, `openspec validate bot-chat-sends-at-once` and `openspec validate --all` (no new failures). Verified: all pass.
- [x] 5.2 Capture screenshots of the sending, failed (with Retry) and sent states with `BOTS_UI_SCREENSHOTS`. Verified: images attached to the PR so they render inline.
- [ ] 5.3 Read back every Gitea commit status on the PR head. Verified: each is `success` or `skipped`.

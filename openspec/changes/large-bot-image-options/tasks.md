## 1. Limits and server

- [ ] 1.1 `packages/protocol`: add `imageOriginalBytes` (7 MiB) and `nativeImageBytes` (3.5 MiB); `botAttachmentLimit` returns the 7 MiB ceiling for images; add `botPostLimit` — verified by the server-core and client-core suites
- [ ] 1.2 Server: upload and store accept images up to 7 MiB; their refusals name 7 MiB; the store read (`messages.ts`) and the container writer script (`images.ts`), both fixed at `fileBytes`, carry 7 MiB for images while other files stay at 5 MiB; `readBotAttachment` keeps 2 MiB via `botPostLimit` — verified by `bot-messages`, `bot-sessions` and `bot-attachments` tests
- [ ] 1.3 Delivery: only images up to `nativeImageBytes` become Claude content blocks; every image is still copied and listed — verified by a `bot-sessions` test with images either side of the cutoff, and Codex still given a large original's path

## 2. Composer

- [ ] 2.1 `acceptChatFiles` accepts images over 2 MiB as unanswered, refuses any over 50 MiB, and keeps the per-message count — verified by `botsModel.test.ts`
- [ ] 2.2 `imageResize.ts`: plan and encode under 2 MiB — verified by unit tests of the pure planning code and a browser component test of real output
- [ ] 2.3 Choice card on a pending image: size, Resize to fit, Upload original (disabled over 7 MiB with the reason), remove, busy and error states; button and Enter sending blocked while unanswered; late results discarded — verified by `scripts/bots-ui.test.mjs`

- [ ] 2.4 Attachment reads and resizes run one at a time — verified by `serialReads.test.ts` and `scripts/bots-ui.test.mjs`

## 3. Verification

- [ ] 3.1 `e2e/bots.spec.ts`: the existing oversized-image refusal case becomes the choice case: an oversized image asks; resize attaches and sends an image under 2 MiB; original sends the exact bytes; over 7 MiB disables original — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [ ] 3.2 Screenshots of the prompt attached to the pull request — verified by viewing them in the pull request
- [ ] 3.3 `npm run lint`, `npm run typecheck:workspaces`, `openspec validate large-bot-image-options` pass and `openspec validate --all` has no failures beyond main's — verified by exit status
- [ ] 3.4 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by reading back every status on the head SHA through the Gitea API

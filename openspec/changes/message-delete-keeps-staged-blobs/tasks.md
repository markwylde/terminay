## 1. Reproduce

- [x] 1.1 Add a `node --test` case in `packages/server-core/test/bot-attachments.test.mjs` that posts an image, stages the same bytes again, deletes the message, posts the staged token and reads the attachment; verified by building (`timeout 600 npx turbo run build --filter=@terminay/server-core...`) and running `timeout 300 node --test --test-force-exit --test-timeout=120000 test/bot-attachments.test.mjs` on unchanged code, and seeing it fail with ENOENT.

## 2. Keep attachments still in use on delete

- [x] 2.1 In `BotMessageStore.edit`, when deleting, collect the deleted rows' attachment ids and stop if there are none; otherwise build one set of ids held by the remaining rows and by staged entries with `expiresAt > now`, read from `staging` without calling `live()` or mutating it, and remove only the deleted ids outside it; verified by the reproduction test passing and reading back the exact staged bytes.
- [x] 2.2 Add to `packages/server-core/test/bot-message-threads.test.mjs` a test that deletes a thread root whose reply's image is staged again, then posts the token and reads the exact bytes; verified by it passing.
- [x] 2.3 Add to `packages/server-core/test/bot-messages.test.mjs` a test where the re-staged token expires before the delete: the file is removed from the attachment directory the storage bound counts, and the expired token is refused; verified by it passing.
- [x] 2.4 Add to `packages/server-core/test/bot-messages.test.mjs` a regression test that deletes a message while an unrelated staged upload has expired, then posts text and sees the expired file removed; verified by it passing (and failing if the delete calls `live()`).
- [x] 2.5 Add to `packages/server-core/test/bot-messages.test.mjs` a test where one delete releases a re-staged zip and an unreferenced image: the image file is removed, the zip is kept and reads back exactly; verified by it passing.
- [x] 2.6 Confirm the existing `shared attachment references survive deletion of one message` and `deleting a reply keeps the thread; deleting a root deletes it with its attachments` tests still pass, covering the remaining-message and unreferenced-removal scenarios.

## 3. Verify

- [x] 3.1 Run `timeout 1200 npm test` in `packages/server-core` after building its dependencies, plus `npm run lint` and `npx turbo run typecheck --filter=@terminay/server-core...` at the root; verified by all passing.
- [x] 3.2 Run `openspec validate message-delete-keeps-staged-blobs --strict` (no errors or warnings) and `openspec validate --all` (no new failures beyond the 18 already failing on `main`).

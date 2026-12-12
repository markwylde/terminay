## Why

A user who re-attaches an image that is already on a message, and then deletes that message before sending, gets a post that is accepted but whose attachment cannot be read: delivery fails and the image is gone (#1056). Attachment blobs are named by a hash of their content, so the staged copy and the posted copy share one file. Deleting a message removes each of its blobs that no remaining message references, without asking whether a staged upload still holds it. The attachment prune already counts staged uploads; message delete does not. The `bot-message-log` capability already promises that a staged upload is not pruned while its token is valid; deleting a message breaks that promise.

## What Changes

- Deleting a message, or a thread root and its replies, keeps every attachment that a remaining message or a valid staged upload still references, whatever its file type. Only attachments that neither holds are removed, and expired staged uploads are still discarded at the next upload, post, prune or load.
- A staged upload posted after the deletion stores and reads the exact bytes that were staged.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `bot-message-log`: adds a requirement that deleting a message never removes an attachment blob a remaining message or a valid staged upload still references. It is added as its own requirement so it does not collide with the unarchived `bot-mentions-hand-over` change, which modifies Durable messages and attachments.

## Impact

- `packages/server-core/src/botService/messages.ts` (`BotMessageStore.edit` blob removal on delete).
- `packages/server-core/test/bot-attachments.test.mjs` (reproduction test), `bot-messages.test.mjs` (expiry tests) and `bot-message-threads.test.mjs` (thread-root test).
- No protocol, client or storage-format change.

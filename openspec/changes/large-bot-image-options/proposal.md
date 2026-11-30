## Why

A user who attaches an image over 2 MiB to a bot's chat is simply refused
(issue #695). Phone photos and high-resolution screenshots are often larger, so
the user has to leave Terminay, shrink the image and try again. The limit is a
good warning but a poor rule.

## What Changes

- An image over 2 MiB becomes a pending file that asks what to do with it:
  **Resize to fit** (at most 2 MiB), **Upload original**, or remove it. Send
  waits until every such image is answered.
- Resizing happens in the client before upload and only for the images that
  need it.
- An original image is accepted up to 7 MiB, the most one upload can safely
  carry. A larger image can still be resized; its **Upload original** is
  disabled with the reason.
- A large original reaches a Claude Code bot as a file it can read rather than
  as an inline image when it is too big for the model to accept inline.
- Limits on other files, and on images a bot posts with `chat_post`, are
  unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: the upload limit for user images, the composer's handling
  of large images, and how large images reach an execution.

## Impact

- `packages/protocol/src/botMessages.ts` (limits), `packages/server-core`
  (upload, storage and delivery checks), `packages/client-core` (response
  checks follow the shared limit).
- `src/workspace/bots/`: composer, the choice card and an image resizer, styles.
- Tests: protocol/server/model units, `scripts/bots-ui.test.mjs`,
  `e2e/bots.spec.ts`.

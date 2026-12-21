## Why

A picture attached to a bot message is drawn up to 40% of the message area's height. That area gets shorter when the window does, and when the message box grows with a long draft, so every picture in view changes size and the conversation jumps while the user types (issue #1427). Several pictures in one message also stack one under another, each large, and push the text off the screen.

## What Changes

- An image attachment on a user or bot message shows as a thumbnail whose longer side is 100px, with the picture's own shape. Its size never depends on the window, the pane or the message box.
- A message's thumbnails sit on one line and wrap onto more lines when they do not fit.
- A message that is still being sent shows the same thumbnails, so nothing changes size when it lands.
- Activating a thumbnail opens the picture full size in its preview tab, as it does now.
- A picture a bot's Markdown names by a path in its container is not an attachment and cannot be opened in a preview tab, so it keeps its present size: at most 40% of the message area's height.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: image attachments show as fixed-size thumbnails; the 40% bound covers only Markdown image previews.

## Impact

- Renderer only: `src/workspace/bots/botMarkdown.ts`, `BotTranscript.tsx`, `BotOutgoing.tsx`, `threadModel.ts`, a new `attachmentThumbnail.ts`, `bots.css` and `botPanels.css`.
- No change to the server, the attachment protocol, storage or the preload boundary.
- `openspec/specs/bot-message-log/spec.md` is updated in the same pull request.
- Tests: `e2e/bots.spec.ts`, `scripts/bots-ui.test.mjs`, `scripts/fill-pane-layout.test.mjs`, `src/workspace/bots/*.test.ts`.

Closes #1427.

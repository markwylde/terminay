## Why

A bot's Files tab and Memories tab stop updating, with no message, after a burst of changes in a watched folder: a `git checkout`, an `npm install` or a bot writing many memories at once. The user sees a stale listing until they close and reopen the tab (issue #1053).

The files helper sends one line per inotify event. The host keeps at most five unread messages per request and fails the request past that ("helper exceeded flow credit"). The watch loop swallows the failure with `catch { stop(); }`, so the watch ends and nothing tells its caller. The same silent stop happens when the helper ends a watch itself.

## What Changes

- The host joins a watch's waiting events into one, so a burst of any size never exceeds the flow credit. Other requests keep the five-message credit unchanged.
- A watch that the helper ends while the helper keeps running is reported to the caller through a new `ended` callback on the Files view's `watch`. Stopping a watch, aborting its signal, closing its view, or the helper connection closing are never reported as an end.
- The `bots.files.watch` stream ends cleanly when the watch ends, instead of staying open and silent.
- The client's Files watch opens the watch again and then refreshes when its stream ends cleanly, and gives up when opening fails or after five ends in a row with no change between them.
- The Memories watch does the same on the server and tells the Memories tab that memories changed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-environment`: adds three requirements: a Files or Memories watch keeps delivering changes through a burst; an ended watch is watched again; watching again gives up when it cannot stay up.

## Impact

- `packages/server-core/src/botService/files.ts`: watch-only event coalescing in the request mailbox; `BotFilesConnection.watch` and `BotFilesView.watch` gain an `ended` callback.
- `packages/server-core/src/botService/ioProtocol.ts`: the watch stream ends when the watch ends.
- `packages/server-core/src/botService/composition.ts`: the Memories watch watches again.
- `packages/client-core/src/botIo.ts`: `BotFilesClient.watch` watches again when its stream ends.
- No wire-protocol shape change, no UI change, no change to the helper image.

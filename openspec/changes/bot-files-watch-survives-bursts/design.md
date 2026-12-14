## Context

A Files or Memories watch runs over the bot's files helper connection (`BotFilesConnection`, `packages/server-core/src/botService/files.ts`). The helper (`docker/terminay-bot/bin/terminay-files`) runs `inotifywait -m` per watch and writes one `{"id", "event"}` line per inotify event. On the host, each request has a mailbox that holds at most five unread messages; a sixth fails it with "helper exceeded flow credit". The credit is part of the trust boundary between the confined helper container and the server: a misbehaving helper cannot grow server memory without bound.

The stdout handler parses every line of a chunk synchronously. The watch loop only runs between chunks, so a burst that lands in one chunk overflows the mailbox. The loop catches the failure and stops the watch without telling anyone. The same silent stop happens when the helper ends the watch (`{"error": "watch-ended"}` when `inotifywait` exits, for example because the folder was deleted).

Callers: `ioProtocol.ts` turns a view watch into the `bots.files.watch` byte stream that `BotFilesClient.watch` (`packages/client-core/src/botIo.ts`) reads for the Files tab; `composition.ts` watches `memories` for the Memories tab.

## Goals / Non-Goals

**Goals:**
- A burst of any size never ends a watch.
- A watch the helper ends is reported, and the Files tab and the Memories watch watch again, bounded.

**Non-Goals:**
- Changing the helper image or the wire protocol. Helper-side debouncing would only save traffic and costs an image rebuild.
- Recovering from a dead helper connection. When the connection fails or is closed (idle stop, container recreate, bot deletion), the watch ends without `ended`, exactly as today; the view is unusable and is replaced through the existing view lifecycle. Reporting it would make the Memories watch re-list during a recreate and spawn a new helper against a volume being removed.
- Damping sustained multi-chunk churn (a long `npm install`). That is pre-existing and already bounded: the watch stream holds one unread byte, and the client pulls the next one only after the previous read returns.
- Any UI change.

## Decisions

**Join waiting events in the watch's mailbox.** A watch event carries no information beyond "something changed", so a watch mailbox drops an event while it already holds an unread event. Only mailboxes opened for a watch do this; reads, writes and plain requests keep the strict five-message credit. A watch's queue can then hold at most one event plus a terminal message, so events alone can never exceed the credit. Alternative: raise the credit for watches; rejected because any finite credit is exceeded by a large enough checkout, and an unbounded one breaks the boundary.

**Report helper ends through an `ended` callback.** `BotFilesConnection.watch` and `BotFilesView.watch` take an optional fourth argument, `ended()`, called at most once when the helper ends the watch, or its mailbox fails on its own, while the connection is still up and the caller has neither stopped the watch, aborted its signal, nor closed the view. An exception thrown by `changed()` is contained and never read as an end. An ended watch is removed from its view's set of stops. Alternative: reject a promise or overload `changed`; a separate callback leaves existing callers unchanged.

**The watch stream ends rather than errors.** `ioProtocol` ends the watch's `PassThrough` on `ended`, so the client's `for await` completes normally. The stream is created with `autoDestroy: false`, as the shell stream already is, so ending it does not close the resource before the pending or next read returns `done`; writes and `end()` are guarded by `writableEnded`.

**Watch again first, then refresh.** On a clean end, the client Files watch opens the watch again and only then calls `changed()`, so the re-read covers any change made while no watch existed and nothing between the read and the new watch is missed. The Memories watch does the same with `view.watch` on the server. A failed open stops trying, as does a fifth end in a row with no change delivered in between; a delivered change restarts the count. A stream that ends with an error is not watched again. If the caller stops while an open is in flight, the newly opened watch is closed as soon as it resolves. This is re-arming on an observed end, not a timer, consistent with ADR-0028 (decisions 1 and 6) and the re-arm precedent in ADR-0141.

**Boundary.** The coalescing and end signal live in `server-core` on the host side of the helper container boundary and keep the flow credit for every non-watch message. The client only re-issues the same authorized `bots.files.watch` command, through the same authority. Renderer, project and terminal-session boundaries are untouched.

## Risks / Trade-offs

- [A burst reaches the caller as one or two changes] → Callers already treat a change as "read the folder again", so nothing is lost.
- [A folder whose watch keeps ending] → Bounded at five ends in a row without a change; after that the tab keeps its last listing until reopened, the same outcome as today.
- [Sustained churn re-lists often] → Pre-existing; bounded by the one-byte pull stream. Out of scope.

## Migration Plan

None. An old client against a new server gains the burst fix; on a watch end its stream finishes and it stops watching, as before.

## Open Questions

None.

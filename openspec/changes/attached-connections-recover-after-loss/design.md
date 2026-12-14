## Context

`DesktopWindowConnections` (electron/desktopWindowConnections.ts) is main's
per-window registry of attached connections. Each attached profile has one
record: an opaque connection id handed to the renderer, a status, and the lane
(transport plus the MessagePort main posted to the document). The renderer's
attach (src/shared/connections/hostConnections.ts) asks main for a connection
id, then waits in the preload (`waitForConnectionEndpoint`, no timeout) for an
endpoint posted under that id. An endpoint is posted exactly once, when
`openLane` runs. The renderer's `ConnectionRegistry` already dedupes attaches
per document, so a repeated attach for one profile means its earlier channel
is gone (Retry) or a new document is asking.

## Goals / Non-Goals

**Goals:** every accepted attach ends with a freshly posted endpoint or an
error; a re-attach after a lost lane, a reload, or a renderer crash opens a new
lane; the previous lanes are closed before a replacement opens, so they hold no
server window slot.

**Non-Goals:** automatic reconnection without a renderer request; the primary
connection's document endpoint (already released per document); how the
renderer restores its attached set after reload; Local attached lanes reporting
loss; renderer, protocol, or browser-host changes.

## Decisions

1. **Share a record only while it is opening, and share its outcome.** A
   concurrent attach awaits the same open promise, so it gets the server id
   and an endpoint that exists, or the same error. Any other record —
   `offline` after a loss, or `connected` whose endpoint the document already
   took — is replaced under a new id.
   *Alternatives:* return the id immediately (the old behaviour for
   `connecting`): the second caller waits forever if the open fails. Reuse
   `connected` too: its endpoint was posted once and is gone, which is the bug.
   Reject a duplicate (as the browser manager does): Desktop's renderer Retry
   would then fail instead of recovering.

2. **Close the old lane before opening the new one.** The new record is
   installed at once (status `connecting`, so concurrent callers share it),
   and its open first awaits the old lane's close. Opening first could be
   refused by the server's per-device window-slot bound while the dead lane
   still counts.

3. **`releaseDocument()`, not `dispose()`, on document loss.** `dispose()`
   marks the registry closed for good, which is right for a closed window but
   would refuse the reloaded document's attaches. `releaseDocument()` aborts
   and closes every lane and clears the set; the registry keeps a `released`
   promise that later opens await, so the next document's lanes open only
   after the old ones are closed.

4. **Abort in-flight opens.** Each record has an `AbortController`.
   Detach, replacement, release, and dispose abort it. `main.ts` passes the
   signal to `openDesktopRemoteLanes` (stopping a handshake that would
   otherwise retire the new document's, ADR-0048) and checks it right before
   posting an endpoint, so a stale open never posts into the next document.
   *Alternative:* rely only on the post-open identity check: the endpoint
   would already have been posted to the new document's preload.

5. **Trigger on `did-start-navigation` (main frame, not in place) and
   `render-process-gone`,** through `releaseOnDocumentLoss`, which is unit
   tested with a fake emitter. This is the same trigger the primary document
   endpoint (`serverUiDocumentEndpoint.ts`) and the per-document file saves
   (`serverUiHost.ts`) already use, so all document-scoped channels are
   released together.
   *Alternative:* `did-navigate` (after commit): the new document could ask to
   attach before the handler runs and have its fresh lane released.

## Boundaries

This stays inside Electron main, on the project/window boundary: the registry
remains per native window and keyed by its webContents id, credentials and
transports never leave main, and the renderer still holds only opaque ids.
The main ↔ preload MessagePort handoff is unchanged except that an aborted
attachment posts nothing across it. Releasing lanes on navigation narrows what
a replaced document can hold.

## Risks / Trade-offs

- A main-frame navigation that starts and then fails drops the attached lanes,
  exactly as it already drops the primary endpoint; the document is unusable
  in that state anyway.
- Replacing a `connected` record on a duplicate attach causes one reconnect,
  not a leak: the old lane is always closed first.

## Open Questions

- ADR-0047 says a window has no attached connections, yet the main spec
  (*Native window server binding*, *Native window reload preserves binding*,
  the connection menu) and the shipped Desktop/renderer attach path still
  carry them. This change does not widen that path; it only repairs its
  lifetime, as issue #1038 asks. Whether the attached path should be removed
  or ADR-0047 superseded is left to a separate decision.

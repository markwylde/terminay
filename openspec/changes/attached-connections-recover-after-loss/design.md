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

1. **Every attach supersedes the record it finds.** A record already held
   for the profile — `offline` after a loss, `connected` whose endpoint the
   document already took, or still `connecting` — is aborted and replaced by a
   new record under a new id. The document asks again only when it has no
   live channel for the profile: the renderer's `ConnectionRegistry` keeps one
   entry per profile and re-attaches only from its recovery path.
   *Alternatives:* share a `connecting` record (the issue's suggestion): both
   callers get one connection id and so one preload endpoint, and the stale
   attempt's `close()` closes the port the newer one uses. Reuse `connected`
   records: the endpoint may already be closed by the renderer, so the
   document waits forever, which is the bug. Reject a duplicate (as the
   browser manager does): Desktop's renderer Retry would fail instead of
   recovering.

2. **The old open finishes and its lane closes before the new one opens.**
   The new record is installed at once, and its open first waits for the
   superseded record's open to settle (an aborted handshake may still hold a
   slot) and its lane to close. Opening first could be refused by the
   server's per-device window-slot bound while the dead lane still counts.

3. **`releaseDocument()`, not `dispose()`, on document loss.** `dispose()`
   marks the registry closed for good, which is right for a closed window but
   would refuse the reloaded document's attaches. `releaseDocument()` aborts
   and clears the set, and keeps a `released` promise — every released
   record's open settled and lane closed — that later opens await, so the
   next document's lanes open only after the old ones are gone.

4. **Abort in-flight opens.** Each record has an `AbortController`.
   Detach, replacement, release, and dispose abort it. `main.ts` passes the
   signal to `openDesktopRemoteLanes` (stopping a handshake that would
   otherwise retire the new document's, ADR-0048), `readRemoteServerIdentity`
   and `transport.open`, closes the channel if the open fails, and checks the
   signal right before posting an endpoint, so a stale open never posts into
   the next document. Detach and dispose wait for an aborted open to finish,
   and a lost lane's close is tracked so a retry waits for it too.
   *Alternative:* rely only on the post-open identity check: the endpoint
   would already have been posted to the new document's preload.

5. **Trigger on `did-navigate` and `render-process-gone`,** through
   `releaseOnDocumentLoss`, unit tested with a fake emitter. `did-navigate`
   fires only for the main frame and only when a cross-document navigation
   commits. Chromium handles the commit before any IPC from the new document
   (both travel the frame's channel-associated interfaces in order), so the
   new document's attaches are never released, while an attach the old
   document made during the load is.
   *Alternative:* `did-start-navigation`, which the primary endpoint and file
   saves use: it fires before `will-navigate` can block a navigation or it
   turns into a download, so a document that stays loaded would lose its
   attached connections; and the old document, seeing its ports close, would
   re-attach before the commit and leak those lanes until the window closed.

## Boundaries

This stays inside Electron main, on the project/window boundary: the registry
remains per native window and keyed by its webContents id, credentials and
transports never leave main, and the renderer still holds only opaque ids.
The main ↔ preload MessagePort handoff is unchanged except that an aborted
attachment posts nothing across it. Releasing lanes on navigation narrows what
a replaced document can hold.

## Risks / Trade-offs

- Between a reload starting and the new document committing, the old
  document keeps its attached lanes (and their slots) a little longer.
- A failed main-frame load that commits an error page without `did-navigate`
  keeps the old lanes until the next commit or window close.
- Replacing a `connected` record on a duplicate attach from a second consumer
  in one document would close the first consumer's channel. No such consumer
  exists (one registry entry per profile per document); if one is added it
  must share the registry's connection.

## Open Questions

- ADR-0047 says a window has no attached connections, yet the main spec
  (*Native window server binding*, *Native window reload preserves binding*,
  the connection menu) and the shipped Desktop/renderer attach path still
  carry them. This change does not widen that path; it only repairs its
  lifetime, as issue #1038 asks. Whether the attached path should be removed
  or ADR-0047 superseded is left to a separate decision.

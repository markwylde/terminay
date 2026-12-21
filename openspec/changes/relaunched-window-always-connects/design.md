## Context

Desktop main creates a `MessageChannelMain` per Local document, gives one end to the embedded server and posts the other to the document's preload (`bindLocalServerUiDocumentEndpoint`). Two signals can trigger it: the preload's `document-ready` message, and `did-finish-load` as a fallback for a preload that signalled before main was listening.

Reproduced on unchanged code by relaunching repeatedly on one data directory with a busy kept terminal: 1 of 117 relaunches stuck. In the stuck window the server counted `acceptedPorts: 2, receivedFrames: 0`. Successful launches also count two ports: the swap happens on every load, and the window survives only when the swap comes before the client's hello, or after nothing was in flight.

Session adoption, `getContext` and the server snapshot are not involved. The relaunch is only quick enough to make the client's first frame and the end of the load land together.

The renderer's 20 second attempt deadline does fire. The recovery loop then repeats the attempt with its original options, `replaceDesktopEndpoint: false`, so it says hello again on the endpoint that already failed. If the server had bound that endpoint to an earlier hello, it ignores a second one, and no automatic retry can ever succeed.

## Goals / Non-Goals

**Goals:**
- A Local window never loses its first frames to an endpoint swap.
- Any lost endpoint ends in a connection, or in an error with Retry while attempts continue.
- The diagnostics say which step a stuck window reached, on both sides.

**Non-Goals:**
- Changing the 20 second attempt deadline or the retry backoff.
- Changing how a remote window's lane is replaced (ADR-0047 and `remote.document-recovery` cover it).
- A general renderer log.

## Decisions

- **The fallback takes no arguments.** The `did-finish-load` listener ignores Electron's event object and hands a port over only when the document has none. A reload still gets a new endpoint, because `did-start-navigation` clears the handed-over mark. Rejected: dropping the fallback, which would strand a child window whose preload signalled before the binding existed.
- **Only a real navigation retires a Local endpoint.** The Local binding and its document lifecycle ignore in-page navigations, which keep the document and its preload. The handed-over mark is set from the handoff's result, as the remote binding does, so a failed early handoff leaves the fallback to try again. A preload's ready signal always gets a port, because an outgoing page can ask for one after the navigation has begun; only a port the same document got at load end stands. A replacement request from a frame that is no longer the window's main frame is ignored, so a page already swapped out cannot take its successor's endpoint. The ready signal has no such check, because it can arrive before the new page is committed.
- **A replacement drops sends still waiting for a port.** `send` with no port waits for one. `replaceEndpoint` rejects those waits first, so the abandoned attempt's hello cannot reach the new endpoint ahead of the new client's.
- **The preload reports a replaced Local endpoint.** When a second Local port arrives in one document, the preload puts it in place and then hands `null` to the listeners of the first, exactly as it does when a port closes. The `close` event cannot do this, because by then the old port is no longer current. During an asked-for replacement the old client has already unsubscribed, so nothing hears it. Remote lanes keep their own path, where main posts the end of the old lane first.
- **A retry replaces the endpoint.** The recovery loop re-arms with `replaceDesktopEndpoint: true`. An endpoint that failed an attempt is never evidence of a good one. Browser and attached connections ignore the option. A remote window that never held an endpoint takes the same unclaimed path as before, because the preload checks for a claimed lane first.
- **Milestones come from a closed set.** The window-side steps are known only to the renderer, which is untrusted for diagnostics. The preload exposes `reportConnectionMilestone(milestone)`, which sends one of `transport-opened`, `handshake-done`, `workspace-ready`, `attempt-failed`. It lives on `terminayHost`, beside the other bounded host operations, and is a one-way send. Main accepts it only from the bound top-level document, drops an invalid sender or value without throwing (a throw in an IPC listener would end main), and maps it to a fixed event name with the numeric `webContentsId`. No text, id or count from the renderer is recorded. This crosses the renderer-to-main security boundary and is recorded in ADR-0227. Rejected: `console` messages, which are free text and which the E2E fixture filters out; and inferring window state from server frames, which cannot show that the workspace mounted.
- **Only the window's own connection reports.** `ConnectionRegistry` reports for the `primary` role, on Local and remote windows alike. An attached server's failure must not read as the window's. An incompatible server ends the attempt, so it reports `attempt-failed`. A host without the call (a browser) reports nothing, and a reporter that throws is ignored.
- **Milestones are bounded.** They go through the diagnostics rate limiter as their own source on the `text` channel (100 per 10 seconds), so a hostile or looping renderer cannot flood the history or starve lifecycle events.
- **The server side is observed in the connection.** `ConnectionOptions.onHandshake(stage)` is called with `hello-received` and `opened`, beside the existing `onClosed`. It crosses from the protocol layer to its host, so it carries no frame, id or identity. `opened` is not reported for a connection that closed while its hello was being answered. `ServerTerminalAuthority` forwards each stage through a callback option with the numeric `webContentsId`, the lane (`primary` or `attached`), a connection sequence number, and on accept whether it replaced a live connection. That last field would have named this bug. The owner slot key is not forwarded, because an attached lane's key contains its connection id. Main records them as `info` from `local-server` on the `lifecycle` channel under their own source; `renderer.connection.attempt-failed` is a `warning`.

## Risks / Trade-offs

- [A window whose preload message is lost and whose load never finishes gets no endpoint] → Unchanged from before; the attempt deadline fires and the retry now asks for an endpoint.
- [Retrying always replaces the endpoint, so a slow server gets a new connection rather than a late answer] → The failed attempt's client is already closed, so a late answer had no reader.
- [More lifecycle records per window] → Four to seven short records per connection.
- [An observer that throws] → `onHandshake` is wrapped like `onConnectionOpened`; it cannot affect the connection.

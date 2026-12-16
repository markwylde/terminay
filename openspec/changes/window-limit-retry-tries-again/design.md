## Context

`bindRemoteServerUiDocumentEndpoint` in `electron/serverUiDocumentEndpoint.ts` owns one remote window's transport in Desktop main. A failed reconnect is classified into `lastFailure`. `unavailable`, `timeout` and `endpoint-unavailable` arm a backoff timer (`reconnectRetry`); `window-limit` and `pairing-required` do not, because retrying them on a timer cannot succeed and would load the server.

`recoverConnection()` returns the held `lastFailure` whenever no backoff timer is armed, and `recover()` (the renderer's recovery request, with `manual` true for **Retry connection**) does the same. Nothing else clears `lastFailure`, so a held `window-limit` is permanent for the window, including across a document reload, whose `did-start-loading` handler goes through `recoverConnection('document-reload')`.

The refusal itself and the rule that it is not retried automatically belong to the window limit (the `one-connection-per-window` change's "Bounded live windows per device"). This change only adds what a user action does.

## Goals / Non-Goals

**Goals:**

- Retry and reload after a `window-limit` refusal make exactly one fresh attempt.
- The workspace's own recovery requests keep getting the held refusal.

**Non-Goals:**

- Changing the window limit, its message, or the renderer's Retry UI.
- Changing how `pairing-required` behaves: it needs a new pairing, and the workspace offers Pair again instead of Retry.
- Retrying `window-limit` automatically when another window closes.
- Browser and PWA windows: their recovery does not go through Desktop main.

## Decisions

**One helper decides whether a held failure answers a request.** `heldFailureFor(reason)` returns the held failure unless it is `window-limit` and `reason` is `manual-retry` or `document-reload`. `recover()` and `recoverConnection()` both use it, so the two short-circuits and the diagnostic attempt id cannot drift apart. The fresh attempt then goes through the normal path: it clears `lastFailure`, starts one attempt, and either hands over a new lane or records the new classified failure, so a still-full server answers `window-limit` again and is held again.

Alternative considered: clear `lastFailure` when another window on the same server disconnects. That would need Desktop main to correlate windows by server and would still not reflect the server's own count, which includes other devices. The issue asks for the user's Retry to work; one attempt per user action is the smallest fix.

Alternative considered: arm the backoff timer for `window-limit`. That retries without the user and contradicts the window limit's own rule.

**Boundary.** The change stays inside Desktop main's per-window binding (ADR-0047): it does not cross the preload/renderer boundary, does not change which document may ask for recovery (`isBoundDocument` and the generation checks are untouched), and admits nothing the server would not admit. The server still enforces the limit.

## Risks / Trade-offs

- [A user can press Retry repeatedly against a full server] → Each press is one attempt, concurrent requests join the in-flight attempt, and the server refuses cheaply. No automatic loop is added.
- [Reloading while the server is still full] → The reload's fresh attempt is refused again, but the reloaded document has no endpoint yet, so the preload waits for one until its setup deadline and then reports that Desktop did not receive the connection, rather than the window-limit message. This is how every reload after a refusal behaves today; this change does not make it worse. Surfacing the refusal to a document that has no endpoint needs a new main-to-preload message and is left to a follow-up.

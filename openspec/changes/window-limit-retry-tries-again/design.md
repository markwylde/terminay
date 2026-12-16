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

**A document with no endpoint asks main instead of only waiting.** After a reload whose attempt is refused, the new document has never been handed an endpoint, so the preload had no generation to recover and only waited up to 90 seconds for a port, then reported that Desktop did not receive the connection; its Retry took the same wait and never reached main. The preload now asks main with the reserved generation `0` (`DESKTOP_REMOTE_UNCLAIMED`). Main answers from `recoverUnclaimed(manual)` by the same rules as a document that holds an endpoint: it joins an attempt in flight; with no lane, a held failure answers directly (including a retryable one while its backoff timer is armed) unless the request is a Retry it does not hold against, in which case the Retry makes the attempt and skips any backoff pause; an attached endpoint answers `ready` with its generation; a first lane still opening is answered once it settles, either `ready` or the refusal its failure led to; `pending` remains only for a lane that is open but not yet handed to this document, and the preload then waits for the port as before. The preload also waits on `retired`, which main answers when it has not bound the window yet, so the first load is unchanged. A joined attempt answers with its own outcome, and a lane that is open but was not handed over (a failed handoff) is replaced by an attempt rather than waited on. The preload's wait shares one setup deadline with the request, and while it waits, a Retry that joins it (`expediteRemoteRecovery`) is sent to main as a Retry; if that Retry is refused, the wait ends with the refusal. Generation `0` is never a real generation, so the claimed path's range check is untouched.

Alternative considered: main pushes the refusal to the new document over a new IPC message. That adds a second channel the preload must order against the port handoff, and still leaves Retry without a way to reach main. One request answers both.

A reload of a window that failed before its first handoff (`generation` still `0`) now also makes an attempt when a failure is held, rather than skipping recovery; the window's first load does not count as a reload. A reload releases a held window-limit refusal once per new document: the release is restored when the next document reports it is ready, so a load that reports starting twice still makes one attempt.

**Boundary.** The change stays inside Desktop main's per-window binding (ADR-0047) and the existing preload IPC. Only the bound main frame can ask (`isBoundDocument` gates generation `0` too), the answer carries only an outcome and a generation, and nothing the server would not admit is admitted. The server still enforces the limit.

## Risks / Trade-offs

- [A user can press Retry repeatedly against a full server] → Each press is one attempt, concurrent requests join the in-flight attempt, and the server refuses cheaply. No automatic loop is added.
- [The first load now makes one extra request before waiting] → It is answered at once with `pending` or `retired` and the preload waits as before; nothing is replaced and no attempt is made.

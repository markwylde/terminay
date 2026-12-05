## Context

`FramedConnectionManagerHost` is the manager half of the framed connection
schema. `app.terminay.com` (the PWA manager) opens a byte transport to a saved
server on behalf of a framed primary and hands the frame one opaque
`MessagePort`. The framed primary is untrusted: the manager must answer every
request it accepts with a closed message shape, and must never hand out or
retain a transport it did not commit to.

The boundary this change crosses is the framed primary ↔ manager message
boundary: an untrusted frame sends requests, and the manager owns the
privileged resources (the opened transport and the connection record) that the
requests create. Nothing the frame sends may leave one of those resources
stranded or raise an unhandled rejection in the manager.

Today `attach` calls `delegate.openConnection(profileId)` inside a `try`, but
validates the returned `serverId` with `identifier(...)` *after* the `try`. When
that id fails the identifier grammar the method throws with the transport
already open: the manager keeps no record of it, the frame is never answered,
and the message listener's unawaited promise rejects.

## Goals / Non-Goals

**Goals:**

- A `connections.attach` that cannot be committed after its transport is open
  answers the frame with a typed `attach-failed` error.
- The transport opened for that attach is closed and the manager's record of
  that connection released.
- No attach path lets a rejection escape the framed message listener.

**Non-Goals:**

- Changing the framed request/response schema or error codes.
- Changing how a committed attach pumps bytes or is later detached.
- Reworking validation of the server id grammar itself.
- Closing the separate race where `stop()` runs while an `openConnection` is
  still in flight. That is a pre-existing window unrelated to an invalid id and
  is left as it is.

## Decisions

**Validate the server id inside the `try`, before committing the connection.**

The check moves next to `delegate.openConnection`, so every failure after a
transport is open is handled by the same cleanup. The id must be valid before
it is stored in the attached entry or posted to the frame, because the frame
and the manager's later tab handling treat it as a validated opaque id.

**On failure, close the opened transport and release the manager's record.**

The transport is the resource that leaks. Failure cleanup mirrors the existing
orphan path (`releasePort`): close the transport and call
`delegate.closeConnection(profileId)`, each best-effort, so a server session is
not left running with nothing holding it and the manager does not keep offering
the profile as attached. `createChannel()` runs before the attached entry is
committed, so its failure takes the pre-commit branch; a failure in `pump` or
`post`, which run after the entry exists, routes through `releasePort` so the
entry, port, and transport are released together.

**Answer the frame, and never let the listener reject.**

The failure is reported with the existing `attach-failed` code; an invalid
server id is a refusal to commit, not a new schema condition. `fail` reuses
`post`, so if posting the error itself throws, the request still cannot be
answered — that is true of every handler. To keep a throwing handler from
becoming an unhandled rejection, the message listener now consumes the
rejection (`void this.receive(event).catch(...)`) instead of leaving it
unhandled. Handlers answer their own failures; the listener is the backstop.

**Phrase the guarantee as behaviour the frame can observe.**

The requirement is product behaviour (an answer and no unhandled rejection),
not the internal call ordering that produces it. This keeps the scenario
testable without asserting private method structure.

## Risks / Trade-offs

- [Closing the transport and calling `delegate.closeConnection` could
  double-close] → both operations are best-effort and their rejections are
  swallowed; closing an already-closed transport is the contract every other
  cleanup path in this class already relies on.
- [The listener backstop can hide a defect that would otherwise surface as a
  rejection] → every handler is expected to answer its own request; the
  backstop only prevents an escape, and the invalid-id case is covered by a
  test that asserts the answer, the transport close, and the released record.
- [Folding this scenario into "Web connection host scope" couples it to a
  requirement an in-flight change removes] → the in-flight
  `one-window-one-server` change removes that requirement when it archives, so
  the scenario is removed with it rather than left orphaned. Recorded under
  Open Questions.

## Migration Plan

No migration. The change is a self-contained fix in one module and its unit
test; it can be reverted by restoring the prior `attach` body and listener.

## Open Questions

- `one-window-one-server` (unarchived, unimplemented) removes the attached
  connection surface and the "Web connection host scope" requirement this
  change folds into. This fix is correct for `main`, and because the scenario
  lives inside the requirement that change removes, archiving it later removes
  the scenario too. No in-force ADR is revisited.

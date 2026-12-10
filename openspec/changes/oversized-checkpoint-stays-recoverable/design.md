## Context

`TerminalPresentationCheckpointAuthority` (server-core) owns a headless xterm per terminal and periodically serializes it, at a parser-safe boundary, into a checkpoint that fresh attaches and recoveries hydrate from. Scrollback is bounded at 1,000 lines; the serialized state is bounded at 2 MiB (`maxSnapshotBytes`). A truecolor cell costs about 40 bytes, so 1,000 lines of 120-column half-block art serialize to several MiB.

`snapshot()` throws `checkpoint_limit` when the state is too large. It runs inside `enqueue()`, whose `catch` sets `session.unavailable = true`; nothing resets that flag. From then on `ingestOutput`, `ingestResize`, `prepare`, `readPresentation` and `bracketedPasteMode` all fail with `checkpoint_unavailable`. `prepare()` also calls `snapshot()` directly, outside the queue, where the throw surfaces as `checkpoint_limit` for that attach.

Boundaries crossed: none new. The change stays inside the server-owned checkpoint authority, which both the server and the session holder run. The holder → server presentation recovery transfer (ADR-0095) and the server → client/MCP presentation reads carry its output unchanged in shape: a trimmed checkpoint is still a valid, bounded recovery, so neither boundary's validation changes. It keeps ADR-0095's bounded holder presentation (state, tail and pin limits are unchanged, and resource exhaustion still yields an explicit unavailable result rather than a default screen) and ADR-0044's proportional output-path work (a constant number of extra serializations per checkpoint).

## Goals / Non-Goals

**Goals:**
- Large but ordinary output never makes a terminal's presentation permanently unavailable, in the server or the session holder.
- Every checkpoint still fits `maxSnapshotBytes`; every pin still fits its byte limits.
- The checkpoint always shows the current screen; only the oldest scrollback is given up.

**Non-Goals:**
- Raising any limit or changing the default scrollback.
- Changing what a hydrated display does with a checkpoint that has less scrollback than the canonical emulator.
- Recovering sessions that fail for other reasons (non-contiguous output, parser backlog, output chunk limit); those remain explicit failures.
- A server adopting a held session at the moment the holder cannot pin (tail overflowed while waiting for a state that fits). The holder reports a bounded presentation-recovery failure and the server invalidates that adoption, as it already does for any tail overflow or exhausted holder presentation (server-runtime-and-protocol, "Holder presentation is bounded and observational"). Only the extreme screen-too-large case reaches it.

## Decisions

1. **Shrink scrollback, not the screen.** When the full serialization exceeds the limit, serialize again with fewer scrollback rows. SerializeAddon's `scrollback` option keeps the newest rows above the normal screen, so history is lost oldest-first and the screen is intact. The retained count is read from the normal buffer, not the active one, so a running alternate-screen TUI (whose active buffer has no scrollback) does not discard normal history; the alternate screen and mode sequences are always serialized whole. Alternative: truncate bytes. Rejected: it cuts through escape sequences and loses the screen first.
2. **Bounded retries.** Serialize with all retained scrollback; on a miss, try the estimate `retained × limit / size × 0.9`, then half of it, then scrollback 0: at most four serializations, each no larger than the first, so checkpoint work stays proportional (ADR-0044). With no scrollback retained, the first miss is final. The estimate assumes rows of similar size; when recent rows are much denser than old ones it can fall through to scrollback 0, which still keeps the screen. Alternative: binary search over scrollback. Rejected: around ten serializations of a multi-MiB state on every checkpoint while the terminal stays large.
3. **Screen alone too large: keep the previous checkpoint, and back off.** `snapshot()` returns without updating state, position, dimensions or tail, and records where it missed (`oversizedAt`: position and time). No checkpoint is tried again until another `checkpointIntervalBytes` of output or `checkpointIntervalMs` has passed. The backoff lives in `snapshot()` itself, so output events, resizes (a window drag sends many) and fresh attaches through `prepare()` all respect it; within it, an attach gets the previous checkpoint and its tail. A retry after a miss first serializes the screen alone and stops there if that still does not fit, so a screen that keeps missing costs one serialization per interval. Without this, an untouched `lastCheckpointAt` and growing tail would re-run the serializations on every output event, resize or attach. The tail keeps growing under its own limits; if it overflows, `tailOverflowed` makes fresh attaches `checkpoint_unavailable` until a later state fits, which the existing rule already restores. Alternative: mark the session unavailable. Rejected: that is the bug. This path needs a very dense, very large grid, not ordinary output.
4. **No throw from `snapshot()`.** Since an oversized state is no longer an error, neither the queued path nor `prepare()` can fail on it, and `session.unavailable` is only set by the genuinely unrecoverable failures it was meant for.
5. **`restoreSession` keeps rejecting an oversized recovered state.** A host recovery is produced by an authority with the same limits, so a valid one always fits; a larger one is invalid input and still invalidates that session.

## Risks / Trade-offs

- [A fresh display gets less scrollback than the canonical emulator holds] → It still gets the current screen and the newest history that fits the 2 MiB budget; `read_terminal` reads the emulator directly and sees all of it.
- [A shrinking resize that would make the screen fit waits up to one checkpoint interval] → The previous checkpoint plus its ordered tail, which carries the resize, still hydrates correctly meanwhile; only a tail overflow during that wait makes fresh attaches briefly unavailable.
- [Extra serialization CPU while a terminal holds a very large state] → Bounded to four serializations per checkpoint, which happens at most once per 64 KiB of output or per checkpoint interval, including after a miss (Decision 3). Serialization is synchronous on the server's event loop, as it already was for one full serialization per checkpoint.

## Migration Plan

None. Rollback is reverting the commit.

## Open Questions

None.

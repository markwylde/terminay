## Context

`launchSessionHolder` in `packages/server-core/src/sessionHolder/factory.ts`
starts a detached holder and resolves when the holder's record file appears in
`<dataRoot>/session-holder/`. It hears that through three sources: an
`fs.watch` on the directory, the readiness descriptor (fd 3) the holder closes
once its record is in place, and the process `exit`/`error` events. Today
`watch()` throwing, or the watcher emitting `error`, rejects the launch. On
Linux `fs.watch` uses inotify, which fails with EMFILE when the per-user
instance limit is reached and ENOSPC when the watch limit is. Every terminal
spawn then fails, and a standalone server exits before readiness.

`holderGone` already treats a failed watch as non-fatal, relying on a socket
probe. ADR-0035 (the detached holder owns PTYs) is the in-force decision this
sits under; it does not prescribe how readiness is observed.

## Goals / Non-Goals

**Goals:**
- A holder launch succeeds on a host where `fs.watch` is unavailable.
- Readiness, exit, start failure and abort are reported exactly as today.

**Non-Goals:**
- No time limit on a launch. A slow machine still only waits longer.
- No change to the holder process, its record format, or the readiness
  descriptor protocol.
- No change to other watchers (Git, file explorer). The server desktop
  holder's `pathAppears` (`serverDesktop/holder.ts`) has the same unguarded
  `watch()`; it is a separate capability and is left for a follow-up issue.
- No new diagnostic record for a launch that ran without a watch.

## Decisions

1. **A failed watch is set aside, not fatal.** A throw from `watch()` is caught
   and the launch continues without one; an `error` event closes the watcher
   and continues. Alternative: retry the watch — rejected, the limit that made
   it fail is still spent.
2. **Without a watch, look for the record every 250 ms until the launch
   settles.** Both shipped launchers give fd 3, and the holder closes it only
   after its record is renamed into place, so `onReadyClose` → `check()`
   normally finds it. But that is a single look: if reading the record fails
   then (the same descriptor exhaustion that broke the watch makes
   `readHolderRecord` return nothing), a live holder would leave the launch
   pending for ever, and every later spawn waits on the same launch. A poll
   while there is no watch keeps looking, and also covers a launcher without
   fd 3. It is cleared on every settle path, and costs a few reads per launch
   only on hosts where the watch was lost. Alternative: poll only when there
   is no descriptor either — rejected for the single-look hang above.
   Alternative: always poll — rejected, it adds clock-driven work on hosts
   where the watch works.
3. **The poll never ends the wait.** It only looks; settling remains event
   driven, keeping the "never on a clock" contract of the launch.

No security or process boundary is crossed: the change stays inside the
server's own holder directory, which it already reads.

## Risks / Trade-offs

- [A record whose first read failed is noticed up to 250 ms later when the
  watch is lost] → Only on hosts with no watch; normally the descriptor close
  finds it at once.
- [A failed watch leaves no diagnostic record] → Accepted for now: the launch
  has no observation channel, and the descriptor and process events still
  report every outcome.
- [The launch's doc comment promises "a watch, not a poll"] → Rewritten to say
  the descriptor and watch are the signals, and a poll stands in while there
  is no watch.
- [A launch that never settles keeps a timer alive] → Same as the watcher it
  replaces; cleared on every settle path including abort.

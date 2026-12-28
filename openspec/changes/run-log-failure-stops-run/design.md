## Context

`AutomationExecutor.startCommand` spawns the run terminal, creates its panel,
writes the session to the run log, then arms the maximum-duration timer. The
catch around all of it completes the run without killing the session, except for
the panel-creation failure, which kills it itself.

The executor stops only the session it spawned. An orphaned run terminal would
keep its workspace-scoped MCP token (ADR-0030), which is revoked on exit, so
stopping it narrows that authority.

## Goals / Non-Goals

**Goals:** a failed start leaves no command running; the limit applies from the
moment the command is running.

**Non-Goals:** retrying run log writes; making the run log transactional; the
scheduler's handling of failed writes.

## Decisions

- **The catch only closes the terminal; the exit ends the run.** A failed start
  whose command was spawned records why, kills the session and lets the normal
  exit path finish it as failed. The run stays in progress and stoppable until
  the process is gone, so no second copy starts beside a command that ignores
  the close signal, and its output tail and recording link are kept. Completing
  in the catch was rejected: the kill is only a signal. `start()` therefore
  returns the run while it is still in progress.
- **The mark and panel are released on exit,** by the same path as any run, so a
  running terminal stays on show (ADR-0071) and fires no triggers.
- **A terminal that never got its panel is never kept or linked.**
- **Arm the timer right after the spawn,** and clear it as soon as the command exits,
  so a slow write cannot turn a finished command into a timed-out one.
  Bounding a write that never returns is out of scope: the command is stopped
  at its limit, but the run stays in progress until the write settles.

## Risks / Trade-offs

- [A healthy command is stopped because of a log error] → It could not be
  stopped or limited otherwise, and the run is already reported as failed.

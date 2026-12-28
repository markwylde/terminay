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
moment the panel exists.

**Non-Goals:** retrying run log writes; making the run log transactional; the
scheduler's handling of failed writes.

## Decisions

- **One cleanup path.** The catch kills the session whenever it was created, and
  the panel-creation failure relies on it. A kill at each failing step was
  rejected: a new step would be able to miss it.
- **Kill before completing the run.** Completing writes the log again, which can
  throw on the same full disk. The kill is a signal, as for any terminal close;
  it does not wait for the exit.
- **Release the terminal on exit, not on kill.** The panel closes (unless kept)
  and the run-terminal mark drops once the process has exited, so a running
  terminal stays on show (ADR-0071) and its dying output fires no triggers. This
  does not depend on the log write succeeding.
- **Link only a panel that exists.** A kept terminal keeps its session and
  recording links; a failed panel creation leaves neither.
- **Arm the timer before the write.** `complete()` already clears it. The
  outcome is `timedOut` or `stopped` when that is what ended the command.
  Bounding a write that never returns is out of scope: the command is stopped
  at its limit, but the run stays in progress until the write settles.

## Risks / Trade-offs

- [A healthy command is stopped because of a log error] → It could not be
  stopped or limited otherwise, and the run is already reported as failed.

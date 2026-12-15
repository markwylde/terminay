# Design: apply the loop guard to run-terminal automations

## Context

`AutomationExecutor.fire()` already refuses to start a run when
`isSuppressed(automation.id, subjectSessionId)` is true for a terminal subject,
and counts the suppression on the automation's latest run. That check is only
useful if something recorded a guard entry in the first place. Today only
`startSubjectAction` calls `guard()`, so the write-text and run-macro paths
arm the cooldown while the run-command and prompt-agent paths (`startCommand`)
never do. The suppression branch in `fire()` is therefore dead for exactly the
actions whose settings UI shows a cooldown.

`guard()` already encodes the intended distinction between action kinds: a
subject-terminal action clamps its cooldown to `MIN_SUBJECT_ACTION_COOLDOWN_SECONDS`
(5 s), a run-terminal action uses the configured value, and a cooldown of `0`
records nothing.

No security or architectural boundary is crossed: the change stays inside the
server's automation executor and its terminal-session ownership. It grants no
new authority, reads no new data, and is invisible to the renderer, MCP, and
remote surfaces.

## Goals / Non-Goals

- Goal: a run-command or prompt-agent automation whose subject is a terminal
  records its loop-guard cooldown, so repeat events for that terminal inside
  the cooldown are suppressed and counted.
- Goal: arm the guard before the run does any awaiting work, so a burst of
  events for one terminal cannot all pass the suppression check and start runs.
- Goal: keep the existing semantics — `0` disables the guard, a different
  terminal is unaffected, and the guard is per `(automation, subject)` pair.
- Non-goal: change `fire()`'s suppression logic, the concurrency bound, or any
  subject-terminal action's behaviour.
- Non-goal: change the protocol, persistence, MCP surface, or UI.

## Decisions

### Record the run and arm the guard at the top of `startCommand`

`fire()` dispatches triggers without awaiting each other, so several events for
one subject can all pass its synchronous `isSuppressed` check before any of
them reaches the point that arms the guard. The guard must therefore be armed
before the first `await` that yields, so a second event for the same subject
sees it already set. `startSubjectAction` already does exactly this: it calls
`guard()` and then `begin()` before it awaits anything. `startCommand` did not,
because it resolved the home folder and the automation space before calling
`begin()`.

This change gives `startCommand` the same shape: it computes the subject
session, arms `guard()` for a terminal subject, and calls `begin()` — all
before its first `await`, the home-folder resolution. Two consequences fall out
of that order:

- The guard is set synchronously with the run's admission, so a burst of
  triggers for one terminal starts exactly one run, as required.
- The run is recorded in the run log before the first yield, so a suppression
  that arrives in the same tick is counted on the run that armed the guard —
  the requirement that suppressed events be counted, not dropped.

A start that an earlier gate in `fire()` skips (disposed, schedule-overlap, the
concurrency bound, or a full space at the first check) returns before
`startCommand` is entered and therefore arms nothing.

The three exits that now sit after `begin()` — a home folder that cannot be
resolved, an unavailable automation space, and the second `automationSpaceFull()`
re-check — change from logging a fresh finished entry to completing the run
`begin()` already recorded. The returned entry keeps the same outcome,
`skipReason`, and reason; only the run log now shows the run start before it
fails, which the audit trail and observers already handle for every other exit.

Alternatives considered: arm in `fire()` after its skip gates and reservation.
That also closes the burst window, but it records no run first, so a
same-tick suppression finds no run to count against and is silently dropped.
Arm in `startCommand` before the home-folder resolution but leave `begin()`
below it: the guard would be armed with no run recorded, with the same dropped
count. Both were rejected for that reason; recording the run first is what makes
the count correct.

### Keep the suppression count inside the run log's own merge

A record written from a stale copy of an entry — `update()`, `complete()`, or
any future writer — would otherwise set `suppressedEvents` back to the value
captured when the run began, wiping a suppression counted meanwhile.
`RunLog.record()` already merges `openedSessions` from the earlier entry for
exactly this reason; it now merges `suppressedEvents` the same way, taking the
higher count inside its own serialised `mutate`, which is atomic against a
concurrent `addSuppressed`. Doing it there, rather than reading `get()` and then
queuing `record()` from the executor, leaves no window for a suppression to
slip in between the read and the write. Without this, a suppression counted
between `begin()` and the run's first `update()` — exactly the same-tick case
this change introduces — would be lost. Reading before writing in the executor
would not have closed that window.

### Guard only when the subject is a terminal

The suppression in `fire()` applies only to terminal subjects, so the guard
key's `sessionId` only exists for them. Schedule triggers and project or device
events have no subject terminal and are out of scope; a schedule has no
per-terminal loop to guard. Only the run-terminal path is changed;
subject-terminal actions keep their current placement inside
`startSubjectAction`, so their behaviour — including `subjectGone` handling —
is untouched.

### Arm on any start, suppress only triggers

The guard is armed whenever a run starts for a terminal subject, whether a
trigger, a user, or MCP started it. This matches subject-terminal actions,
which already arm on any start, and keeps one rule for the whole guard. The
suppression check in `fire()` stays limited to `startedBy === 'trigger'`, so a
manual or MCP run arms the cooldown but is never itself suppressed.

## Risks / Trade-offs

- [Every existing run-command or prompt-agent automation on a terminal event
  begins enforcing the default 60-second cooldown] → This is the fix, not a
  side effect; the cooldown field already promised it, and `0` disables it. It
  is called out in the proposal so reviewers see the behaviour change.
- [A manual or MCP run arms the cooldown and so throttles triggers that follow
  for that terminal] → Deliberate and consistent with subject-terminal actions;
  the user just ran the automation and it is rate-limited to the cooldown they
  configured.
- [A home folder that cannot be resolved, an unavailable automation space, or
  the space filling between the two checks now arms the guard and records a run
  that immediately fails] → These are exceptional server conditions; the
  withheld events are bounded by one cooldown and are counted rather than lost,
  and moving the arm below `begin()` would reopen the burst window and drop the
  count the requirement asks for.
- [`RunLog.record()` now keeps the higher `suppressedEvents` for an existing
  run, so a record can no longer reset the count] → The count is additive and
  nothing legitimately lowers it; this is the same accumulate-on-merge rule
  already applied to `openedSessions`, and it is what makes the count survive a
  stale entry.


## Migration Plan

No data or protocol migration. The behaviour changes only for run-terminal
automations with a terminal subject and a non-zero cooldown. Rollback is
reverting the executor change.

## Open Questions

None.

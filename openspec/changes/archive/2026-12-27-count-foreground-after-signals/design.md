## Context

The reducer keeps one latch, `explicitSeen`, set by any progress or command
signal. It drives both the claim (no raw-output timer, as specified) and the
suppression of foreground-process evidence (not specified).

The latch cannot simply be dropped for foreground evidence: an interactive
program that reports turns with `OSC 9;4` stays in the foreground between turns
and would read as working for ever.

## Goals / Non-Goals

**Goals:** silent commands read as working after earlier signals; a signalling
program that stays in front keeps its turn boundary.

**Non-Goals:** changing the raw-output claim, provider authority, or close
protection (`foregroundBusy`).

## Decisions

- **Suppress per sender, not per session.** The reducer remembers the foreground
  process names in front when progress or any command marker phase arrives,
  including under a provider. Those names do not count by presence until an observation shows the shell. Another
  program taking the foreground counts, and if a sender takes it back (it ran
  a child, signalling or not) it is still suppressed. Alternatives: clearing the latch when
  progress ends would make a program idling between turns read as working;
  dropping the sender on any other name would do the same after a child exits.
- **A report may precede discovery.** Active progress that arrives with the
  shell observed binds to the first program observed while that progress is
  still active. Ended or expired progress binds to nothing. Command markers do
  not bind late: `executing` already counts as work.
- **Release.** An agent leaving the terminal drops the sender with the rest of
  its evidence. A `limited` observation changes nothing.
- The claim (`claimed`, raw timer disabled) stays latched as before.

No security boundary is crossed: the reducer stays per terminal session, and
terminal output gains no new power over another session.

## Risks / Trade-offs

- [The host reports one program under two names, as a wrapper chain that
  branches can] → the unrecorded name counts as work while it is reported. A
  stable identity would need the process group carried in the observation.
- [A sender exits and a same-named program (`node`, `python`) starts between
  two observations] → treated as the sender until the shell is next observed.
- [A signal arrives while the observation still names the previous program] →
  the wrong name is suppressed until the shell is next observed.
- [A program starts and ends its first progress before discovery] → it reads as
  working until its next signal.
- [The shell emits progress and a silent command starts before it ends] → the
  command is taken for the sender.
- [A tool clears its progress and keeps running silently] → it stays idle until
  the shell returns, because it cannot be told from a program waiting for input.

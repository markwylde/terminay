## Context

`MacroRepository.apply` reads the current state, awaits `backend.commit`, then assigns the new state. `ServerSettingsRepository` and `AutomationRepository` already serialise the same sequence through a promise queue. `load()` also assigns the state before awaiting its normalising backup and write, so a command can overtake that write.

## Goals / Non-Goals

**Goals:** no successful macro command is lost to an overlapping one.

**Non-Goals:** client-side merge behaviour, the file format, cross-process locking of the state file, bounding the remembered command outcomes, the event published for a replayed command.

## Decisions

- **Queue inside the repository**, as `AutomationRepository` does, rather than in the protocol handlers: every caller of the repository is covered. The boundary is unchanged; the server still owns macro state.
- **A rejected command does not stall the queue**: the tail swallows the rejection and the caller still receives it.
- **Share one in-flight load, and assign the state last**, as `ServerSettingsRepository` does: after the backup and write succeed. A failed load is forgotten so the next read retries. Queueing `load()` instead was rejected: `apply` calls it from inside the queue and would deadlock.
- **The command id and revision checks stay inside the queued body**, so a duplicate sees the first outcome.

## Risks / Trade-offs

- [A backend that calls back into `apply` would deadlock] → no backend does.
- [A commit that never settles stalls later commands] → same as the automation repository; the alternative is losing data.

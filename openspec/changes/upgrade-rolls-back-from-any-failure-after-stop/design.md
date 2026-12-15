## Context

`upgradeRelease` in `apps/terminay-cli/src/commands/upgrade.ts` stops the unit, calls `activate(newRelease)`, rewrites and reloads the unit when the new release's `/tmp` setting differs (ADR-0116), runs the release's warning-only host setup, then starts the unit and checks it is usable. Only a failed start or an unusable server reaches the rollback block. A throw from `activate`, the unit `writeFile`, or `systemd.daemonReload()` escapes to `runUpgrade`'s catch, which records `failed` "the upgrade stopped part-way" and leaves the service stopped.

ADR-0125: every mutating run records exactly one ending, and a helper-triggered server learns the outcome only from it. The outcome file carries no path or account and is relayed to clients. ADR-0116: the unit changes only between stop and start and is restored on rollback, so an unsafe release never runs with a shared `/tmp`. ADR-0194: the unit-safety repair happens before the stop and a rollback keeps it.

## Goals / Non-Goals

**Goals:**
- A failure between the stop and the start restores the previous release, under the unit as it stood before the switch, and starts it.
- The run ends `rolled-back` with a reason naming the failed step.

**Non-Goals:**
- The pre-stop unit-safety repair (ADR-0194): a failure there happens while the old server still runs.
- Steps after the start: the usability check, and everything after the `succeeded` ending, keep today's behaviour.
- `systemd.stop()` failing: the old server most likely still runs, so it stays outside the rollback and keeps its current ending.
- Container upgrades (`containerUpgrade.ts`), which have their own sequence.

## Decisions

1. **One rollback routine.** `activate`, the unit rewrite and reload, host setup, and `start` run in a `try` after the stop. A throw there, a failed start, or an unusable server all go through the same routine: stop (best effort), put the unit back when the switch rewrote it, `activate(previous)`, start, wait for readiness, record, throw `UpgradeError`. *Alternative:* a narrower second catch around `activate`/`writeFile`/`daemonReload` only. Rejected: two rollback paths drift, and both need the same unit and ADR-0116 handling.
2. **`verifyUsable` stays outside the `try`.** It can throw a CLI-side socket error while the server is healthy; rolling back then would undo a good upgrade. *Alternative:* include it. Rejected for that reason.
3. **Atomic unit writes, with the restore keyed on the forward write.** Every unit write in the upgrade, the pre-stop repair and the in-place repair included, goes to a temporary file, is given mode 0644, and is renamed over the unit, so a failed write leaves the old unit intact. The routine restores the unit only once the forward rename has happened. *Alternative:* plain `writeFile`, which truncates first and can leave an empty unit on `ENOSPC`.
4. **Never start the previous release under the new unit.** If the restore write fails, or the restore reload fails after a forward reload was attempted, the routine does not start anything: the error escapes and `runUpgrade` records `failed` "stopped part-way". A forward reload is attempted whenever the unit was rewritten, and one that reported failure still counts, because a reload that timed out over D-Bus may have finished and loaded the new unit. This ending records the attempted release as its target, like every other ending of a run that switched. *Alternative:* best-effort restore and start anyway. Rejected: it breaks ADR-0116's guarantee to bring the service back. A stopped service with a `failed` record is visible; a shared `/tmp` under an unsafe release is not.
5. **Re-activation tolerates a switch that never happened.** `activate` is one atomic rename. If `activate(previous)` throws but `current` already names `previous`, the routine starts it. If `current` names anything else, the error escapes as in 4. *Alternative:* abort on any `activate` error. Rejected: on a full disk, the forward switch and the rollback switch fail for the same reason, and the server would stay down although starting it is safe.
6. **The reason names the step, not the error.** A readiness failure keeps "did not become ready". A thrown step records "the upgrade to X failed while <step>, so V was restored and …". The step is one of a fixed set ("switching to it", "rewriting the service unit", "reloading the service manager", and "starting it" for an unexpected synchronous throw while starting). The raw error goes to the command's output only. *Alternative:* include `error.message`. Rejected: it can carry paths and account names, and unbounded `systemctl` stderr could exceed the server's reason limit.

The decisions keep to the privileged CLI's upgrade sequence. They touch ADR-0116's `/tmp` boundary (decision 4 upholds it) and ADR-0125's outcome contract (decision 6 keeps it free of paths). The data root is not touched.

## Risks / Trade-offs

- [The rollback start also fails] → The run still ends `rolled-back` with "has not reported ready either", as the readiness path does today, and the journal tail is printed.
- [Decision 4 leaves the service stopped] → Only when the unit cannot be put back. The `failed` record says the upgrade stopped part-way, and the server and operator see it.

## Context

`readStateFileSync` (ADR-0088) classifies each state file it reads as `ok`, `missing`, `restored` or `corrupt`, and the kind-specific loaders act on that: canonical stores fall back to `.previous` or ask the user, secret stores are moved aside and read as empty (fail closed), rebuildable records are moved aside and rebuilt. Its private `readOptional` returns `undefined` for `ENOENT` and `Buffer.alloc(0)` for every other error. An empty buffer is blank, and blank is corrupt. So `EMFILE`, `ENFILE`, `EIO`, `EACCES`, `EPERM`, `EISDIR`, `EBUSY` and the rest all trigger recovery that destroys or discards good state.

`keepPrevious` / `keepPreviousSync` on the write side already rethrow non-`ENOENT` read errors, so only the read side is wrong.

## Goals / Non-Goals

**Goals:**
- A failed read never moves a file aside, never restores or reads `.previous` in its place, never resets a secret store, and never reports a rebuild.
- The caller can tell a failed read from corrupt content, and the original system error stays reachable so it can be reported and retried.
- No caller turns a failed read into an empty store and then writes it.

**Non-Goals:**
- Retrying reads inside the helper. A retry loop would hide real faults and add startup latency; the caller or the user retries.
- Changing how blank, unparseable or invalid content is recovered.
- Adding new recovery UI for read errors. Hosts already surface a failed load (startup error, `storageFailure` for commands).

## Decisions

1. **Only `ENOENT` is "missing"; every other read error fails the load.** An allow-list of "content-ish" errnos was considered and rejected: no errno says the bytes are bad. Bad bytes are only ever discovered by reading them. `EISDIR` (a directory where the file should be) also fails the load: moving a directory aside under a `.corrupt-` name is not what the corrupt path is for.
2. **A typed `StateReadError` with the system error as `cause`.** Rethrowing the raw errno was considered, but callers already catch load errors broadly, and a raw `EACCES` from the read is indistinguishable from one raised while moving a corrupt file aside. A typed error (`code: 'state_read_failed'`, `readCode` the errno, `statePath` for the privileged host only, message without the path) lets each caller decide, and `storageFailure` (ADR-0150) walks the `cause` chain, so a command that fails on it is still named by its system cause. `isStateReadError` mirrors `isStateUnreadableError`.
3. **The same rule for the `.previous` read.** If the target is missing or corrupt and reading `.previous` fails, the error is thrown before anything is renamed, so neither file moves, even with `acceptFresh`.
4. **No special case per kind in the helper.** Secret stores are where the harm is worst, but a rolled-back canonical store and a dropped holder record are also silent data loss.
5. **Callers never write a store whose load failed.** Each catching caller is fixed in the way that fits it:
   - Secret stores with a write path (push enrolments, provider vault) propagate the error. An empty in-memory store whose saves are suppressed was rejected: a revocation made during that run would not persist, so a revoked device's enrolment would come back on the next start.
   - The recording-roots index is an optional convenience; the service keeps running, but marks the index unwritable for the run so the existing roots are not replaced by the current one.
   - Forge settings and worktree prompt preferences let the load fail, at the store and in the service that memoises it, so the command that needed them fails and is named by `storageFailure`, rather than returning defaults the next save writes over the file. The service forgets a failed load so the next call reads again.
   - MCP capability digests that cannot be read are neither restored nor persisted for the run: saving the empty in-memory set would strip every kept terminal's capability.
   - A holder record read error fails the holder scan rather than reporting the holder gone, which would end its terminals. In a holder launch the check runs as a watch listener, so it fails the launch instead of throwing.
   - Stores that skip an unreadable file and never write it back (close records, session tails, app-window records, the launch marker, recovery notices) keep skipping it. They leave the file in place, so the next start reads it.
6. **Desktop startup offers Retry only.** `holdStartupStateError` wraps unknown errors as `StateUnreadableError` today, which makes the recovery document offer Start fresh and queue a `started-fresh` notice for a file that was never read. A `StateReadError` is held as itself; the bootstrap recovery then shows its generic "could not finish starting" document whose Retry relaunches. The settings are read again whenever their file changes; once startup has passed, a `StateReadError` there keeps the settings last read and is not held, so it cannot block saving for the rest of the run.
7. **ADR-0173 supersedes ADR-0088 decision 2 in part.** ADR-0088 is accepted and immutable; its "cannot be read" wording is the decision being revised.

**Boundary crossed:** the server's persistence boundary and the device-trust boundary. A secret store that cannot be read is neither trusted nor reset: no device is admitted from a list that was not read (the load throws), and no device loses its pairing because of a read that failed. The `StateReadError` message carries no path; `statePath` stays in the privileged process.

## Risks / Trade-offs

- [A transient error now fails startup instead of starting with reset state] → That is the point: a visible failure that a relaunch fixes is better than silently revoking devices or rolling back settings. The error names the system cause.
- [A persistent permission error now stops a store from loading every time] → Correct: the file is still there and a person must fix the permission. Previously the file would have been moved aside and the store reset, which hid the fault and lost the data.
- [A caller not listed here catches the error and writes] → Every call site of the load helpers was audited (design decision 5); a new caller is reviewed against ADR-0173.
- [A push-enrolment or provider-vault read error now fails server startup or the provider command] → Same trade as the device list: visible and retryable, instead of silently forgetting secrets.

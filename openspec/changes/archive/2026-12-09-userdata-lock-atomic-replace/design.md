## Context

`acquireUserDataProcessLock` claims a Desktop user-data root by creating
`.terminay-process.lock` with `O_EXCL` and writing `{ pid, startedAt }` into it.
When the file exists it reads the pid, asks `kill(pid, 0)` whether that pid is
alive, and if not removes the file and creates it again. Two faults follow
(issue #774), both reproduced with real processes on unchanged code:

- **Non-atomic replace.** Starters that read the same leftover lock each remove
  and recreate it; one can remove a lock another has just created, and a reader
  that sees the file between its creation and its write finds no pid and
  removes it too. In the reproduction 4 of 12 concurrent starters acquired one
  root.
- **Pid reuse.** A leftover lock whose pid now belongs to an unrelated live
  process looks held for ever.

ADR-0055 (in force) decides this class of problem: exclusive ownership by a
process is a lock the kernel holds, never a file's existence, contents, age or a
recorded pid. The standalone server implements it in
`apps/terminay-server/src/dataRootLease.ts`. This change brings the Desktop
user-data lock in line with it. It does not wire the lock into Desktop startup,
so ADR-0055's open item about the embedded server's lease stays open.

Boundary: the lock lives in the Electron main process (`electron/`), which owns
filesystem authority; no renderer or preload surface changes (ADR-0011).

## Goals / Non-Goals

**Goals:**

- Exactly one process holds a root, including under concurrent start on a
  fresh root or over a leftover lock.
- A crash, kill or pid reuse never leaves a root locked; a paused holder keeps it.
- Keep the synchronous API and the rebuild retry window.

**Non-Goals:**

- Wiring the lock into Desktop startup, and how it composes with
  `app.requestSingleInstanceLock()` and `second-instance` forwarding. That
  change owns the product requirement and the refusal message.
- Changing the standalone server's lease.
- Network filesystems: ownership is as strong as the filesystem's locking, as
  ADR-0055 accepts.

## Decisions

1. **Mirror the server lease: an exclusive SQLite transaction on
   `.terminay-process.lock.sqlite`.** Ensure the file exists (`open` with `wx`,
   `EEXIST` ignored; `wx` never opens an existing file, so it cannot close a
   descriptor this process has locked), open it with `DatabaseSync`, and run
   `BEGIN EXCLUSIVE`, leaving the transaction open until `release()`. The lock
   database has its own name, so its contents are only ever SQLite's; nothing
   has to be truncated or repaired. Checked under `ELECTRON_RUN_AS_NODE` with
   Electron 45 (Node 24.22).
   *Alternatives:* the issue's suggestion, replace by `rename` and record the
   process start time, still decides ownership from a file and a pid, which
   ADR-0055 forbids; process start time is not portably readable, and a
   rename-based takeover needs its own guard against two takers. Reusing
   `.terminay-process.lock` as the database would mean truncating foreign
   contents in place, which can clobber a symlink target, fail under Windows
   sharing rules, and drop this process's POSIX locks through the truncating
   descriptor. Node exposes no `flock`.
2. **Held vs. failed.** A primary result code of `SQLITE_BUSY` (`errcode & 0xff
   === 5`, so `SQLITE_BUSY_RECOVERY` and friends count) means the root is held:
   return `undefined` and let the retry window run. Any other failure throws
   `UserDataLockUnavailableError` with the cause, so a lock that cannot be taken
   is never an unlocked start (ADR-0055 decision 5). The `DatabaseSync` is
   closed on every failure path before returning or throwing.
3. **Owner record `.terminay-process.lock` is informational.** After the lock is
   taken, `{ pid, startedAt }` is written to a temporary file and renamed over
   it, for a future refusal message; `readUserDataLockOwner` reads it. It
   decides nothing, and a stale one — including one written by the earlier
   pid-recording lock, or one naming a reused pid — is overwritten by the next
   holder. `release()` removes the record first, while the root is still ours
   to describe, then closes the database. A failure to write the record does not
   release the lock. It is not a durable state file under ADR-0088: losing or
   zeroing it loses nothing, and `stateFileRegistry.ts` already excludes the
   process lock.
4. **The lock file is never removed.** Removing it would let a second process
   lock a different inode (ADR-0055 decision 4).
5. **API.** `UserDataProcessLockOptions` keeps `retryAttempts`, `retryDelayMs`
   and `sleep` (non-finite values fall back to the defaults, so a bad value
   can neither skip the attempt nor block for ever) and drops `pid` and
   `isPidAlive`. `release()` is idempotent. A
   second acquire of a root this process already holds is refused (`BUSY` from
   SQLite's own in-process lock table) and leaves the first lease held, because
   SQLite defers closing a descriptor while its inode is locked.
   Held databases live in a module-level set, as the server lease keeps its
   `held` map: an unreachable `DatabaseSync` is closed by the garbage
   collector, which would end the lock, so a lease must not depend on the
   caller keeping its handle. `release()` forgets a database only after it has
   closed, so a failed close can be retried.
6. **Bundling.** `node:sqlite` joins `nodeBuiltins` in `vite.config.ts` so the
   main bundle leaves it external when the lock is imported.

## Risks / Trade-offs

- [A paused or suspended holder keeps the root] → intended (ADR-0055); covered by a SIGSTOP test on POSIX.
- [A killed holder can leave a 512-byte `-journal` beside the lock] → SQLite
  clears it when the next holder takes the lock (see
  `openspec/adr/evidence/kernel-held-data-root-lock-spike.md`); a clean release
  removes it.
- [Network filesystem without working locks] → accepted, as for the server.
- [Windows behaviour is only exercised in CI where Windows lanes run] → the
  mechanism is the server's, which Windows Desktop already ships (ADR-0083).

## Migration Plan

No caller exists, so nothing changes at runtime. A `.terminay-process.lock` left
by the earlier implementation is now just a stale owner record and is
overwritten. Rollback is a revert.

## Open Questions

None. ADR-0055 governs; no ADR is revisited.

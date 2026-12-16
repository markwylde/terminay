## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/terminal-spawn-in-flight.test.mjs` with a PTY factory whose spawns resolve on demand, covering a spawn in flight at shutdown (both creation paths), concurrent creates past the limit, concurrent creates with one id, and a failed spawn giving its place back. Verified: on unchanged code the four race tests fail for the reasons in #735.

## 2. Reserve the place before spawning

- [x] 2.1 Add a `spawning` map to `TerminalService`; both creation paths reserve the id before awaiting the spawn and release it in `finally`. Verified by the concurrent-id test.
- [x] 2.2 Count unregistered reservations toward the session limit in both creation paths and in `adoptSession`. Verified by the concurrent-limit test and an `adoptSession`-while-spawning test.
- [x] 2.3 Reject a reserved id in both creation paths, `adoptSession` and `restoreEndedSession`, and make `nextSessionId` skip reserved ids. Verified by the concurrent-id test and a `restoreEndedSession`-while-spawning test.

## 3. End a process that lands after shutdown began

- [x] 3.1 In `createResolvedSession`, check `stopping` right after the spawn lands and, if set, roll back through the existing catch without mapping the error to `spawn_failed`; kill and dispose the process, report the exit to the lifecycle observer, release what was prepared, and reject with `service_shutdown`. Verified by the resolved shutdown test asserting the error code.
- [x] 3.2 In `createSession`, when the spawn lands and the service is stopping or the session already ended, kill and dispose the process instead of attaching it. Verified by the internal-path shutdown test.
- [x] 3.3 An ending `shutdown()` ends running sessions and, in parallel, waits for in-flight spawns bounded by `spawnWaitMs` (default 1000). A detaching shutdown does not wait. Verified by tests that the PTY is killed before an ending `shutdown()` resolves, that a spawn landing after the wait is still killed, and that a detaching shutdown resolves without waiting.
- [x] 3.4 A process landing after a detaching shutdown, or after an ending shutdown followed by a detach, is killed. Verified by detach and end-then-detach tests.
- [x] 3.5 In `createSession`, a session closed while its process starts keeps its ended handle; a spawn that fails after shutdown began rejects with `service_shutdown`; a session let go by a detaching shutdown has its lifecycle exit and release reported. Verified by the three internal-path tests added after code review.

## 4. Verify

- [x] 4.1 Re-run the reproduction test and confirm every test passes. Verified by its output.
- [x] 4.2 Run the full `server-core` suite (bounded `node --test`) plus lint and typecheck. Verified by their exit status; local failures in session-holder and git real-watch files are identical with and without the change and are left to CI.
- [x] 4.3 `openspec validate terminals-spawning-at-shutdown-are-ended` passes and `openspec validate --all` reports no new failures. Verified by their output.

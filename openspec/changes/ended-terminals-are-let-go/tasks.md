## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/terminal-ended-sessions-released.test.mjs`. It covers 256 ended terminals followed by a new one, the limit counting running terminals only, an ended terminal released when its panel closes, and a running terminal released when it ends after its panel closes. Verified by running it on the unchanged code: all four fail, the first two with `session_limit`.
- [x] 1.2 Add to the same file a composition test with an activity service whose `maxSessions` is 2, where three terminals open and end one after another with their panels closed. Verified by running it on the unchanged code and seeing it fail with the activity service's `session_limit`.

## 2. Fix

- [x] 2.1 In `TerminalService`, count only running sessions toward `maxSessions` in `createSession`, `createResolvedSession` and `adoptSession`. Verified by the first two tests in 1.1 passing.
- [x] 2.2 Add `releaseSession(sessionId)` (ended sessions only) and `onRelease(listener)` to `TerminalService`. Verified by a service test that a running session is not released, that an ended one is, and that listeners and open subscriptions see it.
- [x] 2.3 Bound retained ended sessions to `maxSessions` in `finish()`, oldest exit first. Verified by a test that ends more than `maxSessions` terminals and checks the count, which ones remain, and that `onRelease` fired.
- [x] 2.4 In `TerminalActivityService`, count only live terminals toward `maxSessions` and add `releaseSession(identity)`. Verified by test 1.2 passing.
- [x] 2.5 In `composition.ts`, subscribe to `removed.terminalSessions` whenever there is a workspace. Release ended terminals at once. Remember running ones and release them one macrotask after their exit, unless they have a record again. On every release, retire protocol identity and activity state. Verified by the panel-close tests in 1.1 passing, plus tests that:
  - a running terminal given a record again before it exits is kept;
  - closing a project lets its ended terminals go;
  - moving a panel between projects keeps its terminal.
- [x] 2.6 In `electron/serverTerminalAuthority.ts`, subscribe to `onRelease` and delete `sessions` and `buffers` for the released id, unsubscribing at shutdown. Delete the pre-created buffer when creation throws. Verified by a new `scripts/server-terminal-authority-release.test.mjs`, built like `scripts/server-terminal-authority-folders.test.mjs`. It checks that recent output for an ended terminal is gone once its panel closes.

## 3. Check

- [x] 3.1 `npm run lint`, `npm run typecheck`, the `@terminay/server-core` tests, the new Desktop test and `openspec validate --all` pass.
- [x] 3.2 Update the two existing tests that expected a closed, ended terminal to answer `has exited`: `automation-kept-terminal-attach.test.mjs` and `session-holder-ended-attach.test.mjs`. It is now let go and answers `not found`. Verified by both files passing.

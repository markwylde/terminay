## 1. Parser

- [x] 1.1 Add `programStatus` and `programStatusQuery` signals to `packages/server-core/src/activity/types.ts`. Verified by `tsc` in the server-core build.
- [x] 1.2 Decode `OSC 7501` in `packages/server-core/src/activity/parser.ts`: `?` is a query, a root record with a known `state` is a signal, and a report with an `id`, an unknown state or no state is ignored. Verified by parser unit tests covering every state, both terminators, a split chunk, child records and malformed reports.

## 2. Reducer

- [x] 2.1 Track the program claim in `packages/server-core/src/activity/reducer.ts`: `working` is working, `blocked` raises attention, finished states mark unread, and `clear`, the shell back in front or exit end the claim. A claim suppresses command and foreground `running`. Verified by reducer unit tests for each spec scenario, including an executing OSC 133 command under an idle program.
- [x] 2.2 Keep provider-backed sessions untouched by program status. Verified by a reducer test where a provider-claimed session ignores program reports.

## 3. Query reply

- [x] 3.1 Add server-internal `TerminalService.answerTerminalQuery` that writes to the PTY without notifying input listeners or the session lifecycle. Verified by a terminal-service test asserting the bytes reach the PTY and no input listener fires.
- [x] 3.2 Have `TerminalActivityService` emit query replies through a reply listener and wire it to `answerTerminalQuery` in `packages/server-core/src/composition.ts`. Verified by an activity-service test and a composition test where PTY output containing the query produces exactly one reply.

## 4. Verification

- [x] 4.1 Run the server-core unit tests, lint and typecheck. Verified by their exit status.
- [x] 4.2 Confirm with OpenCode 2.4.2 that a captured PTY run reports idle → working → idle once answered. Verified by the capture recorded in the PR.
- [x] 4.3 Run `openspec validate --all`. Verified by its exit status.

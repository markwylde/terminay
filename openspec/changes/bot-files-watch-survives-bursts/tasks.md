## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-files-watch-burst.test.mjs` with an in-process fake helper that floods a watch with 50 events in one chunk and asserts the watch keeps delivering changes, and that a helper-ended watch calls `ended`. Verified: it fails on unchanged code (`the host does not cancel the watch after the burst`; `the watch end is reported within 2000 ms`). Kept: it passes after the fix.

## 2. Server

- [x] 2.1 Build first: `npx turbo run build --filter=@terminay/server-core... --filter=@terminay/client-core...`. Verified: exit 0.
- [x] 2.2 In `files.ts`, a mailbox opened for a watch drops an event while it already holds an unread event; other mailboxes keep the five-message credit. Verified: the burst test passes with at most two changes, and a new test shows a plain request still fails past five unread messages. Tag `// @covers bot-environment: A Files watch survives bursts of changes`.
- [x] 2.3 `BotFilesConnection.watch` and `BotFilesView.watch` take an optional `ended` callback, called once when the helper ends the watch while the connection is up; never after `stop()`, a signal abort, `view.close()`, or the connection closing; a throwing `changed()` is not an end; an ended watch leaves the view's stops. Verified: tests for each case in `bot-files-watch-burst.test.mjs`.
- [x] 2.4 `ioProtocol.ts`: the watch `PassThrough` uses `autoDestroy: false`, guards writes with `writableEnded`, and ends on `ended`. Verified: a `bot-io-protocol` test with the in-process fake helper sees the client read `done` after the helper ends the watch with a read pending (the client pulls the next read as soon as a change returns, so a read is pending whenever the helper can end the watch).
- [x] 2.5 Add `keepBotWatch` to `@terminay/protocol` (shared by server and client): on `ended`, watch again then call `changed()`; stop after a failed watch or five ends in a row without a change, a change restarting the count; close a watch that resolves after the caller stopped; ignore an end or change from a superseded attempt, including an end that arrives before its watch opens; a throwing listener never ends the watch. The `composition.ts` Memories watch uses it. Verified: `packages/protocol/test/bot-watch.test.mjs`. Verified: tests tagged `An ended Files watch is watched again` and `A Files watch stops being watched again when it cannot stay up`.

## 3. Client

- [x] 3.1 `BotFilesClient.watch` in `client-core`: on a clean stream end without the caller closing, open the watch again then call `changed()`; stop after a failed open, an errored stream, or five ends in a row without a change, a change restarting the count; close a stream that opens after the caller stopped; a throwing listener never ends the watch. Verified: an end-to-end `BotIoProtocol` + `BotIoClient` test in `packages/server-core/test/bot-io-protocol.test.mjs` with the in-process fake helper, tagged with the two re-watch requirements.

## 4. Check

- [x] 4.1 Sync the delta into `openspec/specs/bot-environment/spec.md` (openspec-sync-specs). Verified: the three requirements are in the main spec.
- [x] 4.2 `openspec validate bot-files-watch-survives-bursts --strict`, `openspec validate --specs` and `node scripts/spec-coverage.mjs` pass. Verified: all exit 0; `openspec validate --all` fails only on 19 changes already failing on main.
- [x] 4.3 server-core and client-core test suites (`node --test --test-force-exit --test-timeout=120000`), lint and typecheck pass. Verified: bounded runs exit 0.

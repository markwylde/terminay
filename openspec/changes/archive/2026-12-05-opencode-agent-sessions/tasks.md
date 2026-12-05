## 1. Server: query reply, no claim

- [x] 1.1 Remove program status from the terminal-activity reducer and types; keep the query reply; answer only an exact `?`. Verified by `packages/server-core/test/activity-program-status.test.mjs`.

## 2. Server: forwarding and replay

- [x] 2.1 Parser emits non-query OSC 7501 payloads of at most 4096 UTF-8 bytes as a signal the reducer ignores; the activity service hands it to a listener. Verified by parser and service tests, including the oversized and echoed-reply cases.
- [x] 2.2 Per-terminal replay state (root, child ids including cleared, root clear drops children, 64-id cap), discarded on exit; route payloads, close notices and replay with the shell pid to the session-source host. Verified by a composition test with a fake PTY.
- [x] 2.3 Extension host protocol frames for subscribe, record, close and dispose; replay then live per subscription; teardown on dispose, source stop and child crash. Verified by an extension-host test.

## 3. Extension API

- [x] 3.1 Add `onTerminalProgramStatus`, record types and the 4096-byte limit to `packages/extension-api`; bump to 3.9.0 (`EXTENSION_API_VERSION`, package version, fixtures, README, tests asserting the version); support it in the testing harness. Verified by extension-api tests, `verify:release` and typecheck.

## 4. Built-in agents extension

- [x] 4.1 Add the OpenCode harness mapped to `opencode()`; subscribe per library instance, attach, forward, close on notice, dispose on stop. Verified by source tests with a fake library and fake records.
- [x] 4.2 Manifest: `opencode` harness, `OPENCODE_DB` in `environmentVariables`, `terminay.api` and extension-api ranges `^3.9.0`, description; catalog description in server-core. Verified by `scripts/extension-manager-harness-switches.test.mjs` and manifest tests.
- [x] 4.3 Pin `@markwylde/all-your-agents` to the release with the provider; refresh the lockfile; update the README harness table, pinned version and capability matrix. Verified by `npm ci`, the extension tests and `npm run test:packed --workspace terminay-builtin-agents`.

## 5. End-to-end

- [x] 5.1 OpenCode Agents-pane coverage in `e2e/extension-agent-runtime.spec.ts` with the library's OpenCode fixture driver: a stand-in process in a terminal holds the log file and writes the records; bound, subdirectory, worktree, unrelated and two-terminal cases. Verified by `npm run test:e2e`.

## 6. Verification

- [x] 6.1 Build workspace dependencies, then server-core, extension-api and builtin-agents tests, lint and typecheck. Verified by exit status.
- [x] 6.2 Live check: OpenCode in a Terminay terminal shows as an OpenCode agent bound to that terminal and returns to idle after a turn. Verified on a running build.
- [x] 6.3 `openspec validate opencode-agent-sessions` passes, and `openspec validate --all` reports no failure beyond those already on main. Verified by their output.

## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/recording-server-input.test.mjs`, driving `terminal.input` over the protocol into a recorded terminal, and run it on unchanged code. Verified: the capture-on, setting-on and mid-recording cases fail with no `i` event while the PTY receives the input.

## 2. Record accepted input on the server

- [x] 2.1 Add `TerminalService.onInputWrite`, called with authorized input just before the PTY write. In `createServerCoreComposition`'s recordings block, subscribe to it and call `recordingService.appendInput?.(sessionId, decoded)`, catching recording errors. Verified by test 1.1 "recorded as an i event when the recording captures input", "a password typed at a prompt the command itself raised is not recorded" and "a terminal query reply the server writes is not recorded as input" passing.
- [x] 2.2 Add `RecordingService.setInputSettings({ captureInput, sensitiveInputPolicy })`, used only where the constructor gave no explicit value; let a recording's declined capture or `drop` request narrow it at `start` and at each event; treat any policy other than `mask` as `drop`; mask every character but line endings. Verified by unit tests in `packages/server-core/test/recordingService.test.mjs`: fallback when constructor values are absent, constructor precedence, declined capture and requested drop, unknown policy records as `drop`, non-ASCII masked.
- [x] 2.3 In the composition, when both `options.recordings` and `options.settings` are set, call `setInputSettings?.()` with resolvers backed by values cached from the settings repository (`onChange`, unsubscribed on shutdown), returning capture off and `drop` while settings are unloaded. Verified by test 1.1 setting-on, off, unset, off→on and on→off mid-recording, unloaded and then loaded repository, `sensitiveInputPolicy` mask/drop/unknown, and a recording that asks for more than the setting allows.

## 3. Check

- [x] 3.1 `npx turbo run build --filter=@terminay/server-core...`, then `npm run test:ci --workspace @terminay/server-core` (bounded `node --test --test-force-exit --test-timeout=120000`). Verified: all pass.
- [x] 3.2 `npm run lint` and `npx turbo run typecheck --filter=@terminay/server-core...`. Verified: clean.
- [x] 3.3 `node scripts/spec-coverage.mjs` and `openspec validate server-records-accepted-input`. Verified: both pass, with the new tests tagged `// @covers recording: Input recording consent` and `// @covers recording: Capture lifecycle boundaries`.

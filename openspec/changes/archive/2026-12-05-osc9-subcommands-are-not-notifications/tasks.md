## 1. Reproduce

- [x] 1.1 Add failing tests on unchanged code: `scripts/terminal-signal-parser.test.mjs` (desktop decoder), `packages/server-core/test/activity-parser.test.mjs` (server decoder) and `packages/server-core/test/notification-manager.test.mjs` (`OSC 9;9;<cwd>` publishes no notification). Verified by running them and recording the failure.

## 2. Server decoder

- [x] 2.1 In `packages/server-core/src/activity/parser.ts`, make `decodeOsc9` return `null` for a first field that is exactly `1`–`12` other than `4`. Verified by the 1.1 server tests passing and the existing `OSC 9;hello` notification test still passing.

## 3. Desktop decoder

- [x] 3.1 In `electron/terminalSignalParser.ts`, apply the same rule and stop reporting malformed `9;4` as a notification. Verified by `npm run test:signal-parser`, with the malformed-progress test changed to expect no signals.

## 4. Coverage

- [x] 4.1 Add tests, separate from the 1.1 reproduction, that `OSC 9;10 files changed`, `OSC 9;42` and an empty `OSC 9;` stay notifications in both decoders. Verified by the same test runs.
- [x] 4.2 `npm run test --workspace @terminay/server-core`, `npm run test:signal-parser`, `npm run lint` and `npm run typecheck:workspaces` pass. Verified by their output.
- [x] 4.3 Pull request checks green. Verified by reading back every head status.

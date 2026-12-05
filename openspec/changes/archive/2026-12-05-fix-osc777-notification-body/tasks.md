## 1. Reproduce

- [x] 1.1 Add a failing test in `scripts/terminal-signal-parser.test.mjs` that feeds `OSC 777;notify;Title;3 warnings;2 skipped` and expects the whole body. Verified by `npm run test:signal-parser` recording `3 warnings` instead.
- [x] 1.2 Add a failing test in `packages/server-core/test/activity-parser.test.mjs` that feeds `OSC 777;notify;Title;; 3 warnings` and expects body `; 3 warnings`, plus one that `OSC 777;notify;Title` has no body. Verified by `npm run test --workspace @terminay/server-core` recording the missing body.

## 2. Desktop decoder

- [x] 2.1 In `electron/terminalSignalParser.ts`, take the OSC 777 body as `parts.slice(2).join(';')` and omit an empty title or body, matching the server shape. Verified by the 1.1 test and the existing `Title;Body text` test passing.

## 3. Server decoder

- [x] 3.1 In `packages/server-core/src/activity/parser.ts`, make `decodeOsc777` take the body as `parts.slice(2).join(';')` and include it whenever that remainder is non-empty, so a leading semicolon is body text. Verified by the 1.2 tests passing.

## 4. Coverage

- [x] 4.1 Add coverage in both test files for bodies that begin or end with a semicolon and for a notification with no body or an empty body, so every remainder shape is pinned. Verified by the same test runs.
- [x] 4.2 Run `npm run test:signal-parser`, `npm run test --workspace @terminay/server-core`, `npm run lint` and `npm run typecheck:workspaces`. Verified by their output.

## 5. Validate and archive

- [x] 5.1 Run `openspec validate --all` and fix anything it reports for this change; record any unrelated pre-existing failures rather than changing their changes. Verified by the command output: `change/fix-osc777-notification-body` passes; the 15 `--all` failures are pre-existing unrelated active changes (e.g. `add-terminay-bots`).
- [x] 5.2 Archive the change with `/openspec-archive-change` so its delta folds into `openspec/specs/terminal-activity-signals/spec.md` in the same pull request. Verified by the updated main spec; `openspec validate --all --archived` reports only this change's still-pending 6.1 CI task.

## 6. Ship

- [ ] 6.1 Pull request checks green. Verified by reading back every head status on the Gitea PR.

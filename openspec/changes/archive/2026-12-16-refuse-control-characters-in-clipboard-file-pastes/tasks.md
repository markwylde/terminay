## 1. Reproduce

- [x] 1.1 Move the Local paste resolution out of `electron/main.ts` into `electron/terminalClipboardPaste.ts` without changing behaviour, and add `electron/terminalClipboardPaste.test.ts`: a copied file named with a line feed, ESC, ETX or DEL is refused. Verified: on unchanged behaviour the test fails with the raw control bytes in the text that is pasted.

## 2. Shared check

- [x] 2.1 Add `hasTerminalControlCharacters`, `TerminalClipboardRefusal` and `isTerminalClipboardRefusal` to `packages/protocol/src/terminalPathQuoting.ts`, and use the check in `src/components/terminalDropInteraction.ts`. Verified by `packages/protocol/test/terminal-path-quoting.test.mjs` and the existing drop tests passing.

## 3. Desktop main

- [x] 3.1 `readTerminalClipboardPaste` answers a refusal when any copied path holds a control character (NUL included, no longer filtered out), before quoting and without reading text or an image; `file://` is matched case-insensitively. Verified by `electron/terminalClipboardPaste.test.ts` (`@covers terminal-workspace: Clipboard file pastes carry no control characters`), including folder, NUL, DEL, image-fallback, cmd and plain-text cases.
- [x] 3.2 `TerminalClipboardUploadReader.read` answers `{ kind: 'refused' }` for a copied file whose name holds a control character, without stat-ing it or issuing a token. Verified by a test in `electron/terminalClipboardUpload.test.ts`.
- [x] 3.3 Carry the refusal through `serverUiHostContract`, `serverUiHost`, `serverUiPreload` and `vite-env.d.ts`. Update `scripts/security-privilege-boundary.test.mjs` to assert quoting and the check in `electron/terminalClipboardPaste.ts` and the delegation from `main.ts`. Verified by `npm run test:security-boundaries` and typecheck.
- [x] 3.4 Wire `electron/terminalClipboardPaste.test.ts` into `npm run smoke` beside `electron/terminalClipboardUpload.test.ts`. Verified by reading the script and running the same bounded command.

## 4. Renderer

- [x] 4.1 `nativeActions.readTerminalClipboard` returns a refusal without reading the browser clipboard; `pasteTerminalClipboard` calls `onRefused`, refocuses and pastes nothing; `pasteDesktopClipboardForUpload` reports a `refused` result through `onFailure` and pastes nothing. Verified by tests in `scripts/terminal-paste-interaction.test.mjs` (`@covers`), including a remote paste of two files, one hostile, through the real `uploadTerminalDropFiles`, which uploads nothing.
- [x] 4.2 `TerminalPanel` passes `onRefused` writing `writeFileUploadFailure('paste', REFUSED_DROP_REASON)`, and maps a refused upload read to the same reason. Verified by a wiring assertion in `scripts/terminal-paste-interaction.test.mjs` and typecheck.

## 5. Spec sync and validation

- [x] 5.1 Sync the delta into `openspec/specs/terminal-workspace/spec.md` so the `@covers` tags resolve. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 5.2 Build `@terminay/protocol`, then run `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, `npx tsc --noEmit -p tsconfig.node.json` (its one error, an untyped import in `vite.config.ts`, is on `main` too), bounded `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` over every touched test file, `npm run test:security-boundaries`, `node scripts/spec-coverage.mjs`, and `openspec validate --all`; all pass.

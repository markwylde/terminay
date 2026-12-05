## 1. Reproduce

- [x] 1.1 Add a test to `src/keyboardShortcuts.test.ts`: on macOS and Windows/Linux, a key press with the default split modifiers, Shift, `key` `_`/`|` and `code` `Minus`/`Backslash` resolves to `split-horizontal`/`split-vertical`. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/keyboardShortcuts.test.ts` fails on unchanged code with `null !== 'split-horizontal'`.

## 2. Fix

- [x] 2.1 In `src/keyboardShortcuts.ts`, add optional `code` to the matcher's event type and a US-layout table from `event.code` to its unshifted and shifted characters; `eventMatchesAccelerator` accepts a position match only when the shortcut names Shift and its key is in that table's values. Verified by 1.1 passing.
- [x] 2.2 `findCommandForKeyboardEvent` prefers a command matching `event.key` over one matching only by position. Verified by a test binding `CmdOrCtrl+Shift+_` to `toggle-status-bar` (listed after `split-horizontal`) on both platforms.
- [x] 2.3 Add tests: every table entry fires its `CmdOrCtrl+Shift+<char>` shortcut from the shifted `key` and its `code`; the `CmdOrCtrl+Shift+Minus` spelling fires; ⌘- / Ctrl+- without Shift does not fire the split; extra Alt or Control does not fire it; an event without `code` behaves as before; a non-Shift shortcut does not match by position. Verified: the test file passes.
- [x] 2.4 `bindAppShortcuts` in `electron/main.ts` passes `input.code` to `findCommandForKeyboardEvent`. Verified by a source check in `src/keyboardShortcuts.test.ts` that the call forwards `code: input.code`.
- [x] 2.5 The position fallback also needs another modifier besides Shift and `event.key` equal to the US shifted character for `event.code`. Verified by tests: a German-layout key in the US `-` position (`?`), `-` on `Slash`, macOS ⌘⌥⇧- reporting `—`, a mismatched or unmapped code, and bare `Shift+/` / `Shift+1` do not match by position; two position matches resolve to the first listed command.
- [x] 2.6 `bindAppShortcuts` consumes an auto-repeated press but sends no command. Verified by a source check in `src/keyboardShortcuts.test.ts` for `if (input.isAutoRepeat) return;` after `preventDefault`.

## 3. Verify

- [x] 3.1 `npm run lint` and `npx tsc --noEmit` pass.
- [x] 3.2 `npm run test:workspace-models` passes (after `npm run build:workspaces`).
- [x] 3.3 `openspec validate shifted-symbol-shortcuts-fire` passes, and `openspec validate --all` reports no new failure from this change.

## Why

Terminay Desktop underlines misspelled words in text fields, such as the
message box in a bot's chat, but right-clicking one does nothing (issue
#1418). The person can see the word is wrong and has no way to see or choose
the correction. Right-clicking any text field also offers no Cut, Copy or
Paste.

Electron spell checks text but, unlike a browser, draws no menu of its own.
The app has to open one, and Desktop never has.

## What Changes

- Right-clicking an editable text field in a Desktop window opens a native
  context menu, unless the page draws its own menu there.
- On a misspelled word, the menu starts with the spelling suggestions.
  Choosing one replaces the word. With no suggestions it says so.
- **Add to dictionary** stops the word being underlined.
- The menu also has Undo, Redo, Cut, Copy, Paste and Select all, each off when
  it cannot act.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: Desktop text fields have a
  context menu with spelling corrections and edit actions.
- `connections-and-client-hosts`: a context menu Desktop draws arms no
  clipboard read.

## Impact

- `electron/textFieldMenu.ts` (new, builds the menu) and `electron/main.ts`
  (opens it for every app window); `electron/clipboardReadGesture.ts` and
  `electron/serverUiHost.ts` (forget the right-click it answered).
- E2E: `e2e/bots.spec.ts` gains a composer spelling case, with
  `e2e/support/spelling.ts`; `e2e/text-field-menu.spec.ts` covers the edit
  menu. Unit: `scripts/text-field-menu.test.mjs`, run by
  `smoke`.
- No server, protocol, preload or renderer change. Browser and phone hosts keep
  the browser's own menu.

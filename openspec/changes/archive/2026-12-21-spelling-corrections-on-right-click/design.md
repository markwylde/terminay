## Context

Chromium's spell checker runs in every Desktop window and marks words in fields
that do not set `spellcheck="false"`. The suggestions for the word under the
pointer are only in the main process, on the `context-menu` event of the
window's `webContents` (`misspelledWord`, `dictionarySuggestions`,
`editFlags`). Nothing in `electron/` listens for that event.

Terminay's own context menus are drawn in the page and cancel the DOM
`contextmenu` event. Electron does not raise `context-menu` for a cancelled
event, so terminals, tabs, rows and messages never reach the main process.
Plain text fields, the plain-text file editor and the documentation editor do
not cancel it, so they get the new menu.

## Goals / Non-Goals

- Goal: corrections, Add to dictionary and edit actions on right-click in any
  editable field of any Desktop window, including ones added later.
- Goal: menus the page draws are unchanged.
- Non-goal: a menu on text that is not editable, a dictionary or language
  setting, and browser or phone hosts, whose browser already has this menu.

## Decisions

- **A native menu, opened by the main process.** The alternative was to send
  the suggestions to the page and draw the shared `ContextMenu`. That needs a
  new host capability that tells the page, which is untrusted at every
  privileged boundary (ADR-0005), what the spell checker found and lets it
  change the dictionary. A text field's menu is also the
  platform's own menu in a browser host, so native is the consistent choice.
  The design-system rule on context menus governs menus the page draws.
- **Bound in `securePrimaryWindow`.** Every workspace, auxiliary and pop-out
  window passes through it once. About and the drag ghost do not, and have no
  text fields. Developer tools keep their own menu. The menu is wired by its own
  function, called there, so the hardening itself stays separate.
- **Fields in embedded pages get it too.** Electron raises the event on the
  window for iframes such as app views and previews. This crosses a sandbox
  boundary, and is safe because only a person's choice in a native menu acts:
  the frame cannot open an item, see the suggestions, or learn a choice beyond
  the edit it would see from the keyboard.
- **Only for editable fields.** The builder returns nothing unless
  `params.isEditable`, so a right-click elsewhere still does nothing.
- **A pure builder.** `textFieldMenu.ts` turns the event's parameters into a
  menu template and imports only Electron types, like `terminayMenu.ts`, so
  its rules are unit tested. `main.ts` pops it up.
- **Explicit actions, not roles.** Items call `replaceMisspelling`, `cut`,
  `paste` and so on, on the `webContents` that was right-clicked. A role acts
  on whatever has focus. Enabled state comes from `editFlags`.
  Chromium reports a selected password as copyable, so the builder turns Cut
  and Copy off for `input-password` itself.
- **Paste arms no clipboard grant.** This crosses the ADR-0162 boundary, so it
  is deliberate: a text field takes its text from the native paste event and
  never asks the host for the clipboard. A terminal draws its own menu.
  The gate also lets the first click after a right-click read once, because a
  menu the page draws is chosen with that click. A native menu is chosen
  outside the page, so opening and closing it clears that pending state;
  otherwise an unrelated later click would let the page read.
- **Add to dictionary uses the window's session.** Electron also writes the
  word to the system dictionary on macOS and Windows. On Linux it is kept for
  that session, which windows opened on the same server share.
- **Labels.** Suggestions are data, so `&` is doubled; otherwise the platform
  reads it as a mnemonic and drops it. Chromium already caps the list at a few.
- **Order.** Suggestions, Add to dictionary, Undo and Redo, then Cut, Copy,
  Paste and Select all, with a line between groups.
- **Position.** The menu opens at the point the event reports, rounded and
  kept inside the window by `clampMenuPopupPoint`. The keyboard, a pen and
  touch leave the pointer elsewhere, so the pointer is not used.
- **The menu belongs to its page.** A reload or a server switch keeps the same
  `webContents`, so a main-frame navigation disables and closes the menu. A
  choice made after the window is gone does nothing.
- **Undo and Redo in rich editors.** The documentation editor keeps its own
  history and cancels Chromium's, so `editFlags` is wrong there. Both stay
  enabled where the field is not a form control; Chromium still delivers them
  to the editor.

## Risks / Trade-offs

- [A page field that already draws a menu could show two] → Electron raises no
  event for a cancelled `contextmenu`. An E2E case right-clicks a terminal and
  expects only its own menu.
- [CI cannot reach Google's dictionary host] → the E2E serves a tiny
  dictionary from loopback.
- [On Linux a word added in one server's window may still be marked in
  another's] → accepted. Sharing words would cross the session boundary.

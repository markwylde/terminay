## Context

ADR 0156 measures the app against 62 written rules. `design-epic-review-fixes` walked the whole epic and left a list under "Left for the owner": places where an older spec, a product catalogue or a missing part stood between the app and a rule. The owner's direction is that the rules win over older specs, that phone and desktop agree, and that the result has to look right and not only pass.

## Goals / Non-Goals

**Goals:** every item on that list closed in one pull request: the shared status word on Workflows, sentence case through the command and settings catalogues, ellipses that mean what rule 27 says, one Delete label for a recording, words on pane actions, package parts in place of the last hand-made controls, tokens in three stylesheets, Bots and the forge scopes on a phone.

**Non-Goals:** turning Settings into a Home tab or a routed page on a wide window (rule 56 asks for a window inside Terminay from 600px); rule 51's project tabs; the status bar's More button and the Folders column's 8px edge, both left by decision; renaming ids, status values, data attributes or stored settings; sweeping prose in specs that mention a feature's name without pinning a label.

## Decisions

- **Working is a word, not a state.** A step's status value stays `running` in the protocol, MCP, data attributes and tests that read them. Only what a person reads changes: the filter and its phone token, the tone word, "N working" in group heads and the progress line, and the step word in the station detail.
- **No exception for a native menu.** Rule 46 says labels use sentence case and the guide's list of exceptions has no entry for the operating system's menus, so the items Terminay sets in the application menu, the browser client's menu bar, context menus and native confirmation dialogs are sentence case. Items the operating system supplies through a role keep its wording. Product and place names keep their capitals: Terminay, Git, MCP, AI, Claude Code, Pixel, Home, Settings, and key names.
- **The catalogue changes once.** Command titles live in one catalogue read by the menu, the Command bar, shortcuts and MCP descriptions, so the change is made there and in the tests that read it. Command ids, shortcut ids and MCP permission group ids do not change, so nothing stored is migrated.
- **An ellipsis marks a question.** A menu item gets "…" when choosing it opens a name prompt, a dialog or a confirmation, and loses it when it only opens a place. "Move to folder" and "Move to project" open a submenu and stay bare; the phone switcher's "Move to folder…" heading is pinned by its own requirement and is left.
- **"Delete" for a recording's row.** Both layouts remove the recording at once and offer Undo (ADR 0158), so neither asks, and the row's menu says the verb alone. The replay's own menu already switches between "Delete" and "Delete…" by whether a toast host is on screen.
- **Words in a pane header, or one More menu.** Rule 35 allows five bare icons, and Reload, Stop, Refresh and Show all are not among them. A pane with one action at a time (Files, Documentation) shows it as a short word at the header's own dense height, with the longer spoken name ("Reload explorer"). The Git tab's panes have two, and two words leave no room for "Pull requests" at the sidebar's default width, so they sit in one More menu, which is one of the five.
- **A macro's preview reads its steps.** A macro read from a server carries steps and no template; the dialog's preview derives the text from the steps instead of failing.
- **`Choice bare`.** A choice inside a sentence ("Then: Press [Enter]") or a product row (a step's icon) has no room for a label line. `bare` draws only the box and speaks the label; `bare="mark"` shows the option's mark without its words. It opens the same menu, sheet or search list as any `Choice`.
- **The macro parameter dialog is one `Form card`.** Text, number and multi-line inputs are `Field`, a select is `Choice`, a checkbox is `SwitchRow`. A required input left empty is said under its field and takes focus (rules 34 and 43); the banner above the dialog is gone.
- **The folder delete dialog's radios are one `Choice`** with the same two options and the same default; the note about running processes is the choice's help.
- **Bots follow the page at 600px.** The rail, the file preview and the thread measured the window at 860px. They now measure the bot tab's `Page` and use the package's 600px breakpoint: under it Sessions and Memories show one level at a time with the way back in the bot header's second row, a file preview takes the list's place, and the Files table folds by a container query on its own pane at 560px. The table stays hand-made because its cells hold a rename form and a menu, which the package `Table` does not take.
- **Compact section tabs fold.** `CompactSectionPage` measures a hidden copy of its tabs; when they do not fit one line it shows one `Choice` instead, as `FilterStrip` does. This is in the shared page, so every compact section gets it.
- **The edge drawer keeps its layer.** It was `z-index: 4000`: above the workspace, below in-page windows and the package's overlays. It is now written against the overlay token with the same result; moving it onto the overlay layer would put it above windows opened from it.
- **Only two things are management windows.** The spec names Settings, Macros, Recordings and Remote Control, but Macros and Remote Control are Settings categories and Recordings is a Home section; the windows that exist are Settings and the Performance log. The frame already tells them apart from dialogs by `resizable`, so that is what decides modality: a resizable window is not modal, a content-sized dialog is.
- **A non-modal window (ADR-0159).** It has no backdrop, its layer lets the pointer through outside the frame, it does not trap Tab, and it does not set `aria-modal`. Escape closes only a dialog on top. Focusing or pressing a window raises it above other windows and never above a dialog. The host keeps one window per kind and a `front` counter: asking for an open kind raises and focuses it. On close, focus goes to the element the user last used outside the frame, or to the opener.
- **On a compact workspace it is a page.** Under the compact breakpoint a management window fills the viewport, traps focus like a page, shows Back at the start of its header and no Close.
- **The frame uses tokens, read in the dark.** The frame's colours, radii, shadow and durations are the package's. The workspace under a dialog has no light theme, so a dialog and what it holds read the dark values; a management window's title bar does too, while its content follows the theme as before.
- **Windows have their own layer.** `--tds-z-window` sits below the package's overlays, so a menu or sheet opened from a window draws above it.
- **No security or architecture boundary is crossed.** The changes are in the renderer, the package, and label text in Electron's menu and the server's messages. Electron stays privileged; project, window and terminal-session boundaries are untouched.

## Risks / Trade-offs

- Anyone who scripts against menu titles or MCP permission group names by their text sees new text. Ids are unchanged.
- About sixty requirements in other capabilities mention "the Command Bar", "Remote Control" and similar names in prose without pinning a label; they are not rewritten here.
- Between 600 and 860px of page width the bots rail, preview and thread now sit beside the content at their minimum widths instead of stacking.
- The shell profile editor keeps three `tds-input` fields in its argument and environment rows, because no part gives an input with Remove on its line, and keeps its own dialog frame.
- The browser-connected host's change is covered by the frame's harness (`e2e/in-page-windows.spec.ts`) and source-level tests; no end-to-end test drives Settings as a window in a real browser-connected workspace.
- The compact breakpoint for windows is the workspace's 640px, not the package's 600px, so between the two a management window is a page.
- On a phone the Settings page shows the frame's Back row above the category's own way back.
- Tests that read the old labels were updated with the labels; none was loosened.

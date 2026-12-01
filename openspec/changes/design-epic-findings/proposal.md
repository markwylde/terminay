## Why

The review of the design-system epic (`design-epic-review-fixes`) fixed what it could without a product decision and left a list for the owner: rule breaks that older specs required, or that needed a call. The owner has made the call: the 62 rules win over older specs. This change closes that list.

## What Changes

- **Workflows say Working (rule 39).** The Workflows filter, status word, group counts, progress line and step word say "Working" where they said "Running". Step status values and data attributes are unchanged.
- **Sentence case everywhere (rule 46).** Command titles, the application menu's own items (native and in the browser), close and diagnostics dialogs, Settings section and field labels, MCP permission groups and policies, and the place names "Pull requests" and "What's new" are sentence case. The rules list no exception for a native menu; items the operating system supplies are left to it.
- **An ellipsis only when the action asks first (rule 27).** "New file…", "New folder…", "Rename…", "Delete…" and the folder menu's rename and delete items carry one; "Settings", "Import & export" and "Check for updates" lose theirs.
- **One label for deleting a recording.** A recording's row says "Delete" on a phone and on a wide window.
- **Pane actions have words (rule 35).** The Files and Documentation panes' Reload and Documentation's Stop are words, not bare icons. The Git tab's panes hold Refresh and Show all on Home in one More menu, because two words do not fit beside a pane's title.
- **No hand-made controls where a part exists (rule 28).** The three native selects, the folder delete dialog's radios and the macro parameter dialog's fields are `Choice`, `Field` and `SwitchRow` in a `Form card`. `Choice` gains a `bare` form for a choice inside a sentence or a row.
- **A macro's missing input is said under its field (rules 34, 43)** and takes focus, instead of a banner above the dialog.
- **Tokens, not raw values.** The pairing dialog, the Edit Tab window and the compact edge drawer use the package's colours, sizes, durations and layers.
- **Bots on a narrow page (rules 10, 12, 62).** Under 600px of the page, Sessions and Memories show their list and then one item, with a way back in the bot's header; the Files list folds each row to a name over its details; a preview takes the list's place. The rail, the preview and the thread follow the page's width at 600px, not the window's at 860px.
- **Scopes never scroll sideways (rules 13, 38).** On a phone the pull request and issue scopes, and every compact section's tabs, fold into one choice when they do not fit.
- **Management windows are not modal (rule 56).** Settings and the Performance log, where they open as windows inside Terminay, no longer dim or block the page behind them: the page stays usable, Escape never closes them, one of each kind is open at a time, asking for an open one brings it forward, and closing returns focus to where the user was. On a compact workspace each is a full page with Back. Dialogs (About, Pair device, Edit tab, confirmations) stay modal. ADR-0159 supersedes ADR-0053's second decision.

## Capabilities

### New Capabilities

### Modified Capabilities
- `workspace-dashboard`: Workflows wording (Working), and the Home sections "Pull requests" and "What's new".
- `settings-shortcuts-and-desktop-integration`: command and menu titles in sentence case; ellipses.
- `connections-and-client-hosts`: menu and dialog titles in sentence case.
- `mcp-permissions`: permission group and policy names in sentence case.
- `terminal-workspace`: tab menu and dialog titles in sentence case.
- `workspace-and-project-tabs`: close confirmation and phone switcher wording.
- `pull-requests-and-issues`: section names; scopes stay on one line on a phone.
- `recording`: recording control titles; one Delete label.
- `remote-access`, `local-desktop-diagnostics`, `dictation`, `documentation-sidebar-and-editor`, `git-worktrees-and-quick-push`, `server-import-export`, `shell-profiles-and-terminal-launch`, `workspace-status-bar`: titles in sentence case, and ellipses where an item asks first.
- `in-page-windows`: management windows leave the page usable; only dialogs are modal; one window of each kind; a page with one header under 600px; the requirements name Settings and the Performance log, the windows that exist; the shell profile editor is a dialog in the shared frame.
- `terminay-bots`: narrow-page behaviour of the rail, side panes, Sessions, Memories and Files.

## Impact

- `packages/design-system`: `Choice` (`bare`), its styles, kitchen-sink entry and test.
- `src/`: command and settings catalogues, menus, Workflows, forge, Recordings, the sidebar panes, the macro launcher, the folder delete dialog, Settings › Macros and Workflows, Bots, compact section pages, three stylesheets.
- `electron/`, `apps/terminay-server`, `packages/server-core`, `packages/protocol`: label and message text only. MCP permission group ids, command ids and stored values are unchanged.
- `src/shared/inPageWindow/` and `src/web/ConnectedWebRendererWorkspace.tsx`: the window frame, its stack, and the browser-connected host, which now holds several management windows beside one dialog. The package gains the `--tds-z-window` layer token.
- `e2e/` and `scripts/`: tests that read the changed labels and structure; new tests for the macro parameter dialog, the folded scopes and the narrow bot panes.
- `openspec/changes/add-workflow-titles`: its `workspace-dashboard` delta says Working, so archiving it does not bring "Running" back.

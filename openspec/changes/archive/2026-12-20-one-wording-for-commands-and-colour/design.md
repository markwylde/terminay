## Context

Command names are written twice: in `appCommandMetadata` (`src/keyboardShortcuts.ts`), which Shortcuts lists, and in two Command bar lists in `src/App.tsx`, one for a project and one for Home. The menus in `electron/main.ts` and `ConnectedWebRendererWorkspace.tsx` hold their own labels. Nothing checks that they agree.

`show-dashboard` has two meanings. The Home Command bar runs `openHomeSection('tabs')`. The shortcut, the menus and the project Command bar run `selectHome()`, which shows Home with its last page in front.

## Goals / Non-Goals

**Goals:**
- One spelling, one naming pattern, and a name that matches where the command goes by every route.
- A test that fails when a new string breaks any of these.

**Non-Goals:**
- Renaming command ids, setting keys, CSS names, protocol fields or MCP parameters.
- Renaming commands that act rather than open a page, such as **New project** or **Open command bar**.
- Merging the lists of command names, or adding commands to a list that lacks them.
- The default Ctrl+0 of **Show tabs**, which Reset zoom also has in the Desktop menu.

## Decisions

- **"colour".** The design-system rules, the specs and the docs use it 259 times against 4. The interface follows.
- **"Show" and the page's name, not the bare name.** The Command bar also lists places, and Tabs, Workflows and Recordings are places. A command called "Tabs" would look the same as the place "Tabs". "Show" also says what pressing the shortcut does. The page's name is lower case after "Show", as labels use sentence case.
- **Menus keep the platform's nouns.** **Settings**, **Import & export** and Help's **Performance log** stay bare, as desktop menus write them. The View menu's entry is a command, so it is **Show tabs**.
- **`show-dashboard` always opens the Tabs page.** A command called Show tabs that shows Bots would be wrong. Both `selectHome` routes now call `openHomeSection('tabs')`, which brings an open Tabs tab to the front instead of adding one. The Home button still returns to the last page.
- **The id stays `show-dashboard`.** It is the key of a stored shortcut and part of the host protocol. Renaming it would drop people's bindings.
- **Both spellings and the old name stay searchable.** Search words are not shown, so "color" and "dashboard" still find their commands. Settings search matches the visible words, so it treats the two spellings as one in both the query and the text.
- **The browser menu names the command.** It faked the default key press, against "In-page menu commands do not depend on a binding".
- **The check reads the source.** The naming check takes each Command bar item's command from its own shortcut lookup, so a new item is checked without being listed. A unit test parses every product file and looks at written text, so a new "color" fails wherever it is. Code, CSS, emoji font names and the MCP parameter `color` are not interface text.

No security or architectural boundary is crossed.

## Risks / Trade-offs

- [People who press Ctrl+0 to return to the last Home page now get Tabs] → That is what the command says it does. The Home button keeps the old behaviour.
- [The colour check misreads code as text] → It skips anything with code punctuation, and names its few exceptions.

## Context

Both surfaces already draw a phone index from the design system: `SidebarPage` and the bot tab's Configure show their places as rows when the shown place is `null`. The index is simply not where they start.

- `SharedSettingsRouteBody` keeps a narrow `stage` (`sidebar` | `list` | `detail`) in its own state, starting at `detail`, so a phone opens on the active category (the first one, or the last left).
- `SettingsWindow` returns that body through different parents per category (`MacrosCategory`, `WorkflowsCategory`, `ExtensionSettingsSection`, the remote-access renderer, or directly). Moving between them remounts the body and resets its state.
- `SidebarPage` shows `instead` (search results, Connecting, Server unavailable) on a phone only when `place` is not `null`, so those pages are invisible from the index.
- `BotTab` keeps `index` (rows showing under 600px) and starts it `false`; the menu's Configure calls `setMode('configure')` without touching it, so Profile shows. The bot-focus subscription opens Sessions without clearing `index`.

Renderer-only. No host, server, protocol, project/window or terminal-session boundary is crossed.

## Goals / Non-Goals

**Goals:**
- A phone lands on the list of places when the surface is opened without naming a place.
- A deep link (section, item, URL `?section=`, a Configure link from Chat, a session focus) still lands on what it names.
- Search and stand-alone pages stay reachable from the phone index.

**Non-Goals:**
- Wide layouts, which already show the list beside the first place.
- Re-sending a request identical to the last one while Settings is open: `SettingsWindow` already ignores it, for categories as well.

## Decisions

1. **The narrow stage can be held by the caller.** `SharedSettingsRouteBody` takes optional `stage` and `onStageChange`. Without them it keeps its own state, starting at `detail` as before, so a caller that draws one page (the test fixtures, a page opened at its subject) is unchanged. `SettingsWindow` holds the stage so it survives the body remounting between category pages: it starts at `detail` when an item was asked for, `list` when only a category was (the shell moves on to `detail` for a category without a list), and `sidebar` otherwise; a later request does the same; choosing a place on the rail sets `sidebar`; opening an item from search results sets `detail`.
   *Alternative:* a request key read at mount. Rejected: the body remounts on every move between collection and plain categories, so mount-time state is lost.
2. **The phone index shows search results under the field.** When the stage is `sidebar`, the page is narrow, the query is not empty and the page stands alone, the shell renders the results after the search field in the index pane and passes no place rows. The search field stays at the same tree position (always wrapped the same way), so it keeps focus. A collection category draws the shell through its own parent, so switching to the search page from one would remount the shell and lose keystrokes; while the phone shows its categories no category is drawn, so `SettingsWindow` draws every category's shell from its one plain position there. The settings preview is left out of results shown at the index.
   *Alternative:* move to the results pane. Rejected: the search field lives in the index pane, so the first keystroke would hide the field and lose focus.
3. **A stand-alone page with no categories is shown instead of an empty index.** When there are no places (connecting, server unavailable), the shell passes the active category as the place so `instead` shows.
4. **Bot: Configure from the menu sets `index`.** The bot's settings menu, which only a narrow tab shows, sets `index` when moving from Chat to Configure; the wide Chat/Configure buttons do not, so a wide tab that narrows keeps the place it shows. A new bot opened in Configure keeps opening on Profile, where it is set up. `openTab` (Chat's Configure links, memory index) clears it, and the bot-focus handler clears it when it opens Sessions. `showIndex` is already `!wide && index`.

## Risks / Trade-offs

- [Fixtures and tests that draw the shell alone at 390px] → The uncontrolled shell keeps starting on its open category, so they are unchanged; only `SettingsWindow` opts in to the list-first start.
- [The 560px macro deep link] → `Narrow window and widening again` keeps covering it.

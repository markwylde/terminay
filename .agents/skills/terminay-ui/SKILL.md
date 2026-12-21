---
name: terminay-ui
description: Terminay's UI rules and shared components. Use before writing or changing any screen, control, style or user-facing wording in src/ or packages/design-system, and when reviewing a UI change.
---

# Terminay UI

Every screen is built from `@terminay/design-system` and follows 65 written rules. Read the chapter that covers what you are changing before you write anything. The rules are the source; this file only says where to look.

## The rules

| Chapter | Read it when you touch |
|---|---|
| `packages/design-system/rules/1-layout.md` (1-19) | edges, rows, headers, tabs, fields, buttons |
| `packages/design-system/rules/2-wide-windows.md` (20-26) | anything from 600px: filling the pane, sidebars, columns, hover, focus |
| `packages/design-system/rules/3-controls-and-overlays.md` (27-38) | menus, choices, dialogs, saving, search, icons |
| `packages/design-system/rules/4-states-and-words.md` (39-47) | status, loading, empty, errors, offline, sizes, times, verbs |
| `packages/design-system/rules/5-terminals-and-workspace.md` (48-57) | terminals, workspace tabs, trees, splits, status bar, windows |
| `packages/design-system/rules/6-long-content.md` (58-64) | code, logs, chat, diffs, tables, and rule 64 before adding any search |
| `packages/design-system/rules/7-notifications.md` (65) | anything that notifies, its category, or a list of notifications |

Each rule has a **Do**, a **Don't** and what checks it. `npm run design-system` opens the kitchen sink: every component in every state at any width, and the rules drawn as pictures.

## Reach for a component first

| You need | Use | Never |
|---|---|---|
| A screen | `Page`, `PageHeader` | padding on the screen itself |
| A place to start: a new project, Home with no tabs, an empty folder | `Launch`, its starts as `Row`s in a `Form card`, a shortcut as `Shortcut` | tiles, or a filled button for a start |
| A bot, person or project with places | `EntityPage` | a second tab bar, or a header that scrolls away |
| More places than fit as tabs | `SidebarPage` | scrolling or wrapping tabs |
| A list with detail | `ListDetail` | your own panes, or a third pane |
| A list | `Section`, `Row`, `ColumnHeads`, in a `Form card` when the group has a name | a card for each row, or a table |
| Things known by sight (bots, Home widgets, workflows) | tiles in a grid, drawn with the tokens; List only as a view the reader picks | opening them as rows |
| Tiles of mixed sizes, and the buttons in one | `TileGrid`, `TileActions` | a grid with holes, or one button alone under a full line |
| A collection page (Tabs, Bots, Workflows, Pull requests, Issues) | `CollectionBar` with `Search`, `ViewSwitch`, quick filters, menus and `DisplayMenu`; `GroupHead`, `CardGrid`, `CollectionCard` | a toolbar of the page's own |
| Folders, files, agents | `TreeRow` | your own indent |
| A setting | `SwitchRow`, `Choice`, `Field` inside `Form card`, one card per named `Section` | a native `select`, or label, control and help stacked by hand |
| An action | `Button`, `IconButton` | a styled `button` |
| More actions | `MenuButton`, `ContextMenu` with `useContextMenu` | a floating card, or a menu placed at the click point of a button |
| A panel a button opens (a card, a list, a form) | `Popup` with `anchor` (and `kind="panel"`): it bleeds into the button | a panel placed under the button by hand, a gap, or a caret or arrow pointing at the button |
| A question | `Confirm` or `useConfirm` | `window.confirm`, or asking when Undo would do |
| A dialog's buttons | `DialogActions`: any others, the way back, then the verb last | `Actions` in a dialog, or the verb first |
| Something that happened | `useToast` | a toast for an error |
| A notification in a list | `NotificationRow`, with the category it was raised with | a row, icon or height of your own |
| A status | `Status`, `StatusDot` | a colour of your own, or a word outside the eight |
| A page's notice, under its header | `Banner`; with `onPress` when it opens something, and `onDismiss` when it can go | a `Row` or a strip of your own |
| Loading, empty, error | `Placeholder`, `EmptyState`, `Banner` | a centred paragraph |
| Search, filters | `Search`, `FilterStrip` | filters that look like tabs |
| A size or time | `formatSize`, `formatAgo`, `formatWhen`, `formatDuration`, `formatFull` | formatting it yourself |
| Code, logs, changes, tables, chat | `Code`, `Log`, `Diff`, `Table`, `Message`, `Composer` | a page that scrolls sideways |

A piece used in one place may stay where it is. A piece used in two belongs in the package, with a kitchen sink entry.

## Hard lines

- No raw colour, spacing, radius, font size, breakpoint or z-index in product CSS. Use `--tds-*` tokens.
- Layers, bottom to top: `--tds-z-header` (a sticky header), `--tds-z-drawer` (a phone's edge drawer), `--tds-z-window` (in-page windows), `--tds-z-overlay` (menus, sheets, dialogs). No arithmetic on a layer token except a window's place in its own stack.
- Nothing caps a width. Content fills its pane (rule 20). Never write `max-width`; CI fails on it.
- Layout follows the width of the `Page`, never the window. Size follows the pointer, never the width.
- The left edge is 16px under 600px and 24px from it. Labels beside a mark start 28px later. Nothing else chooses an inset.
- A card takes its pane's width and a header's actions end on the pane's edge. On a phone a band reaches both edges; nothing is inset on one side only.
- A side pane beside a terminal uses the 16px edge and keeps its dense rows. Every screen follows the chosen appearance (Dark, Light, System) through tokens, with one page colour at every width; never hold a screen dark.
- Only Back, Close, Add, Search and More may be a bare icon, and a sidebar's toggle (`SidebarToggle`) beside the column it shows.
- Escape never means Back and never closes a window.
- Nothing covers a live terminal prompt, resizes a terminal or takes its focus. The one exception: an agent asking permission in its own terminal is a row at the bottom of its pane, under the output.
- The exceptions are listed once, at the end of the visual guide (`packages/design-system/kitchen-sink/public/guide.html`). Do not add one without the user's say.

## Checking your work

- `npx turbo run test:ci --filter=@terminay/design-system` for formatters, rules and coverage of the kitchen sink.
- `npm run test:e2e -- e2e/design-system.spec.ts` measures every part's left edge from 320 to 1440px, for touch and mouse.
- `npm run check:ui` counts native selects, browser dialogs, raw colours, window breakpoints and raw layers in `src/`. A count may fall, never rise; record a fall with `npm run check:ui -- --update`.
- Every pull request gets a "Review UI against the rules" review: Claude opens the screens the change touches in the built app and checks them, and its changed lines, against these rules. Fix what it marks "Must fix".
- Look at it at 390px with touch and at 960px with a mouse before you call it done.

## Context

The tab strip's **+** and chevron are plain DOM buttons that `useTerminalDockviewWindowController` adds to each dockview header, outside React. A window-level pointer listener routes a chevron press (and a right-click on **+**, and the tab context menu's event) to `openProfileChooser`, which renders a dialog in `App.tsx`. The package's `Popup` already accepts any element as its `anchor` and marks that element with `data-joined`, so it can grow out of a button React did not draw. `MenuButton` keeps its menu private.

## Goals / Non-Goals

**Goals:** the profile menu is one shape with the chevron; every route to it opens the same menu; the terminal opens in the group whose chevron the menu grew from; no internal id reaches the screen; a long list searches.

**Non-Goals:** changing which profiles are listed, how they launch, or the catalogue protocol; redesigning the Shell settings page.

## Decisions

- **Export `Menu` from the package.** `Menu` takes `open`, `onClose`, `anchor`, `label`, `items`, `width` and `onJoin`, and is what `MenuButton` renders, so `MenuButton` keeps setting `data-open` from `onJoin`. `MenuItem` gains `mark?: ReactNode` (drawn in the icon slot, as `Option.mark` is) for a profile's own icon, and `group?: string`. The profile menu passes a ref to the chevron. Rejected: rendering a React `MenuButton` into the dockview header with a portal, which would put a React root per header into code that dockview rebuilds.
- **A long menu searches.** A `Menu` of more than seven items starts with a search field and shows its items' group headings, at the same threshold as `Choice`. Typing matches anywhere in an item's label, detail or group, ignoring case. The keys follow `Choice`'s list: ArrowDown leaves the field for the first item, ArrowUp on the first item returns to it, Enter in the field picks the first usable match, Escape clears typed text before it closes, and an input method's keys stay its own. No match shows "Nothing matches.", as `Choice` does. A menu of seven or fewer items is unchanged.
- **The menu opens from a group's chevron.** `openProfileChooser(from?)` takes the element that asked: the chevron, the **+** that was right-clicked, or the tab whose context menu was used. The group is the dockview group containing it, else the active group (the Command Bar gives no element). The anchor is that group's chevron, looked up inside that group's element, never the whole document, since several project workspaces stay mounted. The chosen profile opens in that group (`addTerminal({ profileId, groupId })`).
- **No chevron: a menu at the top of the workspace.** A project with no panel group, showing its empty-folder start, has no chevron. Then the menu opens at a point, centred at the top of the workspace, as a right-click menu does. Under 600px it is the same titled sheet either way.
- **Under 600px there is no tab strip.** The compact workspace shows no dockview header, so the Command Bar is the way in, and the popup opens as its titled sheet whatever its anchor.
- **The chosen group is made active first.** The server places a new terminal beside the active panel (`addTerminal` passes no group to it), so choosing a profile activates the chevron's group's panel before creating.
- **The workspace is dark.** The menu is wrapped in `Dark`, as the server `+` popup is, so on a light system it and the joined chevron stay dark with the workspace (rule 2). Settings › Shell follows the system.
- **Focus.** `Popup` focuses the first item on open and gives focus back to what had it. Opened from the Command Bar, that element is gone by the time the catalogue arrives; then the menu's close focuses the active terminal, as the dialog did.
- **Only the latest request counts.** Each open asks for the catalogue; a response that arrives after the menu was dismissed, reopened, or its project put behind another is dropped. A project put behind another closes its menu.
- **The anchor can go.** If dockview rebuilds the header while the menu is open, the menu closes (the caller checks `isConnected` on layout change) rather than jumping.
- **Source words live in one renderer module.** `shellProfileSourceLabel(source: string)` in `src/components/shellProfileSource.ts` returns plain words or nothing, and nothing for an id it does not know, so no raw id is ever echoed. The renderer's catalogue types carry `source` as a string; nothing is imported from `server-core`.
  - account → "Your account's shell"; environment → "From your SHELL setting"; etc-shells → "Found in /etc/shells"; fallback, powershell, comspec and git-bash → "Found in a standard location"; wsl → "Windows Subsystem for Linux"; migrated → "From your earlier shell settings".
  - system and custom → nothing: the System default section and the Custom profiles section already say it.
  The settings row's facts and the menu both use it. Settings search matches the words as well as the id.
- **Coverage tags at archive.** `scripts/spec-coverage.mjs` reads only `openspec/specs/`, and this repository folds deltas in the archive pull request. The new tests name the requirements they verify in a plain comment, which becomes a `@covers` line in the archive pull request, as earlier changes did.

No architectural or security boundary is crossed: the change is renderer-only, and the menu launches through the same `addTerminal` with a server-resolved profile id as before.

## Risks / Trade-offs

- [Search in `Menu` changes a long `MenuButton` menu elsewhere] → only menus over seven items change, and that is what rule 29 asks for.
- [`scripts/probe-windows-desktop.mjs` drives the dialog by class] → it is moved to the menu in this change.

## Review follow-ups

- A chevron hidden with its tab strip (compact chrome runs to a 640px strip, while the popup is a sheet only under a 600px window) has no box, so it counts as no chevron and the menu opens at the top of the workspace.
- `Popup` follows its anchor each frame while open, so a tab renamed beside the chevron does not leave the menu behind.
- With a search field, the field keeps focus; Enter picks the first usable item as drawn (deleting items last); a popped-out window keeps its own focus when the menu closes; a project put behind another closes its menu.

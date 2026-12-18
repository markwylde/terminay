## Why

The down chevron beside **+** in a project's tab strip opens a centred dialog that dims the window. A down chevron means "opens choices" (rule 8), and those choices should grow out of the chevron as one shape (rules 18 and 27). The dialog's rows also show internal values: "System default" under "System default", and "Discovered · account" or "Discovered · etc-shells". Settings › Local › Shell shows the same ids in its profile rows: "system · Available · Server default", "account · Available", "etc-shells · Available" (#1326).

## What Changes

- The chevron opens a menu joined to it, built on the package's popup: one shape from 600px of window, a titled sheet under 600px. Nothing dims the workspace from 600px.
- **New terminal with profile…** from a tab's context menu, a right-click on **+**, or the Command Bar opens the same menu from the chevron of that tab's group or the active group, and the terminal opens in that group. The menu stays dark with the workspace.
- Each row is the profile's name. Its detail line says where a discovered profile came from in plain words ("Your account's shell", "Found in /etc/shells"); System default and custom profiles have no detail line.
- With more than seven profiles the menu has a search field and group headings (rule 29).
- Settings › Local › Shell words the source the same way, and leaves it out where the section heading already says it.
- The design system exports `Menu`, the menu `MenuButton` opens, for a button the package did not draw. A menu of more than seven items searches, with group headings.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shell-profiles-and-terminal-launch`: the profile menu is joined to its chevron; profile sources are worded for people; the profile manager words sources in plain words.
- `design-system`: a menu can grow out of any button, and a long menu searches.

## Impact

- `packages/design-system/src/menus.tsx` (`Menu`, search and groups), its kitchen sink entry and unit tests.
- `src/App.tsx` (the chooser becomes a `Menu`), `src/workspace/useTerminalDockviewWindowController.ts` (passes the pressed chevron), `src/components/ShellProfilesSettings.tsx`, a new `src/components/shellProfileSource.ts`, `src/settings.css` (the dialog's rules go).
- E2E: `e2e/shell-profiles.spec.ts`, `e2e/design-system.spec.ts`, `e2e/home-tabs.spec.ts`; `scripts/probe-windows-desktop.mjs` drives the menu.
- No protocol, server or privileged code changes.

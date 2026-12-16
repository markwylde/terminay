## Why

Most menus and popovers that open from a button float a few pixels away from it, and the header ones (notifications, connections, desktop) draw a caret pointing back at the button (#805). Only the menus built on the design system's shared popup, such as a bot trigger row's ⋯ menu, open joined to their button as one shape, which is what design rule 27 asks for. The result is two looks for one idea, and the detached card does not read as belonging to the pressed button.

Underneath, those menus each place themselves: a CSS offset (`top: calc(100% + 3px)`), a measured gap (`MENU_GAP = 6`), or the click point fed to the old point menu. None of them use the shared popup's `anchor`, so none can join.

## What Changes

- Every menu, popover or dropdown opened from a button is drawn by the design system's popup anchored to that button. From 600px it opens flush against the button and shares its edge and outline. Under 600px it opens as the titled sheet, as the shared menus already do.
- No button-anchored menu or popover draws a caret, arrow or pointer at its button. The header caret (`.terminal-activity-status--open::after` and `.remote-access-status--open::after`) is deleted.
- The four cases in the issue are converted: the Desktop popover from the top-bar monitor button, the connection menu, the workflow panel's ⋯ menu, and a folder row's ⋯ menu. The audit's other cases are converted too: the notifications bell, the desktop ⋯ menu, the project switcher, a terminal tab's macro queue, the browser menu bar, the folders column's Tabs ⋯ menu, a bot file row's ⋯ menu and the + new-project server chooser. The recordings zoom field is a type-to-filter field rather than a button, so it is not built on the popup, but its preset list is joined flush to the field.
- Right-click and long-press menus still open at the pointer, since they have no button. A menu opened from inside an open popover stacks on it.
- A popover that holds a card or list keeps Tab inside it, and lets window shortcut chords through.
- Panels that were always dark (header popovers, workflow menu, macro queue) stay dark.
- Design rule 27, the visual guide and the `terminay-ui` skill say outright that a button-anchored menu or popover bleeds into its button and never uses a caret or arrow. A rules test fails when a stylesheet adds a caret pseudo-element, and the E2E bleed check asserts every converted panel is joined to its button.
- An E2E spec checks each converted menu for no gap, a shared side, square joined corners and no caret.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: "Menus and choices are one shape with their button" and "The popup is a shared part" now cover every popover a button opens, not only menus and choices. New requirements forbid a caret or detached panel, let a popup stack when opened from inside one, keep Tab inside a panel, and make the rules and checks enforce it.

## Impact

- Renderer only (`src/`, `packages/design-system/`). No server, protocol, Electron main-process or persistence change.
- Components: `TerminalActivityOverview`, `RemoteAccessConnectionMenu`, `ServerDesktopViews`/`ServerDesktopSurfaces`, `WorkflowOptionsMenu`, `FoldersTree`/`FoldersColumn`/`FolderMenu`/`useFolderMenuController`, `ProjectSwitcherMenu`, `TerminalTab` macro popover, `ConnectedWebRendererWorkspace` menu bar, `BotFilesView`, the new-project chooser in `App.tsx`, and `RecordingsWindow` `ZoomChoice`. Their bespoke placement, outside-click and Escape code is replaced by the popup's.
- CSS: header caret and pop-in keyframes in `src/App.css`; offset rules in `serverDesktop.css`, `WorkflowPanel.css`, `connectedRendererWorkspace.css`, `recordings.css` and `App.css`.
- Docs and tests: `packages/design-system/rules/3-controls-and-overlays.md`, `kitchen-sink/public/guide.html`, the `terminay-ui` skill (both copies), `packages/design-system/test/rules.test.mjs`, `e2e/button-menus-bleed.spec.ts` and `e2e/server-desktop.spec.ts`. Existing E2E specs that locate these menus by their old class names are updated.

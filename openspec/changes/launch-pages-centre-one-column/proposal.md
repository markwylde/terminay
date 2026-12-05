## Why

Issue #808. Three pages a person lands on before anything is open got clunky in the design-system redesign:

- **A new project's start chooser.** Two tiles sit capped at 320px each on the left, and the Recent projects card under them runs the full width of the window. In a wide window each folder's Forget is 2,000px from its name, the two halves of the page have different right edges, and nothing tells the eye where to start.
- **Home with every tab closed.** "Nothing open in Home" lists the sections as rows across the whole pane, with each chevron a window away from its name. It reads as an unfinished list, not as a place to start.
- **An empty folder.** The folder's name, a sentence and a bright blue New terminal button with a dark key chip sit in the top-left corner of a terminal-sized void. No other start page has a filled blue button, and the chip is a one-off.

markwylde asked for these to be "a bit more centered like VS Code", and said a width cap may be right here even though arbitrary caps are not. VS Code's welcome page and Zed's launchpad both put a short list of starts, each with its icon and shortcut, and then the recent projects in one centred column.

## What Changes

- A new shared part, `Launch`, draws a launch page: one column, at most rule 20's 640px measure, centred in its pane from 600px and on the phone edge below it. The column holds a heading, then cards: what the page says sits on its card, and its starts are rows in that card. Shortcuts in those rows use a new shared `Shortcut`. `Row` gains `pressRef` and `disabled` so a start can take focus and wait while a choice is committed.
- The **start chooser** becomes a launch page. "Open a folder" and "Home directory" become rows with their icons and a second line, in a Start card, and Recent projects is a card in the same column, so every row's Forget sits within 640px of its name.
- **Home with no tabs** becomes a launch page: heading Home, a card saying nothing is open, the sections as rows, and Search with its shortcut.
- **An empty folder** becomes a launch page: the folder's name, and a card saying "No terminals are open in this folder." with New terminal as a row with its shortcut (and, for a linked folder, the path it starts in), drawn the same as every other start. The lone blue button and its one-off key chip go.
- Rules 1, 3, 16, 20 and 41 gain the launch page, the `terminay-ui` skill points to `Launch`, and the visual guide's exceptions table lists "A launch page centres one 640px column" with markwylde's say from #808.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: "One left edge at every width" measures a launch page from its column; a launch page centres one column at the 640px measure; a launch page's starts are rows, with shortcuts drawn by a shared part.
- `project-start-chooser`: "The start chooser is a page with a card of recent projects" becomes a launch page whose starts are rows in a card and whose recent projects share the column.
- `project-folders`: "Folder questions and the empty folder use shared parts" offers New terminal as a launch row, not a primary button.
- `workspace-dashboard`: "Home with no tabs open" is a launch page.
- `project-start-chooser` is also renamed: "The start chooser is a launch page".

## Impact

- `packages/design-system`: `Launch` and `Shortcut` in `src/page.tsx` and `src/content.tsx`, `Row`'s `pressRef` and `disabled`, styles, kitchen sink entries, rules 1, 3, 16, 20 and 41, `guide.html`, the `terminay-ui` skill.
- `src/workspace/ProjectStartChooser.tsx`, `projectStart.css`, `src/workspace/HomeWorkspace.tsx` (and its CSS), `src/components/folders/EmptyFolderPlaceholder.tsx`, `foldersTree.css`.
- E2E: new `e2e/launch-pages.spec.ts`; existing chooser, Home and folder specs keep their data hooks; `e2e/design-system.spec.ts` and `scripts/project-start-chooser-ui.test.mjs` follow the new markup.
- Presentation only. No server, protocol, Electron main-process or security-boundary change; every start does what it did.

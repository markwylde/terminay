## 1. Reproduce

- [x] 1.1 Add `e2e/launch-pages.spec.ts`: at 1440px it measures the start chooser (its two cards share both edges, its column is centred and within 640px, Forget within 640px of its name, a start is a row), an empty folder (centred column; New terminal drawn as the chooser's starts are) and Home with no tabs (centred column; sections drawn as the starts are), and saves a screenshot of each. A second test checks the chooser at 390px: icon 16px in, nothing scrolls sideways. Verified by running it through `npm run test:e2e -- e2e/launch-pages.spec.ts` on unchanged code and recording its failures.

## 2. Design system

- [x] 2.1 Add `Launch` to `packages/design-system/src/page.tsx`: a `Page` whose content is a `.tds-launch-column` (`data-tds-launch-column`) with an `h2` heading and optional aside; styles in `src/styles.css` with the `--tds-launch-top` token. Verified by the package's typecheck and tests, and the kitchen sink entry in 2.4.
- [x] 2.2 Add `Shortcut` to `src/content.tsx`, drawn as `.tds-shortcut` in tokens. Verified by typecheck and its kitchen sink entry.
- [x] 2.3 `Row` takes `pressRef` (forwarded to its press button) and `disabled` (press button disabled, row dimmed, second line kept). Verified by typecheck and the chooser's focus and busy checks in `scripts/project-start-chooser-ui.test.mjs`.
- [x] 2.4 Kitchen sink entries for `Launch` (a chooser-like column: heading, a card of starts, Recent card) and `Shortcut`; add the entry to `e2e/design-system.spec.ts`'s list and make its `measure()` measure from `.tds-launch-column` where there is one. Verified by the package's "every export has an entry" test and `npm run test:e2e -- e2e/design-system.spec.ts`.
- [x] 2.5 Rules: rule 20 gains the launch page; rule 41 says a launch page's starts are rows on a card; rules 1, 3 and 16 say a launch page's column is its edge and pane. `guide.html` matches: those rules' text, rule 20's caption, the checklist line on the page edge, and the exceptions table row "A launch page centres one 640px column". Add a test in `packages/design-system/test/rules.test.mjs` that the exception is listed. Verified by that test.
- [x] 2.6 Add "A place to start → `Launch`" to both copies of the `terminay-ui` skill. Verified by `rules.test.mjs`'s skill comparison.

## 3. Pages

- [x] 3.1 `ProjectStartChooserView` renders `Launch` headed "Start <project>" with the server's name as its aside, an unnamed card of two rows (`data-terminay-start-action` and the first start's ref on their press buttons, both `disabled` while busy) and the Recent projects card. Remove the tile CSS. Update `scripts/project-start-chooser-ui.test.mjs` to the rows. Verified by that test and `e2e/project-start-chooser.spec.ts`.
- [x] 3.2 `HomeEmptyState` renders `Launch` headed Home with a card: "Nothing is open in Home.", the section rows and the Search row, whose shortcut is a `Shortcut`. Remove `home-empty__key`. Verified by `e2e/home-sidebar.spec.ts`.
- [x] 3.3 `EmptyFolderPlaceholder` renders `Launch` headed with the folder's name, on the terminal surface under the tab strip, with a card: "No terminals are open in this folder." and a New terminal row (`data-terminay-folder-empty-new-terminal` on its press), its shortcut a `Shortcut` and its second line the worktree path for a linked folder. Remove the primary button and `.folder-empty__key`. Verified by `e2e/workspace.spec.ts` and `e2e/linked-folders.spec.ts`.

## 4. Verify

- [x] 4.1 `e2e/launch-pages.spec.ts` passes; its screenshots are attached to the PR beside the failing run's. Verified by `npm run test:e2e`.
- [x] 4.2 `openspec validate --all`, `npm run lint`, `npm run check:ui`, typecheck, the design-system package tests, `scripts/project-start-chooser-ui.test.mjs`, and the E2E specs named above pass. Verified by their output.

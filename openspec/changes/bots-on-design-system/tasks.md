## 1. Design system

- [x] 1.1 `Dark` surface that keeps its menus, sheets and confirmations dark, with a kitchen-sink entry. Verified by `e2e/design-system.spec.ts`.
- [x] 1.2 A count on a tab, a pressed button for a view switch, and a chosen item in a menu, each in the kitchen sink. Verified by `e2e/design-system.spec.ts` and the package tests.
- [x] 1.3 A long text area in a card sits under its label with or without help, and a one-line field with no help goes under its label in a narrow pane. Verified by `e2e/design-system.spec.ts`.

## 2. Bots screens

- [x] 2.1 Bot tab on the shared entity header, tabs and place rows; Environment's views open from rows. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.2 Profile and sign-in as named cards with choices, switches and fields; deleting a bot or a token asks first. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.3 Environment overview, settings, limits, containers, machine gate and Files. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.4 Triggers list and editor, keeping the table above 520px and cards at 520px and under. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.5 Sessions and Memories lists, filters and detail. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.6 Bots section, engine summary, New bot dialog, build banner and build page. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.7 Chat's rail, notes, permission prompt and buttons; chat colours from tokens. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 2.8 `GroupedSelect`, `BotSettingsMenu` and dead bots CSS removed; counts recorded. Verified by `npm run check:ui` and `npm run test:ui-adherence`.
- [x] 2.9 A form's button always answers: Create bot, Create memory, Save limits, a token's Save and a trigger's Save show what is wrong and focus it. Verified by `scripts/bots-ui.test.mjs`.
- [x] 2.10 A bot that is turned off reads Stopped, turned off; trigger Sessions and Delete keep their words; Sessions says when there are none yet. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.

## 3. Tests and proof

- [x] 3.1 The harness and E2E specs drive the new parts by role, name and data attribute. Verified by the harness run and the Docker E2E batches.
- [x] 3.2 Phone and desktop screenshots of every bots view, before and after. Verified by the screenshots.
- [ ] 3.3 Lint, typecheck, `openspec validate`, every Gitea status green. Verified by the commit status.

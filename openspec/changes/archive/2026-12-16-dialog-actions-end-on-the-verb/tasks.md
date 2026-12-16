## 1. The rule

- [x] 1.1 Amend rule 30 in `packages/design-system/rules/3-controls-and-overlays.md`: on a page the primary comes first on the ruler; in a dialog the buttons sit at the trailing edge, other buttons, then the way back, then the verb last. Update its do/don't. Verified by `packages/design-system/test/rules.test.mjs` passing.
- [x] 1.2 Amend rule 31's text to say Cancel sits just before the verb. Verified by the same test.
- [x] 1.3 Update rules 30 and 31 in `kitchen-sink/public/guide.html` to match, including rule 31's "Do" picture (Cancel, then the red verb, at the trailing edge). Verified by `rules.test.mjs` and a look at the guide in the kitchen sink.

## 2. Design system

- [x] 2.1 Export `DialogActions` from `packages/design-system/src/dialogs.tsx`, rendering `.tds-dialog-actions`. Make `.tds-dialog-actions` end-aligned in `styles.css`. Verified by typecheck and the package's tests.
- [x] 2.2 `Confirm` renders Cancel then the verb through `DialogActions`, focus still on Cancel. Verified by the e2e in 4.1.
- [x] 2.3 List `DialogActions` in the kitchen sink's Confirm entry and show it with one, two and three buttons. Verified by the package's "every export has an entry" test.
- [x] 2.4 Update the `Actions` doc comment in `page.tsx` to say it is for pages, not dialogs. Verified by reading.

## 3. Product dialogs

- [x] 3.1 `src/App.tsx` project edit modal and macro parameter modal: Cancel, then the action, in `DialogActions`. Verified by typecheck and `e2e/macros.spec.ts`.
- [x] 3.2 `NewBotDialog` and `BotChat` message editor: `DialogActions`, and the bots row class that only aligned buttons goes. The trigger editor and image build sheets are full-height pages and keep page order (design). Verified by typecheck and `npm run check:ui`.
- [x] 3.3 `ShellProfilesSettings` profile editor and `SharedEditTabRouteBody`: Cancel, then save, in `DialogActions`. Verified by typecheck.
- [x] 3.4 `AppUpdateDialog` (Open release page, Later, Restart to update), `WorktreeSignInDialog` (Never, Later, then the primary), the Settings leave prompt (Discard, Keep editing, Save), `RemotePairingModal` (Deny, Approve), `RootFolderBrowser` (hints, Cancel, Open): `DialogActions`, removing their alignment CSS. Verified by typecheck and `npm run check:ui`.
- [x] 3.5 `ServerUpgradeDialog`, `UpdatesPages` install confirmation and `commandBarWorkflows` replace confirmation already read Cancel, then the action, at the trailing edge. They stay on their own rows, because they are raw `button`s, and moving them to `Button` is a restyle outside this change. Verified by reading each row's order and its `justify-content: flex-end`.
- [x] 3.6 `MissedRunsNotice` puts its one button in `DialogActions`. Verified by typecheck.
- [x] 3.7 Re-run the inventory with the design's criteria (backdrop or non-resizable `InPageWindow`, and `aria-modal` or a focus trap) over `src/`. Every match with a button row uses `DialogActions`, or is one of the design's recorded exclusions. Verified by the grep command and its classified output in the PR description.

## 4. Tests and screenshots

- [x] 4.1 `e2e/design-system.spec.ts`: the ruler check measures a dialog row by its last button's trailing edge against the dialog's content box. New tests assert Confirm shows Cancel then the verb with Cancel focused at the trailing edge at 390px and 960px, and that a three-button `DialogActions` with long labels at 390px wraps with every line ending at that edge and the action last. Verified by `npm run test:e2e` on that spec.
- [x] 4.2 `e2e/macros.spec.ts` asserts the macro dialog reads Cancel, Type macro, its last button ends at the dialog's trailing content edge, and focus is where it was before the change. Fix any other spec that breaks. Verified by those specs passing through `npm run test:e2e`.
- [x] 4.3 Screenshots of "Close this terminal?" and one product form dialog, at phone and wide widths. Verified by the images being attached to the PR.
- [x] 4.4 `openspec validate --all`, `npm run lint`, `npm run check:ui` and the design-system package tests pass.

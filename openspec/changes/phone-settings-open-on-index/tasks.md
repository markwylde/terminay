## 1. Settings opens on its categories on a phone

- [x] 1.1 `SharedSettingsRouteBody`: optional controlled `stage`/`onStageChange`; uncontrolled it still starts at `detail`. Verified by the E2E in 3.1.
- [x] 1.2 `SharedSettingsRouteBody`: on the narrow index with a non-empty query and a stand-alone page, render the results under the search field and no place rows, keeping the field's focus; with no places, show the stand-alone page. Verified by the E2E in 3.1.
- [x] 1.3 `SettingsWindow`: hold the narrow stage; `detail` when opened at a category or item (props, URL or a later request), `sidebar` otherwise and on choosing a rail place; draw the shell from one position while the phone shows its categories, so typing a search never remounts it. Verified by `Narrow window and widening again` and the E2E in 3.1.

## 2. Configure opens on its places on a narrow bot tab

- [x] 2.1 `BotTab`: choosing Configure from the bot's menu while in Chat sets `index`; `openTab` and the bot-focus Sessions request clear it. Verified by the E2E in 3.2.

## 3. Tests and screenshots

- [x] 3.1 E2E (`e2e/settings.spec.ts`): at 390px Settings opens on the category list; searching from the list shows results and keeps focus; choosing Macros after a plain category shows its list; opened at a macro it shows the macro. `desktop-shared-route-visual.spec.ts` still shows the connection manager's page at 640px. Verified by `npm run test:e2e` on that file, with the fixture-based narrow suites unchanged.
- [x] 3.1a E2E (`e2e/in-page-windows.spec.ts`): a phone shows the Connecting page, not an empty category list. Verified by `npm run test:e2e` on that file.
- [x] 3.2 E2E (`e2e/bots.spec.ts`): at 390px the menu's Configure shows the places list; a Chat Configure link still opens its place. Verified by `npm run test:e2e` on that file.
- [x] 3.3 Capture phone screenshots of Settings and bot Configure opening on their lists. Verified by the images in the pull request.
- [x] 3.4 Lint, typecheck, affected unit tests and `openspec validate --all` pass. Verified by their output.

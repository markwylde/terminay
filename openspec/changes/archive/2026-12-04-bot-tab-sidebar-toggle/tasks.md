## 1. Design system

- [x] 1.1 Add `SidebarToggle` to `packages/design-system/src/buttons.tsx` (bare `PanelRight`/`PanelLeft` icon in a square `--tds-hit` target, `aria-pressed`, `aria-label` and `title`) with token-only styles in `styles.css`: `--tds-second` at rest, `--tds-strong` when pressed, `--tds-hover` on hover — verified by `npx turbo run build --filter=@terminay/design-system` and its typecheck
- [x] 1.2 Add a kitchen sink entry showing it open and closed — verified by the "every exported component has a kitchen sink entry" test in `npx turbo run test:ci --filter=@terminay/design-system`
- [x] 1.3 Record the exception in rule 35 (`rules/3-controls-and-overlays.md`), the visual guide's rule 35 text and its "Allow these exceptions and no others" table, and add a `rules.test.mjs` case that the rule and the table both name the sidebar toggle — verified by `npx turbo run test:ci --filter=@terminay/design-system`
- [x] 1.4 Name the exception in both copies of the terminay-ui skill and in the reviewer prompt of `scripts/ui-adherence/review.mjs` — verified by `rules.test.mjs` (skill copies identical) and `npm run test:ui-adherence`

## 2. Remembered choice

- [x] 2.1 Add `rememberBotRailVisible` / `recallBotRailVisible` to `src/workspace/localViewState.ts` (default shown, unreadable value shows) — verified by new cases in `scripts/local-view-state.test.mjs`
- [x] 2.2 Add `useBotRailVisible()` sharing the choice with every reader in the window and following other windows through `storage` without writing back — verified by `e2e/bots.spec.ts` (two bot tabs; a `storage` event as another window sends it, dispatched in the window under test)

## 3. Bot tab

- [x] 3.1 `BotChat`: take `railVisible`, render neither `BotPaneSeparator` nor `BotContextRail` when hidden, and report thread open/closed through `onThreadOpen` (cleared on unmount) — verified by `e2e/bots.spec.ts`
- [x] 3.2 `BotTabHeader`: on a wide page in Chat mode with no thread open, draw `SidebarToggle` after the Chat/Configure switch, pressed when shown; nothing in Configure, the compact menu, or while a thread is open — verified by `e2e/bots.spec.ts`

## 4. Verification

- [x] 4.1 E2E in `e2e/bots.spec.ts`: the toggle is last after Configure and pressed by default; it hides/shows rail and separator and the chat widens; a second bot tab follows; a thread opens with the rail hidden and no toggle, and closing it keeps the rail hidden; no toggle in Configure or at 390px; the choice survives an app relaunch — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [x] 4.2 Before/after screenshots of a wide bot tab, taken by the E2E run, uploaded to the pull request so they render inline — verified by viewing the pull request
- [x] 4.3 `npm run typecheck`, `npm run lint`, `npm run check:ui`, `npm run test:ui-adherence`, and `openspec validate --all` pass — verified by their exit status
- [x] 4.4 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by `~/work/terminay-bin/pr-wait-ci.sh`

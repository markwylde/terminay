## 1. Shared pieces

- [x] 1.1 Add `paneSide` to `src/components/PaneEdgeSeparator.tsx`, default `'right'`. Verified by `npm run test:forge-ui` (markup unchanged) and by the E2E drags and arrow keys on both sides in 3.1.
- [x] 1.2 Add `botThread` (400), `botList` (340) and `botFilesPreview` (360) to `src/workspace/localViewState.ts`. Verified by `npm run test:local-view-state` covering defaults, independence and relaunch.
- [x] 1.3 Replace `botsRailWidth.ts` / `useBotsRailWidth.ts` with a shared `botPaneWidth.ts` / `useBotPaneWidth.ts` and one `BotPaneSeparator`, with the rail as one instance and `BotsSection` and `BotChat` as its consumers. Verified by unit tests for every pane's bounds, room, the rows just below, at and above each cut-off (660 list, 692 Files, 860 thread), and the rail's existing expectations, wired into `test:workspace-models`, and by the existing rail E2E test.

## 2. Panes

- [x] 2.1 Thread panel in `BotChat.tsx`. Verified by E2E 3.1.
- [x] 2.2 Sessions and Memories lists. Verified by E2E 3.1.
- [x] 2.3 Files preview. Verified by E2E 3.1.

## 3. Verification

- [x] 3.1 Add an `e2e/bots.spec.ts` case: thread panel drag, cancel, press without move, bounds and keyboard; Escape on its separator closes the thread; its width survives closing and reopening, is shared with a second bot, and survives a reload, while the rail keeps its own; the Sessions list drag and keyboard and Memories sharing it; Files preview drag, with no separator while no preview is open and the 12-pixel gap kept; no thread separator at 860 pixels of tab and one at 861; no separators in a narrow window, and the choice restored; screenshots. Verified by `npm run test:e2e -- e2e/bots.spec.ts` for the new and existing rail and thread tests.
- [x] 3.2 Run `npm run lint`, `npm run typecheck:workspaces`, `npm run test:local-view-state`, `npm run test:workspace-models`, `npm run test:bots-ui`, and `openspec validate --all`, all passing (`--all` reports only failures already on main in other changes).

# Verification — resizable-bot-side-panes

- Tasks: 8/8 complete.
- `npm run test:e2e` over the new side panes test, the Bots rail test, the thread
  test and the Forge test: passed. `e2e/workflow-panel-width.spec.ts`: passed.
- `npm run lint`, `npm run typecheck:workspaces`, root `tsc --noEmit`,
  `test:local-view-state`, `test:forge-ui`, `test:workflow-ui`, `test:bots-ui`,
  `test:workspace-models`: passing.
- `openspec validate --all`: only the 13 failures already on main, in other
  changes.

| Requirement | Evidence |
| --- | --- |
| Resizable bot side panes | `PaneEdgeSeparator.tsx`, `BotPaneSeparator.tsx`; E2E drags on all panes, cancel, press, interrupted drag, lost room |
| Bot side pane width from the keyboard | E2E arrows on both sides, Escape, focus kept when the separator goes |
| Bot side pane width bounds | `botPaneWidth.ts`; unit tests; E2E bounds, 600-pixel row, thread end kept in view |
| Bot side panes without room to resize | E2E 860 / 861-pixel tab, 800-pixel window |
| Bot side pane widths are remembered on the device | `localViewState.ts`; unit relaunch test; E2E second bot, Memories, reload |

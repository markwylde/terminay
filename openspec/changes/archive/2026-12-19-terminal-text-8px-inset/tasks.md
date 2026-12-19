## 1. Reproduce

- [x] 1.1 Add `e2e/terminal-text-inset.spec.ts`, tagged `// @covers terminal-workspace: A terminal's text sits 8px in from its pane`, that reads the `.terminal-panel`, `.xterm` and `.xterm-screen` boxes at 1280px and 390px wide, in each pane of a right-then-below split of the same terminal, and under a note, asserting the pane has no border, radius or shadow, the grid starts 8px from the left and top (or below the note), the `.xterm` content box ends 8px from the right and bottom, the pane's outermost pixels belong to the terminal, a click in the gutter focuses it, and the grid refits to fewer columns at 390px without leaving its box. It attaches a screenshot of each state with `testInfo.attach`. Verified by running it with `npm run test:e2e -- e2e/terminal-text-inset.spec.ts` on unchanged code and recording that it fails with a 2px inset.

## 2. Fix

- [x] 2.1 In `src/App.css`, give `.terminal-panel .xterm` 8px padding with a comment saying why, remove the `.terminal-panel-root` margin and the `.terminal-panel--has-note .terminal-panel-root` override, and drop the unused `terminal-panel--has-note` class from `TerminalPanel.tsx`. Verified by the E2E test from 1.1 passing through `npm run test:e2e`.
- [x] 2.2 Sync the delta into `openspec/specs/terminal-workspace/spec.md`. Verified by `node scripts/spec-coverage.mjs` finding the new requirement and its test.

## 3. Check

- [x] 3.1 Run `npm run lint`, `npm run check:ui`, `npx tsc --noEmit -p tsconfig.json`, `node scripts/spec-coverage.mjs` and `openspec validate --all`. Verified by each exiting 0.
- [x] 3.2 Run the geometry-sensitive terminal specs (`e2e/terminal-text-inset.spec.ts`, `e2e/terminal.spec.ts`, `e2e/workflow-panel-width.spec.ts`, `e2e/terminal-control-bar.spec.ts`, `e2e/mcp-approvals.spec.ts`, `e2e/terminal-mouse-restore.spec.ts`) through `npm run test:e2e`. Verified by them passing.
- [x] 3.3 Open the pull request with the before/after reproduction output and the screenshots inline, and read back every CI status on its head commit. Verified by every status being `success` or `skipped`.

## 1. Reproduce

- [x] 1.1 Add `e2e/terminal-text-inset.spec.ts`, tagged `// @covers terminal-workspace: A terminal's text sits 8px in from its pane`, that reads the `.terminal-panel`, `.xterm` and `.xterm-screen` boxes at 1280px and 390px wide and in each pane of a right-then-down split of the same terminal, asserting the pane has no border, radius or shadow, the grid starts 8px from the left and top, the `.xterm` box ends 8px from the right and bottom, and the grid refits to fewer columns at 390px without leaving its box. It attaches a screenshot of each state with `testInfo.attach`. Verified by running it with `npm run test:e2e -- e2e/terminal-text-inset.spec.ts` on unchanged code and recording that it fails with a 2px inset.

## 2. Fix

- [x] 2.1 In `src/App.css`, set `.terminal-panel-root` margin to 8px on every side, update the comment above it to say why, and remove the `.terminal-panel--has-note .terminal-panel-root` top-margin override. Verified by the E2E test from 1.1 passing through `npm run test:e2e`.
- [x] 2.2 Sync the delta into `openspec/specs/terminal-workspace/spec.md`. Verified by `node scripts/spec-coverage.mjs` finding the new requirement and its test.

## 3. Check

- [x] 3.1 Run `npm run lint`, `npm run check:ui`, `npx tsc --noEmit -p tsconfig.json`, `node scripts/spec-coverage.mjs` and `openspec validate --all`. Verified by each exiting 0.
- [x] 3.2 Run the geometry-sensitive terminal specs (`e2e/terminal-text-inset.spec.ts`, `e2e/workflow-panel-width.spec.ts`, `e2e/terminal-control-bar.spec.ts`, `e2e/mcp-approvals.spec.ts`) through `npm run test:e2e`. Verified by them passing.
- [ ] 3.3 Open the pull request with the before/after reproduction output and the screenshots inline, and read back every CI status on its head commit. Verified by every status being `success` or `skipped`.

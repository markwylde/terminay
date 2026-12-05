## 1. Reproduce

- [x] 1.1 Add an E2E test in `e2e/mcp-approvals.spec.ts` that the approval prompt sits below the terminal output with its bottom edge on the pane's bottom. Verified: `npm run test:e2e -- e2e/mcp-approvals.spec.ts -g "bottom of the calling terminal"` fails on unchanged code (strip top 74px, output bottom 838px).
- [x] 1.2 Extend that test: with details open the strip's bottom stays put while its top moves up, and Allow one time, Allow this session and Decline are all in the viewport; the same at phone width with details open. Verified by the test passing after section 2.

## 2. Move the prompt

- [x] 2.1 In `src/components/TerminalPanel.tsx`, render `McpApprovalStrip` after `.terminal-app-window-rail` and before the terminal keys row. Verified by the E2E test in 1.1 passing.
- [x] 2.2 In `McpApprovalStrip`, observe the strip and the terminal root and set `--terminal-mcp-approval` on its parent pane to the distance from the strip's top to the bottom of the terminal's area (so a keys row under it counts), removing it on unmount; update the doc comment. Verified by the E2E test in 2.4.
- [x] 2.3 In `src/App.css`, give `.terminal-mcp-approval` a top separator instead of a bottom one (the take-control bar keeps its own), pin its last actions row with `position: sticky; bottom: 0` on the strip's ground while the details are open, and fix the comment above the shared rule. Verified by the screenshots and 1.2.
- [x] 2.4 Add `var(--terminal-mcp-approval, 0px)` to the bottom offset and max height (with a 56px floor) of `.terminal-panel-bottom-overlays` and the bottom offset of `.dictation-overlay`; give the narrow dictation rule the wide rule's full offset. Verified by an E2E assertion that an item in `.terminal-panel-bottom-overlays` laid out while an approval is pending ends above the strip, and by an assertion in `e2e/app-windows.spec.ts` that an open app window ends above a pending approval.

- [x] 2.5 While a request waits, lift `.workflow-drawer-overlay` above the drawer and the request and shorten it by the request's offset, without a raw `z-index`. Verified by `npm run check:ui` (raw-layer unchanged at 75) and by reading the geometry against `drawerLayout` (overlay at most 85% of the pane).

## 3. Design system

- [x] 3.1 Rule 50 in `packages/design-system/rules/5-terminals-and-workspace.md` and `packages/design-system/kitchen-sink/public/guide.html`: an agent's approval prompt is the one row that takes rows from a terminal, at the bottom of its pane under the output. Add it to the guide's exceptions table. Verified by `npx turbo run test:ci --filter=@terminay/design-system`.
- [x] 3.2 Match the rule in `.agents/skills/terminay-ui/SKILL.md` and `.claude/skills/terminay-ui/SKILL.md`. Verified by `diff` showing the two copies identical.

## 4. Verify

- [x] 4.1 Run `npm run lint`, `npm run typecheck:workspaces`, root `npx tsc --noEmit -p tsconfig.json`, and the bounded unit tests for the touched areas (`npm run test:ui-adherence`, design-system tests). Verified by clean output.
- [x] 4.2 Run `npm run test:e2e -- e2e/mcp-approvals.spec.ts e2e/app-windows.spec.ts e2e/workflows.spec.ts` and capture the screenshots for the pull request. Verified by the run's summary.
- [x] 4.3 Run `openspec validate approval-prompt-at-bottom` and `openspec validate --all`, confirming this change adds no new failures. Verified by the output.

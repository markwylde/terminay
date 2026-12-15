## 1. Reproduce

- [x] 1.1 Add an E2E case in `e2e/bots.spec.ts` under `// @covers bot-message-log: Action rows in Chat` that builds a request with a thread and its execution's action group, then at 390×844 and 1280×850 (collapsed, then expanded at 1280) checks: icons and Show N earlier actions start at the message text's left edge (±1px); the group's box gap above and below equals the transcript's row gap and its vertical padding equals a message row's; its first line is ≥16px under the thread bar. Verify: run through `npm run test:e2e` on unchanged code; it fails on the 6px offset.

## 2. Fix

- [x] 2.1 In `botPanels.css`, define `--bots-mark` and `--bots-col-gap` on `.bots-tx--chat`; message rows use them. Verify: existing Chat cases still pass.
- [x] 2.2 `.bots-actions`: `margin: 0 0 0 calc(var(--bots-mark, 28px) + var(--bots-col-gap, 12px))`, `padding: 8px 0`. Verify: the 1.1 case passes at both widths.
- [x] 2.3 `.bots-pin`: left padding from the same measure instead of 40px. Verify: the thread-pin E2E case still passes.

## 3. Check

- [x] 3.1 `npm run lint`, `npm run typecheck:workspaces`, `node scripts/spec-coverage.mjs`, `npm run check:ui`, `openspec validate bot-action-rows-on-the-message-column` and `openspec validate --specs`. Verify: all pass.
- [x] 3.2 Run the bot Chat E2E cases for action rows and threads through `npm run test:e2e`. Verify: they pass; capture before/after screenshots at 390 and 1280.

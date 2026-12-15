## 1. Reproduce

- [x] 1.1 E2E in `e2e/bots.spec.ts` (`@covers bot-message-log: Action rows in Chat` and `Narrow Chat gives its width to the words`). It builds your message with a thread and its execution's four actions (one failed). At 390×844 it checks: body within 16px of the row's left edge; avatar ≤20px on the header line before the name; one summary row ("4 actions", latest action, "1 failed") with the list hidden; the group flush under the message, edge to edge, same tint; no overlaps. At 1280×850, collapsed then expanded, it checks the wide column alignment and spacing. Back at 390 it opens the summary: four rows on the body edge, still inside the block. Verify: fails on main (body 56px in, no summary).

## 2. Fix

- [x] 2.1 `botActions.ts`: `summarizeActions(rows)` returns the count, latest row and failed count, with a unit test in `botActions.test.ts`. Verify: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/bots/botActions.test.ts` passes.
- [x] 2.2 `BotActionRow.tsx`: render a summary `button` (`aria-expanded`, `aria-controls`) for groups of more than one row; opening shows every row. Verify: renderer typecheck passes.
- [x] 2.3 `botPanels.css`: in wide Chat, the column measure variables, an action group padded like a row, and the pin's indent from the measure. In `@container bot-tab (width < 600px)`: the avatar as a 20px mark on the header line, body on the row edge, the summary shown and the list folded until open, the group joined to its message with its tint and fill. Verify: the 1.1 case passes.
- [x] 2.4 Sync `openspec/specs/bot-message-log/spec.md` with the delta. Verify: `node scripts/spec-coverage.mjs` passes with both tags.

## 3. Check

- [x] 3.1 `npm run lint`, `npm run typecheck:workspaces`, renderer `tsc --noEmit`, `node scripts/spec-coverage.mjs`, `npm run check:ui`, `openspec validate bot-action-rows-on-the-message-column`, `openspec validate --specs`. Verify: all pass.
- [x] 3.2 Bot Chat E2E cases for action rows, threads and pins through `npm run test:e2e`. Verify: they pass; screenshots at 390, 1280 and 390 with the summary open.

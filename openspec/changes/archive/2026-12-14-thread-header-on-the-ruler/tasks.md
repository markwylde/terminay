## 1. Reproduce

- [x] 1.1 Add the E2E test "the thread panel header is one 48px row whose Close lines up with the bot menu above it (#1180)" to `e2e/bots.spec.ts`, tagged `// @covers terminay-bots: Thread panel header`, measuring after the panel stops moving. Verify: on unchanged code `npm run test:e2e -- e2e/bots.spec.ts -g 1180` fails on the Close/cog ruler offset (1.8px) and the header height (57px).

## 2. Fix

- [x] 2.1 In `BotThreadPanel.tsx`, render `<header className="bots-thread__head">` around `PageHeader` with title "Thread" plus an inline `bots-thread__name` span holding the bot's name, and the Close `IconButton` (keeping `data-terminay-bot-thread-close`) as its action. Verify: `npm run typecheck:workspaces` passes (or the repo's typecheck script).
- [x] 2.2 In `botPanels.css`, reduce `.bots-thread__head` to `flex: none`, remove `.bots-thread__title` rules, add the quiet name style, and set `.bots-thread__body` horizontal padding and `--bots-row-inset` to `var(--tds-g)`. Verify: `npm run lint` passes and `grep bots-thread__title src` finds nothing.
- [x] 2.3 Extend the E2E test (also tagged `// @covers terminay-bots: Thread panel on the rulers`): title and root avatar on the left ruler, header text, Close the only action, a 40-character bot name in a 300px panel, and a 390px tab with 16px rulers. Verify: `npm run test:e2e -- e2e/bots.spec.ts -g 1180` passes.
- [x] 2.4 Verify no regression: `npm run test:e2e -- e2e/bots.spec.ts -g "sidebar toggle|side panes resize|View zoom"` passes.

## 3. Specs and evidence

- [x] 3.1 Sync the delta into `openspec/specs/terminay-bots/spec.md` (`openspec-sync-specs`). Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.2 Verify: `openspec validate --specs` and `openspec validate thread-header-on-the-ruler --type change` pass; `npm run check:ui` passes.
- [x] 3.3 Capture before/after screenshots of the thread header under a dark and a light system setting from the test's output. Verify: four PNGs render inline in the PR description.

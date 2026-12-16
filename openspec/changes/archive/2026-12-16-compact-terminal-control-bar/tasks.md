## 1. Bar markup and wording

- [x] 1.1 In `src/components/TerminalPanel.tsx`, render the bar as a `MonitorSmartphone` `Icon` in a `tds-slot`, the sentence ("Another device has control." with a holder, "No device has control." without), and a `Button kind="quiet"` labelled "Take control" with accessible name "Take control of this terminal", still calling the existing takeover action. Verified by `npx tsc --noEmit -p tsconfig.json` passing and the E2E in 3.2.

## 2. Bar styling

- [x] 2.1 In `src/App.css`, make `.terminal-presentation-control` a single flex row with 16px inline padding, no vertical padding and no minimum height of its own, small secondary text that takes the remaining width and may wrap, and the action ending on the right edge; tokens only. Verified by `npm run check:ui` reporting no count above its recorded baseline, and the heights asserted in 3.2.

## 3. E2E seam and coverage

- [x] 3.1 Add an E2E-only seam, installed only under `TERMINAY_TEST` beside `__terminayTestTerminalHandoff`, that makes a synthetic client take over a session's presentation lease through the registry's lease authority and release it again. Verified by the E2E in 3.2 reaching both bar states.
- [x] 3.2 Add an E2E spec that, with the seam, asserts: the "Another device has control." text and the action's accessible name "Take control of this terminal"; after release, "No device has control."; the sentence on one line and the bar 33px tall with a mouse at 960px and at 320px; at a larger text size, the sentence wraps and the bar grows with nothing cut; the bar 45px tall with touch at 390px; and that pressing Take control removes the bar. It captures screenshots of the phone and desktop states. Verified by `npm run test:e2e -- e2e/terminal-control-bar.spec.ts` passing.

## 4. Checks

- [x] 4.1 Run `openspec validate --all`, `npm run lint` and `npm run check:ui`; all pass.

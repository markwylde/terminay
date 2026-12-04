## 1. The rule

- [x] 1.1 Add rule 63, "Pin a notice flush, and let its words lead", to `packages/design-system/rules/6-long-content.md` with its do, don't and "Checked by: test". Verified by `packages/design-system/test/rules.test.mjs` (now 63 rules).
- [x] 1.2 Draw rule 63 in `kitchen-sink/public/guide.html`, add it to the "Test" row of what checks each rule and to the pre-ship checklist. Verified by the "rules and visual guide agree" test.
- [x] 1.3 Say 63 rules in `packages/design-system/README.md`, `AGENTS.md` and both copies of the `terminay-ui` skill (chapter 6 is 58-63). Verified by the "skill is the same in both directories" test.
- [x] 1.4 Accept rule 63 in `scripts/ui-adherence/review.mjs` (schema maximum and `settle`). Verified by `npm run test:ui-adherence`.

## 2. The band

- [x] 2.1 Reproduce: a harness probe in `scripts/bots-ui.test.mjs` measured the band 20px below the top of `.bots-msgs` at scroll positions 0, 5, the end and 300.
- [x] 2.2 `.bots-msgs` sets `--bots-msgs-pad` and uses it for its block padding; the band's `top` and `margin-top` are minus it. Verified by 2.4.
- [x] 2.3 The band is a `role="status"` box holding one button whose text is the count; pressing it opens the earliest new thread. Open and Mark all read are removed. Verified by 2.4.
- [x] 2.4 `scripts/bots-ui.test.mjs` asserts the band has exactly one button, named by its count; that it is flush with the scroller's top, left and right at four scroll positions; and that pressing it twice opens both threads and the band goes. Verified by `npm run test:bots-ui`.

## 3. Checks

- [x] 3.1 Before and after screenshots of the band, attached to the pull request.
- [x] 3.2 `openspec validate --all`, `npm run lint`, `npm run check:ui`, `tsc`, `npm run test:ui-adherence` and the design-system package tests pass.

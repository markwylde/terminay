## 1. Reproduce

- [x] 1.1 `scripts/bots-ui.test.mjs`: a test that points at a shown workflow and counts the pixels drawn in each part, in dark and light — verified by it failing on unchanged styles with 0 of the title's pixels drawn

## 2. Styles

- [x] 2.1 `WorkflowEmbed.css`: tint the face and its ground behind the content, and leave the pressing overlay transparent and pressable — verified by the test in 1.1 passing
- [x] 2.2 `WorkflowEmbed.css`, `botPanels.css`: `--tds-selected` in a message, `--tds-hover` on the Workflows page — verified by the test comparing the card's tint with the message's
- [x] 2.3 `WorkflowEmbed.css`: the pull request stays above the overlay, so its link is pressed by itself and its checks keep their tooltip — verified by the test pressing the link and pointing at the checks

## 3. Verification

- [x] 3.1 The same test covers the Workflows page: parts drawn, More opens its menu — verified by `npm run test:bots-ui`
- [x] 3.2 `e2e/bots.spec.ts`: a workflow in a bot's message stays drawn on hover in the packaged app — verified by `npm run test:e2e -- e2e/bots.spec.ts -g "shown workflow"`
- [x] 3.3 Sync the delta into `openspec/specs/bot-workflows/spec.md` — verified by `node scripts/spec-coverage.mjs`
- [x] 3.4 `npm run lint`, `npx tsc`, `npm run check:ui`, `node scripts/width-caps/width-caps.mjs` and `openspec validate --all` pass
- [ ] 3.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by `pr-wait-ci.sh`

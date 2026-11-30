## 1. Renderer

- [x] 1.1 `BotTriggersPanel`: give each cell a stable class, label the time cells with `data-label`, mark Last checked and Next cells without a value, and wrap the Coming up name in an element — verified by `npm run test:bots-ui`
- [x] 1.2 `botPanels.css`: make `.bots-trigpage` the `bot-triggers` container and lay triggers out as cards at 520px and below, with wrapping text, a three-line reason, and 36px targets — verified by `npm run test:bots-ui`
- [x] 1.3 `botPanels.css`: stack Coming up at 520px and below with aligned times and truncated names — verified by `npm run test:bots-ui`

## 2. Verification

- [x] 2.1 `scripts/bots-ui.test.mjs`: at 320px and 390px, with a long skipped reason, a never-fired trigger, missed firings, a paused trigger, a checked trigger and a long unbroken name, assert that no control or content leaves the list, cards align, labels show, the delete confirmation fits, targets are 36px including a press outside the drawn switch, focus follows the drawn order, rows stay in the accessibility tree, Coming up is stacked and pressing the card opens the editor; at 520px and 521px of page content assert cards and table — verified by the test failing on the current layout and passing after
- [x] 2.2 `e2e/bots.spec.ts`: a phone-width Triggers page keeps every control inside the list — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [ ] 2.3 Before and after screenshots attached to the pull request — verified by viewing the pull request
- [x] 2.4 `npm run lint`, `npm run typecheck` and `openspec validate --all` pass — verified by their output
- [ ] 2.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by `pr-wait-ci.sh`

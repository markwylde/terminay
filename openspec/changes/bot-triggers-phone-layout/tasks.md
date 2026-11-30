## 1. Renderer

- [x] 1.1 `BotTriggersPanel`: give each cell a stable class, label the time cells with `data-label`, mark Last checked and Next cells without a value, and wrap the Coming up name in an element — verified by `npm run test:bots-ui`
- [x] 1.2 `botPanels.css`: make `.bots-trigpage` the `bot-triggers` container and lay triggers out as cards at 520px and below, with wrapping text, a three-line reason, and 36px targets — verified by `npm run test:bots-ui`
- [x] 1.3 Narrow Coming up: the next firing with Show all — verified by `npm run test:bots-ui`
- [x] 1.4 Closed cards: summary line, attention mark, details control, one open at a time, introduction omitted — verified by `npm run test:bots-ui`

## 2. Verification

- [x] 2.1 `scripts/bots-ui.test.mjs`: at 320px and 390px, closed cards show only the summary, marks appear only when needed, opening shows the details and closes the other card, nothing leaves the list open or closed, the delete confirmation fits, targets are 36px including a press outside the drawn switch, rows stay in the accessibility tree, Coming up opens, and pressing a card opens the editor; at 520px and 521px of page content assert cards and table — verified by the test passing
- [x] 2.2 `e2e/bots.spec.ts`: a phone-width Triggers page keeps every control inside the list — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [ ] 2.3 Before and after screenshots attached to the pull request — verified by viewing the pull request
- [x] 2.4 `npm run lint`, `npm run typecheck` and `openspec validate --all` pass — verified by their output
- [ ] 2.5 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by `pr-wait-ci.sh`

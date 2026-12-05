## 1. Reproduce

- [x] 1.1 Extend the kitchen-sink Settings card entry with a card that ends in a switch row, a card that holds only actions, and a card whose last row ends in a button. Verified by the entry rendering all three in the E2E screenshot.
- [x] 1.2 Add an E2E check in `e2e/design-system.spec.ts` that, at 960px, every element inside every kitchen-sink card other than an edge part has matching top and bottom corner radii, and that edge parts still take the card's corners. Verified by it failing on unchanged code via `npm run test:e2e`.
- [x] 1.3 Add an E2E check in `e2e/bots.spec.ts` that confirms the Profile cards are rounded, then that the Remember rules switch, the Save button and the Delete button have matching top and bottom corners. Verified by it failing on unchanged code via `npm run test:e2e`.

## 2. Fix

- [x] 2.1 Limit the depth-two and depth-three card-corner selectors in `packages/design-system/src/styles.css` to edge parts reached through wrappers that are not parts. Verified by both new checks and the #808 search-corner check in `e2e/launch-pages.spec.ts` passing via `npm run test:e2e`.
- [x] 2.2 Add to rule 16 in `packages/design-system/rules/1-layout.md` that a card's edge parts take its corners and what is inside a part keeps its own. Verified by reading the rule.

## 3. Evidence

- [x] 3.1 Capture before and after screenshots of the bot Profile page and the kitchen-sink card. Verified by the images existing in the E2E output and being uploaded to the pull request.

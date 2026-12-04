## 1. Reproduce

- [x] 1.1 Add a `bots` E2E case: in a 1600px-wide window with the context rail hidden, the Chat transcript is as wide as its scroll area's content box (within 1px), still is after widening to 1900px, and still is after Zoom In; run it on unchanged code with `npm run test:e2e -- e2e/bots.spec.ts -g "fills a wide pane"` and record that it fails because the transcript stops at its max width

## 2. Renderer

- [x] 2.1 `botPanels.css`: remove `max-width` from `.bots-tx` and `.bots-tx--chat`; remove the overridden `.bots-composer form` `max-width` and its stale comment — verified by 1.1 passing

## 3. Verification

- [x] 3.1 The 1.1 case passes and the existing `bots` cases (including the zoom case) still pass — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [ ] 3.2 Before and after screenshots of a wide bot chat attached to the pull request
- [x] 3.3 `npm run typecheck:workspaces`, `npx biome check` on the changed files, and `openspec validate --all` pass
- [ ] 3.4 Every Gitea commit status on the pull request head SHA is `success` or `skipped`

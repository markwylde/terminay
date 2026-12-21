## 1. Reproduce

- [x] 1.1 E2E case that an attached image keeps its size when the window or the message box changes height - verified by it failing on unchanged code under `npm run test:e2e`, with the output recorded in the pull request

## 2. Renderer

- [x] 2.1 `attachmentThumbnail.ts`: `thumbnailSize` and reading a blob URL's natural size - verified by `node --test src/workspace/bots/attachmentThumbnail.test.ts` for every shape and unusable sizes
- [x] 2.2 `botMarkdown.ts` and `BotTranscript.tsx`: attachment images render as `bots-thumb` with their width and height, container images keep `bots-inline-image`, and an attachment that does not decode shows "Image unavailable" - verified by `botMarkdown.test.ts` and the opaque attachment case in `scripts/bots-ui.test.mjs`
- [x] 2.3 `threadModel.ts` and `BotTranscript.tsx`: a message's images are one paragraph after its text - verified by `botMarkdown.test.ts`, `threadModel.test.ts` and E2E
- [x] 2.4 `BotOutgoing.tsx`: a message being sent shows the same thumbnails - verified by the size asserted while sending in `scripts/bots-ui.test.mjs`
- [x] 2.5 Styles for `bots-thumb` with no width cap, replacing the 120px sending rule - verified by `scripts/fill-pane-layout.test.mjs` and `node scripts/width-caps/width-caps.mjs`

## 3. Verification

- [ ] 3.1 The case from 1.1 passes, and a second E2E case covers every shape, one, three and four images, 390px and 1280px windows, dark and light, content zoom, a thread panel, a bot's image and opening one - verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [x] 3.2 Remove the E2E case for the 40% bound on attachments; cover the bound for container images (large, tall, wide, small, resize, long draft, thread panel) in `scripts/bots-ui.test.mjs` - verified by that suite
- [x] 3.3 Sync the delta into `openspec/specs/bot-message-log/spec.md` - verified by `node scripts/spec-coverage.mjs`
- [x] 3.4 `npm run lint`, typecheck, `npm run check:ui` and `openspec validate --all` pass
- [ ] 3.5 Before and after screenshots attached to the pull request
- [ ] 3.6 Every Gitea commit status on the pull request head is `success` or `skipped` - verified by `pr-wait-ci.sh`

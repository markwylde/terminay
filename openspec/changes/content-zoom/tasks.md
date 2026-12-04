## 1. Reproduce

- [x] 1.1 Add an E2E test in `e2e/bots.spec.ts` asserting bot chat message, markdown reply and composer font sizes grow by 16/13 after three Zoom in steps, shrink after Zoom out, and reset; and that the bot header Chat button, home tab and status bar keep their size. Verified: `npm run test:e2e -- e2e/bots.spec.ts -g "View zoom scales bot chat"` on unchanged code fails: message font-size stays 13.5 where 16.6 is expected.

## 2. Shared content zoom

- [x] 2.1 Add `src/host/contentZoom.ts`: subscribe to `terminal.zoom` once, write `--content-zoom` (from `resolveTerminalZoomScale`) on the root element before notifying listeners, expose `useContentZoomLevel()`. Verified: `src/host/contentZoom.test.ts` with a fake host bridge and fake root element covers the published scale, invalid levels, write-before-notify order and unsubscribe; wired into the `smoke` node test list.
- [x] 2.2 Start the store in `mountSessionWorkspace` (`src/web/main.tsx`), which the Desktop, server and direct-browser entries (`src/remote/main.tsx`, `src/web/serverEntry.ts`) all mount through. Verified: E2E 1.1 sees the scale in the main window.
- [x] 2.3 Move `DocumentationEditor` to the root scale (drop its subscription, use `var(--content-zoom, 1)` in `fileViewer.css`). Verified: `e2e/documentation-zoom.spec.ts` passes.

## 3. Bot chat opts in

- [x] 3.1 Set scaled bases on `.bots-tx` and the composer textarea; multiply descendant `px` text sizes in `botPanels.css` by `var(--content-zoom, 1)` (not `inherit` rules), and scale shared `.bots-note` / `.bots-lab` inside chat content; redefine `--tds-size-*` inside `.bots-msgs`, `.bots-thread__body` and `.bots-tx`; scale `.bots-tx` and composer max-width. Leave the bot header, thread head, composer row and buttons fixed. Verified: E2E 1.1 passes; screenshots at zoom 0 and +3 reviewed.
- [x] 3.2 Refit the composer on zoom change in `useFitTextarea`. Verified: E2E asserts a multi-line draft's composer height grows after Zoom in and has no vertical scroll.
- [x] 3.3 Extend E2E 1.1: thread panel message text scales; a bot chat reopened while zoomed starts zoomed; status bar asserted visible. Verified: E2E passes.

## 4. Checks

- [x] 4.1 `npm run lint`, `npm run typecheck`, `npm run check:ui`, `npm run test:ui-adherence`, the zoom node tests, and `e2e/documentation-zoom.spec.ts` pass. Verified: command output.
- [x] 4.2 `openspec validate --all` passes and the ADR index lists 0169. Verified: command output.

## 1. Message menu from More and the toolbar

- [x] 1.1 Extend `MessageMenuRequest` with an optional `anchor` element and `intent: 'quote'`. `BotChat.openMenu` passes `anchor` to `ContextMenu` and quotes at once for `intent: 'quote'`, and the item list stays as today (including "Delete message and replies" and Quote omitted for blank text). Verify: TypeScript build (`npx tsc --noEmit -p tsconfig.json`) passes; e2e right-click still opens `.context-menu` with the same items.
- [x] 1.2 Pass `menuOpenKey` from `BotChat` into the Chat and thread-panel transcripts so the row whose menu is open carries `data-menu-open`. Verify: e2e opens More and the toolbar is still visible with focus in the menu.

## 2. Hover toolbar

- [x] 2.1 Replace `MessageActions` with `.bots-msg__toolbar` in every row that has `onMessageMenu`. In Chat a top-level row gets **Reply** (text button, aria-label "Reply in thread", keeps `data-terminay-bot-reply-in-thread`) and More. The thread panel's root and replies get **Quote** (omitted for blank text) and More. More is an `IconButton` with the More icon that requests the anchored menu. The toolbar buttons capture the selection on `pointerdown`. Verify: e2e for each case, including a selected phrase quoted into the thread draft.
- [x] 2.2 Style the tab in `botPanels.css`: `bottom: 100%`, an opaque `--bots-row-fill` per row state, fillets into the row, shown on `:hover`, `:has(:focus-visible)` and `[data-menu-open]`, with `data-thread-open` keeping only the fill. Tokens only; record a fallen `check:ui` count with `npm run check:ui -- --update`. Verify: e2e asserts the toolbar's bottom equals the row's top and that it doesn't intersect the row's text; `npm run check:ui` passes.
- [x] 2.3 Set `data-toolbar="inside"` on `pointerenter` and `focusin` when the space above the row is not in view (under the scroller's top plus the top pin stack). Verify: e2e hovers the first message with the chat scrolled to its top, and the toolbar's box lies inside the scroller.
- [x] 2.4 Under `(hover: none)` show only More, always, at the end of the header line. Verify: e2e at 390px with touch emulation finds More visible on every message.
- [x] 2.5 Add the drag-select guard to the Chat scroller and the thread body: `pointerdown` with `button === 0`, not on interactive elements, sets `data-selecting`, cleared on window `pointerup`, `pointercancel` and `blur`. Verify: e2e presses in text, drags, and finds no toolbar until release, and a right-click leaves toolbars working.

## 3. Rows, avatar and focus

- [x] 3.1 Make Chat and thread-panel rows full-bleed with square corners, give `.bots-msg--user` the `--tds-row` tint, and replace the "You" box with a picture-avatar-shaped `User` avatar; keep one avatar, name and time per message. Verify: e2e reads computed backgrounds of a user row and a bot row, and that both texts share a left edge.
- [x] 3.2 Put `data-terminay-bot-row` on every Chat and thread-panel `.bots-msg`. Move the ring to `.bots-msg:has(:focus-visible)` and remove the inner element's outline. Verify: e2e clicks a message and finds no ring, and finds the ring on the row after Tab.

## 4. Reply bars and unread pins

- [x] 4.1 Restyle reply bars: a read count is secondary colour at normal weight; a new count is accent and bold and reads `replyCountLabel(n) + ' · new'`, with no dot. Verify: e2e reads both bars' computed colour, weight and text ("1 reply · new").
- [x] 4.2 Add `pinExcerpt(text, attachments)` to `threadModel.ts` with unit tests in `threadModel.test.ts` (Markdown stripped, one line, attachment fallbacks). Verify: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/bots/threadModel.test.ts` passes.
- [x] 4.3 Render a new thread's bar as a `.bots-pin` sibling after its row with `--i`, `--n`, `data-terminay-bot-thread-replies` and `data-terminay-bot-thread-root`, carrying settled and stuck content. Style it with an exact `--bots-pin-h` (zoom-scaled, `--tds-hit` on coarse pointers), sticky `top` and `bottom` clamped by `--bots-pin-max`, an opaque ground when stuck, and the row's hover fill when settled. Verify: e2e finds one pin per new thread in root order, and both stacks are flush with the scroller's top and bottom edges.
- [x] 4.4 Add `usePinStuck` in `BotChat.tsx`: a rAF-throttled scroll listener, a `ResizeObserver` on the scroller and the transcript, a layout-effect re-check, a 1px tolerance, `data-stuck` set directly, and `--bots-pin-max` set from the scroller's height. Verify: e2e scrolls a root above, into and below the view and reads `data-stuck` as top, absent, bottom, with up and down arrows.
- [x] 4.5 Replace `openNewThread` with `revealThreadRoot`, which clears both stacks, and make the unread-divider jump on entry subtract the top stack instead of the band. Verify: e2e presses a top pin and a bottom pin and finds each root clear of the remaining pins and its thread open.
- [x] 4.6 Remove `.bots-unread-threads` and its CSS. Add a visually hidden polite status with the count. Verify: e2e finds no band and reads "2 threads with new replies", then "1 thread with new replies" after opening one.

## 5. Tests and checks

- [x] 5.1 Update `scripts/bots-ui.test.mjs`'s band test to the pins, and adjust any test that reads a new reply bar inside its message. Verify: `npm run test:bots-ui` passes.
- [ ] 5.2 Add the specs' scenarios to `e2e/bots.spec.ts`. Verify: `npm run test:e2e -- e2e/bots.spec.ts` passes in Docker.
- [x] 5.3 Build workspace dependencies, then run the TypeScript build, `npm run lint`, `npm run check:ui` and `npm run test:workspace-models`, keeping the bounded `node --test` flags. Verify: all pass.
- [x] 5.4 Look at the chat at 390px with touch and at 960px with a mouse (terminay-ui skill). Verify: screenshots of both are saved in the scratchpad.
- [x] 5.5 Run `openspec validate --all` and `openspec validate --all --archived`. Verify: this change reports no errors.

## Context

Chat renders a scroller, `.bots-scroll.bots-msgs` (ref `scroller` in `BotChat.tsx`). It has padding `var(--bots-msgs-pad)` above and below and `var(--tds-g)` at the sides. Inside it, in order, are:

- the history edge;
- the transcript, `.bots-tx--chat` (ref `transcript`): a flex column of `.bots-msg` rows with a 4px gap;
- start failures.

Today:

- `BotChat` works out `threads`, a map from root key to `{ summary, isNew }`, and `newThreads`, the roots marked new in order. It draws the sticky `.bots-unread-threads` band, offset by `--bots-msgs-pad` so it is flush under the header. It also reads the band's height in two places: the jump to the unread divider when Chat opens, and `openNewThread`.
- `ReplyBar` sits inside each message's `.bots-msg__main`.
- `MessageActions` is a floating card at `top:-12px` that shows on `:hover` and `:focus-within`.
- The message menu is the app's `src/components/ContextMenu.tsx`, opened at a point from a `MessageMenuRequest`. That component already accepts `anchor`: it then opens through the design system's `Popup`, joined to the button as one shape (rule 27), or as a sheet on a narrow window.
- User rows carry `tabIndex` and `data-terminay-message-key` on `.bots-msg`. Bot messages carry them on the inner `.bots-md` or file wrapper.
- The thread panel renders its root and replies with `BotTranscript`, inside `.bots-thread__body`. It passes `onMessageMenu` but no `onOpenThread`.

The change stays in the renderer. It crosses no Electron privilege, project/window or terminal-session boundary. Read positions, "new" and acknowledgement come from the same data as today (ADR-0093, ADR-0135). Guest-authored messages render through `guestAuthor` as now (ADR-0177).

## Goals / Non-Goals

**Goals:**

- Show which threads have unread replies, wherever their roots are, using one-line pins stacked at the message area's top and bottom edges.
- Draw a hover toolbar that never covers the hovered message's text:
  - labelled actions plus More (rules 24, 27, 35);
  - reachable on touch;
  - out of the way while text is selected.
- Make read reply bars quiet, tint the user's rows, give the user a picture-shaped avatar, and keep the ring for the keyboard.

**Non-Goals:**

- Folding a long stack into "+N more".
- Collapsing repeated server-stop notices.
- Shortening forge URLs.
- Grouping messages under one header.
- Any change to Sessions transcripts, which keep turn grouping and no toolbar.
- Any server, protocol or storage change.

## Decisions

### A pin is the reply bar, moved out of the message

`position: sticky` only sticks within its containing block, so a bar inside `.bots-msg` could never leave its message. For a root whose thread is marked new, `BotTranscript` returns `[row, pin]`. The pin is `.bots-pin`, a direct child of `.bots-tx--chat`. A thread that isn't new keeps its in-message `ReplyBar`.

How the settled pin reads as part of its message:

- A negative top margin equal to the transcript's gap.
- The same tint as its row.
- `.bots-msg:hover + .bots-pin` shares the row's hover fill.

The pin keeps `data-terminay-bot-thread-replies` and adds `data-terminay-bot-thread-root`, so tests look it up by root.

*Alternative: a separate overlay list at each edge.* Rejected. It duplicates the bar and can't settle smoothly into its message.

### Stack offsets come from order, clamped to what fits

Pin *i* of *n* gets two custom properties, `--i` and `--n`. Its sticky offsets are:

```css
top:    calc(-1 * var(--bots-msgs-pad) + min(var(--i),           var(--bots-pin-max) - 1) * var(--bots-pin-h));
bottom: calc(-1 * var(--bots-msgs-pad) + min(var(--n) - 1 - var(--i), var(--bots-pin-max) - 1) * var(--bots-pin-h));
```

With both `top` and `bottom` set, the browser sticks the pin at whichever edge it would otherwise leave through. The negative padding is needed because a sticky box stops at the scroller's padding edge. This is the finding behind rule 63's flush band, and it holds for any sticky descendant of the scroller.

- **Height.** `--bots-pin-h` is the pin's exact height, `height` not `min-height`. It is `max(var(--tds-hit), calc(28px * var(--content-zoom, 1)))`, so a pin is always a hit target tall, 44px on touch. Settled and stuck content both fit one line inside it, so the two states never differ in height (ADR-0169).
- **Cap.** `--bots-pin-max` is set on the scroller by script: `max(1, floor(clientHeight * 0.4 / pinHeight))`. Pins past the cap share the outermost slot; a later pin paints over an earlier one there. Short windows, a grown composer or heavy zoom can't push the two stacks into each other.
- **Containment.** A sticky pin can't leave `.bots-tx--chat`. When start failures are shown below the transcript, the bottom stack rests on the transcript's end rather than on the composer. That is accepted: the failures are themselves the thing to read.

*Alternative: compute each pin's offset per edge in script.* Rejected. Moving a sticky element's offset changes whether it is stuck, which loops.

### Stuck state is set on the element, not in React state

Each pin renders both its settled content (faces, count, last reply) and its stuck content (author, time, excerpt, count, arrow). CSS shows one by `data-stuck="top" | "bottom"`.

`updatePinStuck(scroller)`, in `transcriptChrome.ts`, keeps that attribute current. `BotChat` calls it:

- **Inputs.** One scroll listener, throttled to one `requestAnimationFrame`, plus a `ResizeObserver` on both the scroller and the transcript. Images decoding, history prepending and zoom all resize the transcript.
- **Check.** It compares each pin's box with its root row's box, `[data-terminay-bot-row]`, which is set on every `.bots-msg` in Chat. The comparison allows 1px for sub-pixel layout:
  - pin top more than 1px below the row's bottom → stuck at the top;
  - pin top more than 1px above it → stuck at the bottom.
- **After renders.** It also re-runs in a `useLayoutEffect` whenever the shown messages or threads change, so a re-render never shows a stale state for a frame. Typing in the composer doesn't re-run it.

This keeps scrolling free of React renders, after the Sessions list performance work (#955, #957).

### Pressing a pin

A settled pin opens the thread as its reply bar would. A stuck pin opens the thread and then scrolls the root row so it clears both stacks:

- If the root is above, its top lands below the remaining top-stuck pins.
- If it is below, the root's bottom, with its pin, lands above the remaining bottom-stuck pins.

`openNewThread` goes. `openPin` opens the thread and, for a stuck pin, marks the root to reveal; a layout effect scrolls it once its pin has gone back into the row, using those stack heights instead of the band's. Pressing the pin of a thread already open beside Chat only marks it read. The unread-divider jump on entry also subtracts the top stack's height in place of the band's.

Opening a thread adds it to `openedThreads`, which clears `isNew`, so the pin renders back as a plain reply bar. Focus follows "Opening a thread leaves the reply composer unfocused" unchanged.

### Announcing the count

The band's announcement moves to a visually hidden `role="status"` element in the chat. It reads "1 thread with new replies" or "N threads with new replies", and is empty when none is left.

### The toolbar is a tab on the row's top edge

`MessageActions` becomes `.bots-msg__toolbar`, rendered in every Chat and thread-panel row that has `onMessageMenu`:

- **Placement.** `position: absolute; bottom: 100%`, toward the row's end, so it covers only space above the row, never the hovered message's text.
- **Fill.** Its background is the row's opaque fill, through `--bots-row-fill`:
  - plain rows: `--tds-hover`;
  - your rows: `--tds-row` at rest and `--tds-selected` when hovered.
  
  The fill is opaque because the tab overlaps the message above. Its top corners take `--tds-radius`. Two pseudo-element fillets, radial gradients in `--bots-row-fill`, curve it into the row's top edge.
- **When it shows.** On `:hover`, on `:focus-visible` or `:has(:focus-visible)` (your rows take focus themselves), and while the row carries `data-menu-open`. A row whose thread is open carries `data-thread-open`, which keeps only the fill. Hiding waits 50ms: Tab blurs the row before it focuses a tool, and a hidden tool can't take focus.
- **Tab order.** The toolbar is the row's last child, so Tab reaches it after the message it acts on.
- **Near the top edge.** On `pointerenter`, `focusin` and, for the hovered row, scrolling, the row checks whether the space above it is in view: below the scroller's top plus the top pin stack plus the tab's height. If not, it sets `data-toolbar="inside"`, and the tab sits inside the row's top edge at the end of the header line. The header line holds only the name and time, so no text is covered.
- **Touch.** Under `(hover: none)`, only More shows, always, at the end of the header line, which grows to a touch target's height (rule 24). Its menu already holds Quote and Reply in thread.
- **Actions.** Text `Button`s from the design system: **Reply** in Chat, **Quote** in the thread panel. Rule 35 allows only Back, Close, Add, Search and More as bare icons. Quote is left out when the message's stored text is blank. A bot's images join its transcript text as Markdown, so the toolbar and the pin excerpt read the stored message, carried in `MessageMeta`, not the transcript item.

### More reuses the message menu, anchored

More is an `IconButton` with the More icon. Pressing it calls `onMessageMenu` with the same `MessageMenuRequest` a right-click makes, plus `anchor: HTMLElement`, the More button. `BotChat.openMenu` stores the anchor, and the existing `ContextMenu` opens with `anchor`: joined to More on a wide window, or as a sheet on a narrow one. Both paths therefore build one item list, Quote, Reply in thread, Edit message, then Delete message or "Delete message and replies", with no second item type.

- **Open state.** While `menu?.id` names a row, `BotChat` passes `menuOpenKey`, and the row sets `data-menu-open`, so the toolbar stays while focus is in the menu.
- **Selection.** The toolbar's buttons capture the current selection on `pointerdown`, before a click can collapse it. They reuse `selectionWithin` and the `rightDownSelection` pattern. That way More's Quote, and the toolbar's own Quote, quote a selection wholly inside the message.
- **Quote.** The toolbar's Quote sends a request with `intent: 'quote'`, which `openMenu` handles by quoting at once.

*Alternative: the design system's `MenuButton`.* Rejected. It hides its open state and uses a different item type and selectors, and it can't see a selection made before it renders.

### Hiding the toolbar while selecting text

On `pointerdown` with `button === 0` in the Chat scroller or the thread body, the scroller gets `data-selecting`. Presses on a button, link, input, `summary`, audio, video or the toolbar don't count. The attribute is cleared on window `pointerup`, `pointercancel` and `blur`. CSS hides every toolbar while it is set.

### Tint, avatar and focus ring

- **Rows.** Chat and thread-panel rows become full-bleed: margin `0 calc(-1 * var(--tds-g))`, padding `8px var(--tds-g)`, square corners. Text stays on the same ruler, and the tab joins a straight edge.
- **Your rows.** `.bots-msg--user` takes `--tds-row` as its fill.
- **Your avatar.** The "You" box becomes the bot picture avatar's size and shape, `--tds-selected` with a `User` icon.
- **Avatar on its line.** `--bots-head-h` is the header line's height: the avatar's 28px with a mouse, `--tds-hit` on touch where More sits on it. The header's padding centres its line in it, keeping name and time on one baseline, and the avatar's top margin centres it on the same line.
- **Focus ring.** The ring moves to the row, `.bots-msg:is(:focus-visible, :has(:focus-visible))`, so it surrounds the row for user and bot messages alike, and the inner focusable gets no outline of its own. A pointer press shows no ring and no stuck toolbar.
- **Tokens.** Removing `.bots-msg__actions`' raw `z-index` lowers a `check:ui` count. It is recorded with `npm run check:ui -- --update`.

### Read reply bars

`.bots-replies__count` takes the secondary colour at normal weight. `.bots-replies--new .bots-replies__count` takes the accent colour, bold, and its text is `replyCountLabel(n) + ' · new'`, which gives "1 reply · new" and "3 replies · new". The `::after` dot goes.

### Excerpts

`pinExcerpt(text, attachments)` in `threadModel.ts`:

- It strips Markdown marks and collapses whitespace to one line.
- It returns the whole line; CSS cuts it with an ellipsis.
- An empty text falls back to the attachments: "Image", "2 images", "File" or "N files".

## Risks / Trade-offs

- **Very many unread threads share the outermost slot.** → Accepted for now; "+N more" is a non-goal. Opening a thread removes its pin.
- **The tab covers the end of the message above's last line while a message is hovered.** → It shows only during hover or focus, hides while text is selected, and Slack makes the same trade.
- **A tall root partly in view keeps its pin stuck at the bottom, with a down arrow, until its bottom arrives.** → Its reply bar really is below. The arrow is honest.
- **`data-stuck` is set outside React.** → The check re-runs in a layout effect whenever the shown messages or threads change, and on scroll and resize. CSS alone reads it.
- **Bottom pins rest on start failures when those are shown.** → Noted in Decisions. They're rare and need reading anyway.

## Migration Plan

No data changes. A rollback is a plain revert.

## Open Questions

None.

## Why

The bot chat works, but it is hard to read. The owner explored three layouts on a design canvas and chose a refinement of the current one. Five things came out of that review:

- **You can't tell which threads have new replies.** "3 threads with new replies" is a count pinned over the chat. It doesn't say which messages they hang off, so you have to press it repeatedly or scroll looking for a small dot.
- **The hover action looks broken.** The Reply in thread button is a lone 28×26 icon in a floating card. It sits half over the message's top edge and its focus outline, and its corner radii don't match the card's. It is also the only hover action: Quote, Edit and Delete need a right-click (rule 24), and a bare icon breaks rule 35.
- **Read threads still look unread.** A reply bar is blue and semibold whether or not its thread is read. Only a 6px dot tells the two apart.
- **Your messages don't stand out.** They have no tint (rule 59 asks for one), and "You" is a small text box rather than an avatar like the bots have.
- **Clicking a message draws the keyboard ring.** A mouse click focuses the message, which then shows the same accent outline as keyboard focus.

## What Changes

- **Unread threads pin themselves.** The "N threads with new replies" band goes. Each thread with replies this device hasn't read gets a one-line pin in its message's reply-bar slot:
  - Scrolled above the view, the pin sticks to the top of the message area, stacked in message order.
  - Not yet reached, it sticks to the bottom, above the composer.
  - Scrolled into view, it sits under its message as the reply bar.
  - While stuck, it shows the author, the time, the message's first line, the reply count marked new, and an arrow toward the message.
  - Pressing a stuck pin brings its message into view and opens the thread. Opening the thread unpins it.
- **Hover toolbar above the message.** On hover or keyboard focus, or while its menu is open, a message shows a small toolbar:
  - It sits on the message's top edge as a tab, in the message's own opaque hover fill, with curved joins. It never covers the message's own text.
  - It holds **Reply** (Reply in thread) and **More** on a top-level message in Chat. Thread replies and the thread's root show **Quote** and **More**. Quote is left out when the message has no text.
  - More opens the same message menu as a right-click, joined flush to the More button (rule 27).
  - The toolbar hides while the user drag-selects text. On a touch screen only More shows, always, at the end of the message's header line (rule 24).
- **Read reply bars are quiet.** A read thread's reply count is secondary text at normal weight. A new one is accent and bold and ends in "· new", with no loose dot.
- **Your messages are a tinted row.** In Chat and the thread panel, each of your messages has a full-width tinted background, and the bots' have none (rule 59). Your avatar takes the size and shape of a bot's picture avatar and shows a person mark.
- **One avatar per message.** Every message in Chat and the thread panel keeps its own avatar, name and time, so each thread's reply bar clearly belongs to one message.
- **The ring is for the keyboard.** A message shows the accent ring only on keyboard focus (rule 25). A message whose menu or thread is open keeps its hover fill.

Explored but not in this change: one line for repeated "server stopped" notices, short links for forge URLs, and a `+N more` fold for long pin stacks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`:
  - "Unread threads band" is replaced by "Unread thread pins", plus "Pressing an unread thread pin" and "Unread thread count is announced".
  - "Clearing all unreads" no longer names a band.
  - Adds "Your messages hang as a tinted row" and "Message hover toolbar".
- `bot-message-log`: "Reply in thread" uses the toolbar's Reply and More, and a read reply bar is plain.

## Impact

- `src/workspace/bots/BotChat.tsx`:
  - The pin stack and stuck tracking.
  - Jump-and-open.
  - The unread-divider jump offset.
  - The anchored message menu, its open state, and Quote from the toolbar.
- `src/workspace/bots/BotTranscript.tsx`:
  - The toolbar, the reply bar and pin markup, and your message's avatar.
  - A row-level key for measuring.
- `src/workspace/bots/BotThreadPanel.tsx`: the toolbar on the root and replies, and the drag-select guard.
- `src/workspace/bots/threadModel.ts` and its test: the one-line excerpt helper.
- `src/workspace/bots/botPanels.css`: tokens only. `scripts/ui-adherence/counts.json` is updated if a count falls.
- Tests:
  - `scripts/bots-ui.test.mjs` asserts the band today.
  - `e2e/bots.spec.ts` reads the reply bar and menus.
- No server, protocol or storage change. Read positions and "new" are worked out as today.

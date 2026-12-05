## Why

A bot's chat is a stream of messages. When a bot runs for weeks (it does the weekly
shop, keeps two issues in flight, watches the commute, collects the news), the
user has to scroll through that stream to learn where things stand: how many days
since the last shop, which issues are running, when the next train is. Nothing
in the bot tab shows the bot's current state at a glance, and nothing lets the
user act on that state with one click.

## What Changes

- A bot can show a **banner**: a short, wide page it writes in HTML, shown in its
  bot tab directly under the header, above the chat. It is up to 400 pixels tall
  on a wide page and up to 300 pixels on a page narrower than 600 pixels, always
  the full width, and grows with its content up to that height. It never scrolls
  and the user cannot resize it.
- Every banner has a **summary**: one line of formatted text that is shown
  instead of the banner when the user collapses it. The user can collapse and
  expand the banner; only the bot can remove it.
- The banner runs its own script inside the existing app-view sandbox, with no
  network. The bot can replace its whole page, or only send it new **data** and
  a new summary, which the page reads and is told about while it is open.
- The bot declares **actions** with each banner: named messages with
  placeholders. A button in the page calls an action by name. Pressing it posts
  that message in chat as the user, labelled as sent from the banner, and it
  starts a session exactly as a typed message does. The page can only call
  actions the bot declared, only on the user's own click or key press, and at
  most once per gesture. Because the bot wrote the words, such a message is not
  used to learn lasting rules.
- New runtime tools let an execution set (from an HTML file it wrote), read,
  update the data and summary of, and clear its own bot's banner. `banner_get` also reports how tall the banner measured
  where it was last shown, so the bot can see that its page overflowed and fix
  it.
- Every execution briefing tells the bot about the banner: what it is for, the
  size it has to fit, how to write the summary, and how to declare actions.

## Capabilities

### New Capabilities

- `bot-banner`: the bot's banner: its content, summary, data and actions; how
  it is stored, sized, collapsed and shown in the bot tab; the sandbox it runs
  in; how its actions post messages; and the runtime tools that manage it.

### Modified Capabilities

- `bot-message-log`: the scoped runtime tools include management of the calling
  bot's banner, and a user message posted by a banner action carries that origin
  in the log.
- `terminay-bots`: Remembering rules does not queue a remember execution for a
  message posted by a banner action.

## Impact

- `packages/protocol`: banner record, operations, and the banner origin on a
  user message.
- `packages/server-core/src/botService`: banner storage beside the bot's message
  state, runtime tools, protocol operations for banner reads, actions and fit
  reports, a split of `postUserMessage` so an action is checked and stored in
  one serialized step, briefing text, and removal when the bot is deleted.
- `src/workspace/bots`: a banner component under the bot tab header, the
  device-local collapsed state, and the "from banner" label on chat messages.
- `src/workspace/appWindows/viewDocument.ts`, a new banner view bridge, and
  `public/app-view.html`: a banner view source with a no-network policy, the
  `terminay.act`, `terminay.onData` and `terminay.openLink` script interface,
  and the banner action as a gesture-only request.
- E2E coverage for a bot banner: shown, collapsed, an action posting a message.

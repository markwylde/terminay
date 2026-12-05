## Context

A bot tab (`src/workspace/bots/BotTab.tsx`) draws `BotTabHeader`, then in Chat
mode `BotChat`. Everything a bot does reaches the user through its durable
message log (ADR-0093). Executions talk to the server through the scoped
bot-runtime MCP tools in `packages/server-core/src/botService/runtime.ts`.
Their responses are capped at 8 KiB (`bounded()`), and the runtime bridge
(`runtimeBridge.ts`) kills a stream whose request line passes 128 KiB. Clients
use the `bots.*` protocol operations. `BotChat` and `BotThreadPanel` each
follow a bot's changes by reading `bots.messages.events` from a cursor whenever
`client.watch` pushes.

Terminay already runs model-authored HTML: app windows (ADR-0038) and file
previews (ADR-0042) run in the self-sandboxing proxy `public/app-view.html`,
with a content security policy built by `src/workspace/appWindows/viewDocument.ts`
and a JSON-RPC bridge (`viewBridge.ts`). The proxy passes `ui/message` and
`ui/open-link` on only while `navigator.userActivation.isActive`. That flag
stays true for about five seconds after a gesture and the proxy does not use it
up.

`BotService.postUserMessage` stores the message inside the bot's `serialize`
section, then starts the reply execution and queues a remember pass.
`serialize` is a promise chain and cannot be entered again from inside itself.

## Goals / Non-Goals

**Goals:**

- A bot can put a short, wide, script-running page under its chat header and
  keep it up to date without posting chat messages.
- The user can collapse it to one line but cannot remove it.
- A button in the page can start work with exactly the effect of a typed
  message, and only the bot decides what that message can say.
- The bot learns when its page does not fit.

**Non-Goals:**

- Network access from the page, or any live data source other than the bot.
- Banners outside the bot tab (Bots section cards, Home, notifications).
- More than one banner per bot.
- Rendering or measuring the page on the server.
- User resizing, scrolling or dismissing.

## Decisions

### D1. Storage: `banner.json` beside `messages.json`, written first

`BotMessages` gains a banner store. `banner.json` in the bot's message
directory holds `{ revision, contentRevision, updatedAt, banner | null, keys }`.
It is written with `writeFileDurablySync` (`mode 0o600`, `keepPrevious`). After
a clear, the file stays as a tombstone (`banner: null`) so revisions keep
increasing and idempotency keys are not forgotten. Keys are kept for the last
64 writes, each with a hash of its arguments.

The banner is kept out of `messages.json` because every message save rewrites
that file, and it would carry the 256 KiB page each time.

Order: `banner.json` is written first. Then a `banner.changed` event (subject:
the bot ID, revision: the banner revision) goes into the message state through
the existing `change`/`save` path. If that event write fails, for example
because message storage is full, the banner change still stands and the tool
call succeeds. Clients then catch up on their next read, because
`bots.banner.get` always returns the current banner. Clearing chat history
leaves `banner.json` alone. `removeBot` deletes the directory and drops the
banner cache and fit reports.

Boundary: server-owned persistence. The only banner state a client keeps is
whether it is collapsed.

### D2. Runtime tools fit the existing request and response bounds

The tools are `banner_get`, `banner_set`, `banner_data` and `banner_clear`.

- `banner_set { path, summary, data?, actions?, revision, key }` reads the page
  from a file in the container, through the same reader and path checks as
  `chat_post` attachments (`readBotAttachment`), with a 256 KiB cap and UTF-8
  validation. The page never travels as a tool argument, so the 128 KiB request
  line is not at risk. Inline `data` is capped at 32 KiB.
- `banner_data { data?, summary?, revision, key }` needs at least one of the
  two. It does not change `contentRevision`.
- `banner_clear { revision, key }`.
- `banner_get { part?: 'content' | 'data', cursor?, actionId? }`. Without
  `part` it returns the overview: summary, revisions, time, `{ id, label }` per
  action, byte sizes and fit. `part` returns a 6 KiB slice with a cursor.
  `actionId` returns that action's message. Each response stays under the 8 KiB
  bound; a test reads back the largest legal banner.

Each write runs inside the runtime's per-bot mutation chain. It looks the key
up first: the same arguments return the stored result, and different arguments
are a `conflict`. Then it checks `revision`, then validates, then writes.
Actions are validated at set time: ids, unique, labels, messages, and placeholder
syntax `\{([A-Za-z0-9_]{1,40})\}`, where any other brace is literal.

Boundary: the bot-runtime capability. A tool can only reach the calling bot's
banner (`source.botId`).

### D3. The page runs as view source `banner`, with no network and a narrow bridge

`ViewSource` gains `{ kind: 'banner' }`. `buildViewDocument` gives it the file
policy (`connect-src 'none'`, `frame-src 'none'`, inline script and style,
`data:`/`blob:` media) and leaves out the mirror loader, as it does for files.
It injects a banner bootstrap that:

- runs the `ui/initialize` handshake and applies the theme variables from the
  host context, as the agent bootstrap does;
- defines a frozen `window.terminay` with `data`, `onData(fn)`,
  `act(id, values)` (a `ui/message` request whose only parameter is
  `terminayBannerAction: { id, values }`) and
  `openLink(url)` (`ui/open-link`);
- reports `{ height: max(root box height, body.scrollHeight) }` (the
  document's own scroll height never falls below the frame, which starts at
  the cap, so it cannot report a short page) through
  `ui/notifications/size-changed` on a `ResizeObserver` of the root and the
  body.

The frame starts at the cap height, so a page sized to the frame (`100vh`)
still reports its content height, measured from the body. The briefing
also tells bots not to size the page to the frame.

An action rides on `ui/message` because the proxy already passes that request
on only during a recorded gesture (ADR-0038). The proxy is unchanged, so the
copy terminay.com serves for hosted sessions stays in step with no second
deployment. The bridge refuses a `ui/message` that does not carry
`terminayBannerAction`, so a page still cannot send words of its own.

The banner does not reuse `AppViewBridge`, which would make it implement
`sendMessage`, `updateContext` and `viewRequest`. It gets a small
`BannerViewBridge`:

- It accepts messages only when `event.source` is its own proxy frame's
  `contentWindow`.
- It answers `ui/initialize`, and handles `size-changed`, `initialized`,
  `ui/message` carrying `terminayBannerAction`, and `ui/open-link`.
- It refuses every other method with a JSON-RPC error.
- It sends `terminay/banner-data` notifications.

Links are allowed because a news or issue banner exists to point at things. They
need a gesture (the proxy enforces it) and are limited to one a second.

Boundary: the ADR-0038/0042 sandbox. The banner adds one gesture-only request
method and no authority.

### D4. Actions: checked against the content revision, then posted through the normal path

Path: view → proxy (gesture check) → `BannerViewBridge` (at most one action
every 5 seconds per banner, so one activation window yields at most one
message) → `bots.banner.act { botId, contentRevision, actionId, values, key }`
→ server.

`BotService.postUserMessage` is split:

1. `storeUserMessage(botId, body, key, uploads, threadId, options)` does the
   serialized store. `options` carries an `origin` and a `prepare` callback.
   `prepare` runs inside the same serialized section, before redaction, and
   returns the message body.
2. Starting the reply and queueing the remember pass happen after the store,
   as they do today.

`postUserMessage` keeps its signature and calls both steps.

`bots.banner.act` calls `storeUserMessage` with a `prepare` that checks, inside
the serialized section, in this order:

1. the bot is enabled;
2. the banner's `contentRevision` equals the one sent (otherwise `conflict`);
3. the action is declared (otherwise `not-found`);
4. the values: at most 16, each a string or finite number of at most 256 bytes,
   no control characters, names matching the placeholder syntax;
5. it fills the template in one left-to-right pass, refusing a missing value
   and writing numbers with `String(n)`.

Doing all of this inside one serialized section removes the window between
check and post, without calling `serialize` from inside itself. The command
returns once the message is stored. Starting the execution goes on without the
page waiting for it. The remember pass is skipped for messages with an origin
(D5).

The action's revision is the content revision, not the banner revision, so
`banner_data` does not make every click stale.

Alternatives:

- The page sends free text through `ui/message`. The page would then write
  user messages.
- A confirm dialog per click. Rejected: the user decided a click counts as a
  typed message.

Boundaries:

- The renderer is untrusted, so the server validates everything again.
- `bots.banner.act` needs the same bot authority as `bots.messages.post` and
  records the viewer the same way.

### D5. Origin on the user message, and no Remember pass for it

`BotMessage` gains `origin?: { kind: 'banner'; actionId; label; values }`. It
is set only through `storeUserMessage` options, and `bots.messages.post` never
passes one. `BotChat` shows "from banner" beside the time. `chat_get`,
`chat_list` summaries and the briefing's trigger message include the origin, so
the bot sees the values as data.

The words of a banner message were written by the bot, so the remember pass,
which turns a user's words into lasting rules, is not queued for it (MODIFIED
`terminay-bots` Remembering rules).

### D6. `BotBanner` renders under the header with its own event loop

`BotTab` renders `BotBanner` in Chat mode, between the header's alerts and
`BotChat`, the full width of the tab.

- `bots.banner.get` returns the banner plus an `eventsCursor` taken in the same
  snapshot.
- `BotBanner` runs its own small loop on `client.watch`, like
  `BotThreadPanel`. It reads events from its cursor and refetches on
  `banner.changed`, `messages.cleared` or a gap. `BotChat`'s loop is left as it
  is.
- When `contentRevision` changes, it builds a new frame. When only the
  revision changes, it posts `terminay/banner-data` with
  `{ data, summary }`.
- The frame is `min(reported, cap)` tall, where cap is 400 if the page width is
  at least `BOT_NARROW_WIDTH` and 300 otherwise. It has `overflow: hidden` and
  no handle.
- Collapsed, the frame is unmounted and only the strip remains. Expanding
  builds the frame again. While the tab is hidden, the frame stays mounted and
  data still flows.
- `view-gone` from the proxy unmounts the frame and the strip says the banner
  closed itself, until the next revision.
- A refused action shows its reason in the strip until the next action or
  banner change.
- The focus guard from `AppWindowHost` applies: if the frame takes focus
  without activation, focus goes back to the composer.

The strip has one `Button` (icon, `aria-label`, `aria-expanded`). It shows the
summary when collapsed, and "Updated <relative time>" when expanded. The
collapsed state is kept in `localStorage` under a server and bot key, in the
style of `botPaneWidth.ts`. Everything follows the `terminay-ui` rules.

### D7. The summary is rebuilt from an inert parsed document

The summary is parsed with `DOMParser` (no scripts run, no resources load) and
walked into React elements. Allowed tags map to themselves. A `span` keeps
`data-tone` only for the five tones, which map to design-system tone classes.
Everything else becomes its text. There is no `dangerouslySetInnerHTML`. CSS
keeps it to one line with an ellipsis.

### D8. Fit is reported by the client that shows the banner, and kept in memory

On a size report, `BotBanner` sends `bots.banner.fit { botId, contentRevision,
width, contentHeight }`. It sends one after the first report, then only on
change, at most once a second, and only while expanded.

The server keeps the latest report per layout (`wide` for width ≥ 600,
`narrow` otherwise) in memory, for the current content revision. A fit report
writes no file, records no event and changes no revision, so clients do not
refetch in a loop. `banner_get` adds `overflow = max(0, contentHeight - cap)`.

### D9. Briefing

`briefing()` adds one fixed banner paragraph (the points listed in the spec)
and `banner: { revision, contentRevision }`, or `{ none: true, revision }` with the revision a first `banner_set` names, to the context JSON. Remember executions get
no briefing and are unaffected.

### D10. A kit and a guide, so a banner looks like Terminay

A bot may write any page, and left alone it writes a web page: the browser's
white buttons, its own colours and padding, and an edge that does not meet
the chat's. So every banner page starts with a kit, and the bot reads a guide
to it.

- The kit (`BOT_BANNER_KIT_CSS` in `@terminay/protocol`) is one stylesheet
  every client puts ahead of the page. It sets defaults for the tokens, styles
  plain elements as Terminay draws them, and adds a few `t-` classes: a header
  row, tiles in one bordered strip, lists, columns, a status dot, a progress
  bar and the five tones. Every rule sits in `:where()`, so it weighs nothing
  and the bot's CSS always wins.
- The host sends the tokens it resolves on the banner itself
  (`BOT_BANNER_TOKENS`) with the theme handshake, including `--tds-g`, the
  banner's edge, so the page's padding matches the strip's at every width.
- Terminay's font comes inline as `@font-face` with data URLs, since a banner
  loads nothing.
- The banner itself is drawn as a card on `--tds-row`, and the kit paints the
  page's root in the same colour (a dark frame otherwise paints its own
  canvas, a shade off), so the card's colour and lines show where it begins
  and ends.
- The guide (`BOT_BANNER_GUIDE`) is read with `banner_get` and `part:
  "guide"`, not put in every briefing, which is already long. The briefing
  says to read it. It is about 3.5 KiB, inside one tool response.

## Risks / Trade-offs

- [A page takes the keyboard focus to get activation] → the focus guard (D6).
- [A page navigates away and leaks data in the URL] → the proxy removes the
  frame, but the browser may already have opened a connection. This gap is
  inherited from ADR-0038 and stated in ADR-0180.
- [A page opens a link carrying data] → links need a real gesture, are limited
  to one a second, and open in the user's browser. Stated in ADR-0180.
- [A bot copies outside text into action values] → values are bounded, have no
  control characters, and are recorded in the origin as data. Remember is
  skipped.
- [A bot writes a page that does not fit] → fit reports, the briefing, and the
  cut-off at the cap.
- [Five seconds between actions can refuse a fast second click] → the strip
  shows the reason. One gesture can never post twice.
- [Chromium does not enforce the `webrtc` directive] → carried over unchanged.

## Migration Plan

This change only adds. Bots without a banner show nothing new. Older clients
ignore the `banner.changed` event and the `origin` field. Rolling back removes
the tools and the UI, and a leftover `banner.json` is ignored.

## Open Questions

None. In-force ADR-0038 and ADR-0042 are followed, not revisited.

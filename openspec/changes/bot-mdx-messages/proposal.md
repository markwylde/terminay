## Why

A user asked a bot for a little "hello world" in fun CSS and got a grey progress bar and a ticklist, because that is all a chat message can hold (#1422). A message's embedded content is drawn from a fixed list of elements in Terminay's own look, so a bot cannot make anything its user asks for: no layout, no colour, no drawing, no animation, nothing to press.

## What Changes

- A bot's message can carry **MDX**: Markdown, HTML, CSS, SVG and React components, rendered however the bot writes it, under the message's text.
- The MDX runs in the sandbox bot banners already use: a frame with no access to Terminay and no network. A link opens in the user's browser only on the user's own click.
- The server compiles MDX when it is posted, so a bot is told about a mistake, with its place, instead of the user seeing one.
- **BREAKING** (bot tools): `chat_post` and `chat_edit` take `mdx` in place of `widget`. The fixed set of elements, its checklist and progress bar, and the 4 KiB limit are removed.
- The briefing says what MDX can do and when to use it. `<workflow id="…">` in a message's text is unchanged, and stays the way to show steps.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-live-messages`: embedded content is sandboxed MDX, not a fixed set of parts; editing, quiet edits and briefings follow.
- `bot-workflows`: the workflow briefing points to MDX, not the HTML widget, for what is not a set of steps.

## Impact

- `packages/protocol`: `mdxRevision` replaces `widget` in the message contract, with a new limit and a read operation for compiled content.
- `packages/server-core`: message store, compilation, bot service, runtime tools and briefing. It uses the `@mdx-js/mdx` dependency the server already has.
- `packages/client-core`: reading a message's compiled content.
- `src/workspace/bots`: the widget parser, view and styles are deleted; a sandboxed frame is added, sharing the banner's frame code.
- A committed guest script holds React for the frame, built as the view mirror's scripts are. No new dependency.
- Stored messages that carry an old widget show their text alone.

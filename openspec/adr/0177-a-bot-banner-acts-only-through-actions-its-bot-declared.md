# ADR-0177: A bot banner runs without network and acts only through actions its bot declared

Status: accepted
Date: 2026-12-05

## Context

A bot can show a banner: a page it writes in HTML, drawn under its chat header,
that runs its own script. Users want buttons in it ("Solve this issue", "Book
Saturday's slot") that start work. The page is model-authored, so it is
untrusted. A click in it is meant to have exactly the effect of the user typing
a message.

ADR-0038 runs untrusted HTML in a self-sandboxing proxy. It lets a view type a
message or open a link only on a user gesture the browser recorded. ADR-0042
adds a no-network policy for file previews. An agent window's view, by
contrast, may reach any `https` origin and may send free text as the user.

## Decision

1. **A banner page runs in the ADR-0038 proxy with the no-network policy of
   ADR-0042.** Its live data comes from its bot, through the server, not from
   the network. It may ask to open a link in the user's browser, but only on a
   real gesture.
2. **A banner page cannot write a user message.** It can act only by calling,
   by name, an action its bot declared with the banner. Each action is a
   message template the bot wrote. The page fills its placeholders with short,
   bounded values that contain no control characters, and they are inserted as
   text.
3. **The server checks every action call** against the banner content the page
   was loaded from, all in the same step that stores the message. It posts the
   filled message as a user message and records the action and its values as
   the message's origin. From then on it starts a fresh execution like any
   user message. It is not used to learn lasting rules, because its words are
   the bot's.
4. **The proxy passes an action call on only while the browser records user
   activation in the page.** The workspace accepts at most one per activation
   window.

## Consequences

- On a real click, a hostile or broken page can at most do three things:
  - fire one action its bot declared, with bounded values;
  - open one link in the user's browser;
  - try to navigate itself.
- It cannot send prose as the user, and it cannot act as it loads.
- Two channels can still carry data off the machine:
  - a link the user clicks, whose URL can carry data;
  - a self-navigation, which the proxy refuses, but only after the browser may
    already have opened a connection (the gap ADR-0038 records).
  The banner adds no other channel.
- Pages that want live outside data, such as train times or prices, depend on
  the bot pushing data to them. That costs bot work, and it is the price of
  point 1.
- Any later bot-authored surface that runs script and acts for the user starts
  from this pattern: actions declared by the bot and checked by the server, not
  free text from the page.
- Chromium still does not enforce the `webrtc` directive, as ADR-0038 records.

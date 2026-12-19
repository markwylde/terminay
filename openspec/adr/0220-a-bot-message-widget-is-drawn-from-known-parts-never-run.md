# ADR-0220: A bot message widget is drawn from known parts, never run

Status: accepted
Date: 2026-12-19

## Context

Bots need to show progress inside a chat message: a checklist, a bar, a toned
word. The HTML is written by a model, so it is untrusted, and Chat is part of
the privileged workspace page. ADR-0180 lets a bot's banner run its own page in
a sandboxed frame. A chat holds many messages, and none of them needs a script.

## Decision

1. **A widget is data beside a message's text, not markup in it.** Message
   Markdown keeps escaping HTML. The text alone must make sense, and is what
   notifications, search and excerpts use.
2. **The client parses a widget in an inert document and draws it from a closed
   set of parts.** Bot markup is never given to the DOM. An unknown
   element is replaced by its contents; scripts, styles and other attributes
   are dropped.
3. **A widget cannot act.** It has no script, no network and no controls. A
   link opens in the user's browser on a click. Anything that acts for the user
   belongs to the banner, under ADR-0180.
4. **A bot's edit is never an alert.** Only a post notifies.

## Rejected alternatives

- **A sandboxed frame per message.** Dozens of frames in one scrolling list,
  each measured for height, to run nothing.
- **HTML allowed in message Markdown.** It would widen every bot message and
  session transcript to carry markup.
- **A structured task model.** It would need a schema change for each new shape.

## Consequences

- A new kind of part is a deliberate change to the client, reviewed as one.
- A widget cannot be styled by its bot, so it always looks like Terminay.
- The server can store a widget that draws nothing; the message's text remains.

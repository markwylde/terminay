## Context

`BotTranscript` renders `.bots-tx bots-tx--chat` in Chat and the thread
panel, and `.bots-tx` in a session's view in Sessions. `botPanels.css` caps
`.bots-tx` at `calc(820px * var(--content-zoom, 1))`. In Chat,
`.bots-tx--chat { max-width: 860px }` has the same specificity and comes
later, so Chat was held to a fixed 860px and the zoom-scaled width only ever
applied in Sessions. The thread panel overrides both with
`.bots-thread__body > .bots-tx { max-width: none }`. A composer cap of
`calc(820px * zoom)` is already overridden by a later `max-width: none`, so in
a wide pane the composer is far wider than the messages above it.

The transcript sits in `.bots-msgs`, which has `var(--tds-g)` inline padding
(24px from 600px up). The chat composer's box starts 8px in. With the caps
gone, the transcript spans the scroll area's content box. That is about 24px
narrower than the composer box, which is the same inset the design uses for
text inside the composer.

The change is renderer CSS only. It crosses no host, server, or security
boundary.

## Goals / Non-Goals

- Goal: Chat and Sessions transcripts span their scroll area's content width
  at any window width and zoom.
- Non-goal: changing paddings or the composer, message layout, the context
  rail, the phone layout, or the thread panel, which already fills its pane.

## Decisions

- **Remove the cap rather than raise it.** The issue asks for full width; any
  larger number would be just as arbitrary. `.bots-tx` and `.bots-tx--chat`
  lose their `max-width`, so the thread panel's `max-width: none` override has
  nothing left to undo. It is left in place because it is harmless.
- **Sessions too.** It shares the base `.bots-tx` rule. Keeping a cap there
  would leave one bot transcript narrow for no stated reason, and would keep
  the zoom-scaled reading width alive only in Sessions.
- **"Full width" means the scroll area's content box.** The existing page
  padding stays, so messages keep their gutter from the pane edge and the
  scrollbar.
- **Inline content keeps its own limits.** Images, attachments, and plan cards
  keep their existing `max-width`s. Only the transcript column changes.
- **Remove dead CSS.** The overridden composer `max-width` and its comment,
  "Composer lines up with the transcript column", go too.

## Risks / Trade-offs

- [Long prose lines are harder to read on very wide windows] → The user asked
  for this explicitly, and the context rail and window width still bound it.

## Migration Plan

None. Rolling back restores the caps.

## Open Questions

None.

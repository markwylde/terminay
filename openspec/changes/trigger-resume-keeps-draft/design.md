## Context

`BotTriggerEditor` holds the draft in component state and takes one callback,
`onSaved`, which the panel uses to unmount it and re-read. The Needs you banner
inside the editor is given the same callback for Resume.

## Goals / Non-Goals

- Goal: Resume never discards the draft.
- Non-goal: changing Save, Close, the row's Resume, or any layout.

## Decisions

- The editor takes a separate, required `onResumed` callback; the panel passes its
  immediate re-read. The sheet stays mounted, so the draft survives, and the
  fresh trigger (without a blocker) removes the banner.
- No security or architectural boundary is crossed: the renderer calls the
  same `resumeTrigger` as before.

## Risks / Trade-offs

- [Resume runs the stored prompt while edits are unsaved] → The sheet stays
  open with Save offered. Saving on Resume was rejected: it would commit text
  the user did not choose to save.
- The draft keeps the values it was opened with for untouched fields, as it
  already does when a trigger changes elsewhere while the sheet is open.

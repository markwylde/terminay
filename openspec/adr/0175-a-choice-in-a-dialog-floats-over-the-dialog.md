# ADR-0175: A choice in a dialog floats over the dialog

Status: accepted
Date: 2026-12-05
Supersedes: none

## Context

ADR-0166 makes every panel a button opens the shared `Popup` anchored to it, and lets a popup opened from inside another stack on it. The shared `Confirm` dialog was an exception: a `Choice` inside it rendered its options in the dialog's own flow, so that nothing was stacked on a dialog. That made the dialog grow and, because it is centred, jump upwards whenever the choice opened (issue #804).

## Decision

1. A `Choice` inside a dialog opens the same shared `Popup` as anywhere else, drawn over the dialog: joined to its box from 600px, a titled sheet under 600px. The dialog never changes size or position because a choice in it opened.
2. A popup anchored inside a dialog stacks on that dialog, as one anchored inside a menu or sheet does. Closing it leaves the dialog open. Closing the dialog closes it first.
3. The design system has no in-flow option list. Any future control that offers options inside a dialog uses `Popup` too.

## Consequences

- One menu implementation and one look for every choice, whether or not it is in a dialog.
- A dialog is no longer guaranteed to be the topmost overlay while it is open. Code that needs the topmost overlay asks `useOnlyOverlay`'s stack rather than assuming the dialog is on top.
- Whether a popup stacks is decided by where its anchor is in the DOM (inside a menu, a sheet or a dialog), as for nested menus.
- Content a selection reveals can still change a dialog's height. This decision covers opening options, not answers.

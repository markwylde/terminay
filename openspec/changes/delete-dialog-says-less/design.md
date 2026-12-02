## Context

The folder and worktree delete question (`src/components/folders/FolderDeleteDialog.tsx`)
is a hand-built dialog: its own backdrop, card, keyboard handling and CSS in
`foldersTree.css`, which also carries a duplicated copy of its rules and the
styles of an older radio-button version nobody renders. It is centred at every
width, where the design system's `Confirm` is a sheet on a phone (rule 31).

Its panels choice is the design system's `Choice`. That component has two
looks, and both depend on where it sits:

- The phone row takes its inset from `--tds-g`, which is set on children of a
  `.tds-page`.
- The wide box is declared inside `@container tds-page (min-width: 600px)`.

The overlay layer (`.tds-layer`) and this dialog sit outside every page. So
`--tds-g` is undefined there, the row's `padding: 8px var(--tds-g)` is invalid
and drops to zero, and the container query never matches. That is the label
pressed against the edge of its grey band in issue #726, at every width.

The content repeats itself: the title says "Delete worktree", the next line
says "Delete feat/x?", the warning is three lines of red, a sentence asks what
should happen to the panels, and help under the choice repeats the selected
option's own detail.

## Goals / Non-Goals

**Goals:**

- The delete question is the shared `Confirm`, so it is a sheet on a phone and
  a box from 600px, like every other confirmation.
- A `Choice` placed in any dialog lines up with the dialog's text at every
  width, following rule 28.
- The question fits on a phone without scrolling and says each thing once.

**Non-Goals:**

- No change to the delete flow: what is asked, the outcomes, the order of
  steps, and the errors stay as specified in "Deleting a folder that still
  holds panels".
- No change to the folder menu entries ("Delete worktree…", "Delete folder…").
- No redesign of other dialogs.

## Decisions

1. **`Confirm` gains `children` and an optional `body`.** The control goes
   between the body and the buttons. The body stays a paragraph and is left out
   when there is nothing to say (a plain folder loses nothing on disk).
   *Alternative:* a second dialog component for "question with a control".
   Rejected: two components for one rule, and rule 31 is about the words, not
   the shape. *Alternative:* keep the hand-built dialog and fix its CSS.
   Rejected: that is the "does it follow our design system?" part of the issue.

2. **A choice in a dialog has its own layout in the package, keyed on the
   dialog, not on a page container.** On a sheet (`.tds-dialog` without
   `data-wide`) the dialog sets `--tds-g` to its own 16px inset and the choice
   row takes negative margins of that inset, so its band reaches both edges of
   the sheet and its label is in line with the title (rule 28's phone look, and
   "a band reaches both edges"). In a wide dialog (`data-wide`, which `Confirm`
   sets from the root's width) the choice is the field box under its label,
   copying the wide declarations rather than moving them, since a container
   query and an attribute cannot share one rule.
   *Alternative:* make the dialog a `tds-page` container. Rejected: a wide
   dialog is 440px, so it would always get the phone look.
   *Alternative:* use the bare choice. Rejected: it is for a choice inside a
   sentence, has no label or help, and would not follow rule 28.

3. **Words.** Title `Delete <name>?` (rule 31's "name the thing", and what the
   kitchen sink's Confirm does). For a worktree, the body is the path in mono on
   its own line, then "Permanently deletes this folder, with any uncommitted, untracked and unmerged changes." — still every word "Destructive removal
   confirmation and serialization" (git-worktrees-and-quick-push) requires. A
   prunable worktree: "Its working tree is already gone, so nothing on disk is deleted." The choice label is
   "Its panel" or "Its N panels". Options keep their names and details (Move to
   General, Close it/them). Help shows only for Close with busy terminals,
   which the spec requires, and keeps its "could not check" case. The warning is
   no longer red: the filled red Delete carries the danger (rule 30), and a
   paragraph of red text was most of the noise the issue points at.

4. **A control's menu opens over its own dialog.** `useOnlyOverlay` closes
   whatever overlay is open when another opens, so a `Choice` opened inside a
   `Confirm` would cancel the delete. `Confirm` marks its control as inside an
   overlay (`OverlayContent`); an overlay opened from there stacks over the
   dialog and hands Back and the one-overlay slot back to it when it closes.
   Rule 31's "nothing stacks" is about a menu staying open behind a question
   it opened; a choice's own menu is part of the question. The menu's keys and
   scrim already stop at the menu, so Escape there closes only the menu.
   *Alternative:* a radio group instead of a choice. Rejected: rule 28 makes a
   choice of 2 to 7 options a menu or sheet.

5. **E2E finds the dialog by its own mark.** `Confirm` is an `alertdialog`;
   the delete question carries `data-folder-delete-dialog`, the helper finds it
   by that, tests check its accessible name (`Delete <name>?`), and the panels
   combobox is found by `Its panel` / `Its N panels`. The e2e stub that
   auto-answers design-system confirmations skips this dialog, so the tests
   answer it themselves and "no other prompt" still counts only other prompts.

No security or architecture boundary is crossed: this is renderer UI and the
shared design-system package only. The design-system package still holds no
product logic (ADR-0156).

## Risks / Trade-offs

- [Other screens that put a `Choice` in a `Confirm`] → none do today; the new
  dialog rules only add styles under `.tds-dialog`.
- [Copying the wide choice declarations] → measured in `e2e/design-system.spec.ts`
  against the kitchen sink at 390px and 960px, and in the app by
  `e2e/folder-delete-dialog-visual.spec.ts`.
- [Nested overlays] → only a `Confirm`'s control opens one; every other overlay
  still closes the one before it.
- [Sheet instead of centred box on a phone] → matches every other confirmation;
  the sheet scrolls if text is large.

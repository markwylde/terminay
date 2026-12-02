## Why

Deleting a worktree asks a question that takes most of a phone screen to read
(issue #726): a title, then "Delete <name>?" again, a path, a three-line red
warning, a sentence asking about the panels, a choice, and help text that
repeats the choice. The panels choice also looks broken: its label sits on the
very edge of its grey band, with no inset, at every width.

The cause of the second problem is that the dialog is hand-built in
`FolderDeleteDialog` instead of being the design system's `Confirm`, and the
design system's `Choice` has no shape for an overlay. Its wide look and its
inset both come from the `tds-page` container and `--tds-g`, and an overlay is
outside every page, so the choice falls back to an unpadded phone row.

## What Changes

- The delete question is the design system's `Confirm`: a sheet on a phone, a
  centred box from 600px, focus on Cancel, Escape and the scrim cancel.
- `Confirm` takes an optional control under its body (`children`), and its body
  becomes optional, so a question can carry one choice without being rebuilt.
  A choice there opens its options in place, under its box, so nothing is
  stacked on the dialog (rule 18) and opening it never cancels the question.
- A `Choice` inside a dialog has a shape of its own: on a phone a row that
  reaches both edges of the sheet with the sheet's inset; from 600px a box under
  its label, like any other field (rule 28).
- The dialog says less:
  - The title names the thing: "Delete feat/x?" (rule 31), replacing both
    "Delete worktree" and the repeated "Delete feat/x?" line.
  - A worktree's body is its path and one short sentence on what is lost.
  - The choice's label carries the count ("Its panel", "Its 3 panels"),
    replacing "It still holds 3 panels. What should happen to them?".
  - The help under the choice appears only when Close is chosen and a terminal
    is busy. The option details stay with the options.
- The dead and duplicated `folder-delete-dialog` CSS goes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-folders`: "Folder questions and the empty folder use shared parts"
  now requires the delete question to be the shared confirmation, titled with
  the folder's name, with its panels choice as a shared choice.

## Impact

- `packages/design-system/src/dialogs.tsx`, `styles.css`, the kitchen sink's
  Confirm entry.
- `src/components/folders/FolderDeleteDialog.tsx`, `foldersTree.css`,
  `src/workspace/folderDeleteFlow.ts` (warning wording).
- `packages/design-system/src/root.tsx` and `fields.tsx` (a dialog's choice opens its options in place).
- E2E: `e2e/support/folders.ts`, `e2e/support/dialogs.ts` (the confirm stub skips
  this question), the delete assertions in `e2e/linked-folders.spec.ts` and
  `e2e/file-explorer-sidebar.spec.ts`, `e2e/design-system.spec.ts`, and the new
  `e2e/folder-delete-dialog-visual.spec.ts`.
- No server, protocol or delete-flow behaviour changes.

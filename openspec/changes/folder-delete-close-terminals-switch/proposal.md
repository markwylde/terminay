## Why

Deleting a folder or worktree asks what happens to its panels through a
dropdown, Move to General or Close them. Opening a menu to answer a yes/no
question is one step too many, and the dropdown reads as a heavier decision
than it is.

## What Changes

- The panels dropdown in the delete dialog becomes one switch row, **Close all
  <n> terminals too** (**Close its terminal too** for one), off by default.
- Off moves the panels to General, as Move to General did; on closes them, as
  Close them did. Nothing else about the delete changes.
- The running-process warning shows under the switch while it is on.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-folders`: the delete dialog's panels choice is a switch, off by
  default.

## Impact

- `src/components/folders/FolderDeleteDialog.tsx`.
- `packages/design-system/src/styles.css`: a switch row inside a question
  lines up with the question's text.
- E2E: `e2e/support/folders.ts`, `e2e/linked-folders.spec.ts`,
  `e2e/folder-delete-dialog-visual.spec.ts`; `e2e/dropdown-in-dialog.spec.ts`
  is removed, since the folder dialog no longer holds a choice (a choice in a
  dialog stays covered by the kitchen-sink test in `e2e/design-system.spec.ts`).

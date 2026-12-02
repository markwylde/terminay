## 1. Design system

- [x] 1.1 `Confirm` takes optional `children` (rendered between body and actions) and an optional `body` (no paragraph and no `aria-describedby` when it is absent or empty). Verified by `npx turbo run test:ci --filter=@terminay/design-system` and typecheck.
- [x] 1.2 A `Choice` inside a `Confirm` (`InDialog`) opens its options in place under its box, with no menu or sheet stacked on the dialog. Verified by an `e2e/design-system.spec.ts` test that opens the choice in the kitchen sink's confirmation, finds its options inside the dialog and no menu or sheet, picks one, and finds the dialog still open with it selected.
- [x] 1.3 Dialog layout for `Choice` in `styles.css`: on a sheet the row reaches both edges with the dialog's inset and its help starts on the title's line; in a wide dialog it is the field box under its label. Verified by an `e2e/design-system.spec.ts` test measuring both at 390px and 960px.
- [x] 1.4 Kitchen sink Confirm entry shows a confirmation with a choice. Verified by the tests in 1.2 and 1.3 using it.

## 2. The delete question

- [x] 2.1 Rebuild `FolderDeleteDialog` on `Confirm`, inside `Dark`: title `Delete <name>?`, worktree body as path plus one sentence, choice labelled `Its panel` / `Its N panels`, help only for Close with busy or unchecked terminals. Verified by typecheck and the e2e in group 3.
- [x] 2.2 Shorten `worktreeRemovalWarning` to the new sentences, prunable case included. Verified by the e2e assertions in 3.1.
- [x] 2.3 Remove the hand-built dialog CSS (duplicates and unused option styles included) from `foldersTree.css`. Verified by every remaining `folder-delete-dialog` class being rendered, and `npm run check:ui`.

## 3. Tests and screenshots

- [x] 3.1 Update `e2e/support/folders.ts`, `e2e/support/dialogs.ts` (skip the delete question) and the delete assertions in `linked-folders` and `file-explorer-sidebar`. Verified by those specs passing through `npm run test:e2e`.
- [x] 3.2 `e2e/folder-delete-dialog-visual.spec.ts` checks the choice lines up with the title at 390px and 960px and captures both. Verified by it passing through `npm run test:e2e`.
- [x] 3.3 Before and after screenshots of the worktree delete dialog at phone and wide widths. Verified by the images being attached to the PR.
- [x] 3.4 `openspec validate --all` passes.

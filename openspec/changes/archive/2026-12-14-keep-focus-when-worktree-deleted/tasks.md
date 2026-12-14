## 1. Reproduce

- [x] 1.1 Add two E2E tests to `e2e/linked-folders.spec.ts`, tagged `// @covers project-folders: The terminal in front follows its deleted folder`:
  - "deleting the worktree on screen moves its terminals to General and keeps the one in front focused" (two terminals, the first in front);
  - "a worktree on screen removed outside Terminay keeps its terminal in front and focused in General".

  Verify: on unchanged code, `npm run test:e2e -- e2e/linked-folders.spec.ts --grep "keeps the one in front focused|keeps its terminal in front"` fails because General's terminal (`default`) is in front. Record the command and the failure.

## 2. Decision helper and front record

- [x] 2.1 Add `terminalToFollowOutOfDeletedFolder` to `src/workspace/folderWorkspaces.ts`.
  - It returns `{ panelId, sessionId, folderId }` only when the remembered folder is gone, the front it is given for that folder is a terminal, and that terminal's panel sits in an existing folder of the same project.
  - It returns nothing for: no projection; no remembered folder; the remembered folder still existing; no front, or a non-terminal front; a closed terminal; a terminal in another project.

  Verify: `scripts/folder-workspaces.test.mjs` cases for each of these, tagged with the requirement. Run `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/folder-workspaces.test.mjs`.
- [x] 2.2 Add `FolderFrontRecord` (`shown`, `handedOver`, `front`, with an injectable clock) and a module-level instance to `src/workspace/folderWorkspaces.ts`.
  - `front` is `undefined` when the record knows nothing.
  - It is `null` when a non-terminal tab was in front.
  - The departing terminal stays the front for 60 s after `handedOver`, then the neighbour does.
  - A later `shown` replaces the record.

  Verify: unit cases in `scripts/folder-workspaces.test.mjs`, including the move-out-then-later-delete case, where the neighbour wins after the window.

## 3. Renderer

- [x] 3.1 In `src/workspace/useDockviewPanelLifecycle.ts`, record every user-caused active-panel change in the front record, a non-terminal tab as `null`, and keep writing storage as before.
  In `src/App.tsx`, wrap each removal of a panel the server placed elsewhere (`reconcileServerPanels`, `exportTerminalForMove`). When the removal took the panel in front, record `handedOver` and skip `shown`.
  Verify: the two-terminal E2E keeps the first terminal in front.
- [x] 3.2 In the projection reconcile pass in `src/App.tsx`, compute the helper per project at the start of the pass, reading only this window's front record. Once the destination workspace presents the terminal, call `selectFolder` and then either:
  - `activateTerminal` (keeping the error on screen), when the project is on screen, Home is not, and `keysAreFree` holds;
  - `holdTerminalFocus` then `activatePanel`, otherwise. `TerminalPanel`'s two auto-focus paths check the hold.

  A move this device requested is exported without the handover mark, and typing in a terminal records it as its folder's front. Verify: `scripts/terminal-focus-hold.test.mjs` (added to `test:linked-folders`), and every linked-folders E2E test passes.
- [x] 3.3 Add the E2E tests "deleting the plain folder on screen keeps its terminal in front and focused in General" "a worktree removed while General is on screen leaves General's tab in front", "a worktree on screen with a file tab in front lets no moved terminal take the front", and "a worktree removed in a project behind follows its terminal there without taking the screen or the keys". Verify: all pass with the fix.

## 4. Checks

- [x] 4.1 Run `npm run lint`, `npx tsc --noEmit -p tsconfig.json` (after `npx turbo run build --filter='./packages/*'`), `npm run test:linked-folders`, `node scripts/spec-coverage.mjs`, `openspec validate keep-focus-when-worktree-deleted` and `openspec validate --specs`. Verify: each exits 0. `openspec validate --all` also reports failures in other, unrelated changes already on `main`; those are not this change's.
- [x] 4.2 Capture an after screenshot of the moved terminal in front, focused in General, from the first E2E test (`worktree-deleted-focus-kept.png`). Verify: the PNG is attached to the test result and uploaded to the PR.

## 5. Spec sync

- [x] 5.1 Sync the ADDED requirement into `openspec/specs/project-folders/spec.md` in this PR, so `node scripts/spec-coverage.mjs` resolves the new `@covers` tags. The change itself is archived in its own PR after merge, with `openspec archive --skip-specs`, because the main spec already holds the requirement. Verify: `node scripts/spec-coverage.mjs` reports no errors, and `openspec validate project-folders --type spec` passes.

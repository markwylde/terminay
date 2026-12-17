## 1. Server

- [x] 1.1 Add optional `movesToCreatedWorktree` to the panel in `packages/server-core/src/workspace.ts`, on `TerminalPanel` only, keep it when state is canonicalized, and refuse it in `validateWorkspace` when it is not a boolean or the panel is not a terminal - verified by a case in `packages/server-core/test/terminal-panel-metadata.test.mjs` covering `panel.update`, `panel.create`, stored state, canonicalization, a move to another folder and project, and an unchanged metadata revision
- [x] 1.2 In `WorktreeCapture.capture()`, neither move nor offer when the creating panel has opted out, and report `opted-out` - verified by cases in `packages/server-core/test/worktree-capture.test.mjs` with the server setting on and off, a terminal outside General, another tab still moving, an existing offer kept, and the switch turned back on
- [x] 1.3 Cover the path from a real `git worktree add` to the folder appearing with no terminal and no offer - verified by a case in `packages/server-core/test/worktree-capture-end-to-end.test.mjs`, marked `@covers project-folders: A tab can opt out of moving to a worktree it creates`

## 2. Client

- [x] 2.1 Accept `movesToCreatedWorktree` in client-core's `updatePanel` and refuse a non-boolean - verified by `packages/client-core/test/workspace.test.mjs`
- [x] 2.2 Add the field to the workspace snapshot panel type and its validation (boolean, terminal panels only) in `src/shared/serverWorkspaceReconciliation.ts` - verified by `scripts/server-workspace-reconciliation.test.mjs`
- [x] 2.3 Add the field to the editor's draft and result in `src/types/terminay.ts`, draw the switch in `SharedEditTabRouteBody` only when the draft carries it, and in `src/App.tsx` read it from the workspace snapshot for panels with a terminal session and send it only when it changed - verified by `scripts/shared-edit-tab-route-body.test.mjs` and the E2E cases in 3.1 and 3.2
- [x] 2.4 Add the switch to the `packages/shared-ui` edit-tab contract and to `e2e/fixtures/shared-route-editor-surface-main.tsx` - verified by `EditTabRoutePanel.test.mjs` and `npm run test:e2e -- e2e/shared-route-editor-surface.spec.ts`

## 3. Verification

- [x] 3.1 E2E in `e2e/linked-folders.spec.ts`: the switch is on by default; changed and cancelled it stays on; turned off and saved, `git worktree add` gives a folder with no terminal and no offer while the terminal stays in General with its tag; the switch is still off after a reload; turned back on, the next worktree moves the terminal - verified by `npm run test:e2e -- e2e/linked-folders.spec.ts`
- [x] 3.2 E2E for the Edit terminal tab card's rows, switches and button order, and for a file tab whose editor has no such switch and still saves, marked `@covers terminal-workspace: Tab dialogs and tool windows are cards of shared parts`, with that requirement removed from `openspec/coverage-gaps.json` - verified by `npm run test:e2e -- e2e/terminal.spec.ts` and `node scripts/spec-coverage.mjs`
- [x] 3.3 Lint, typecheck, `npm run check:ui` and the affected unit suites pass, with workspace dependencies built first and every `node --test` run bounded - verified by their output
- [x] 3.4 Sync the deltas into `openspec/specs/` and give the active `linked-folders` change the same clauses - verified by `openspec validate --all` and `node scripts/spec-coverage.mjs`
- [ ] 3.5 Screenshots of the Edit terminal tab window with the switch, attached to the pull request, taken with the system in light and in dark; the window is held dark, so the two should match - verified by viewing the pull request

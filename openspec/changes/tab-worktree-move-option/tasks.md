## 1. Server

- [ ] 1.1 Add optional `movesToCreatedWorktree` to the panel in `packages/server-core/src/workspace.ts`, keep it when state is canonicalized, and refuse a `panel.update` where it is not a boolean or the panel is not a terminal - verified by a case in `packages/server-core/test/terminal-panel-metadata.test.mjs` that also checks it survives canonicalization and a move to another project
- [ ] 1.2 In `WorktreeCapture.capture()`, neither move nor offer when the creating panel has opted out, and report `opted-out` - verified by cases in `packages/server-core/test/worktree-capture.test.mjs` with the server setting on and off, another tab still moving, and the switch turned back on
- [ ] 1.3 Cover the path from a real `git worktree add` to the folder appearing with no terminal and no offer - verified by a case in `packages/server-core/test/worktree-capture-end-to-end.test.mjs`, marked `@covers project-folders: A tab can opt out of moving to a worktree it creates`

## 2. Client

- [ ] 2.1 Accept `movesToCreatedWorktree` in client-core's `updatePanel` and refuse a non-boolean - verified by a client-core test
- [ ] 2.2 Add the field to the workspace snapshot panel type and its validation in `src/shared/serverWorkspaceReconciliation.ts` - verified by `scripts/server-workspace-reconciliation.test.mjs`
- [ ] 2.3 Add the switch to `SharedEditTabRouteBody` for terminal tabs, read it from the workspace snapshot in `src/App.tsx` and save it with the tab's other choices - verified by `scripts/shared-edit-tab-route-body.test.mjs` and the E2E case in 3.1
- [ ] 2.4 Add the switch to the `packages/shared-ui` edit-tab contract and its fixtures - verified by `EditTabRoutePanel.test.mjs`

## 3. Verification

- [ ] 3.1 E2E in `e2e/linked-folders.spec.ts`: the switch is on by default; turned off and saved, `git worktree add` gives a folder with no terminal and no offer while the terminal stays in General with its tag; the switch is still off after a reload; turned back on, the next worktree moves the terminal - verified by `npm run test:e2e -- e2e/linked-folders.spec.ts`
- [ ] 3.2 E2E for the Edit terminal tab card's rows, switches and button order, marked `@covers terminal-workspace: Tab dialogs and tool windows are cards of shared parts`, with that requirement removed from `openspec/coverage-gaps.json` - verified by `npm run test:e2e -- e2e/terminal.spec.ts` and `node scripts/spec-coverage.mjs`
- [ ] 3.3 Lint, typecheck, `npm run check:ui` and the affected unit suites pass - verified by their output
- [ ] 3.4 `openspec validate --all` passes, and still passes with this change's deltas folded into the main specs - verified by archiving in a scratch copy
- [ ] 3.5 Screenshots of the Edit terminal tab window with the switch, in light and dark, attached to the pull request - verified by viewing the pull request

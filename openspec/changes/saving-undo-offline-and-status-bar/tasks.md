## 1. Design system

- [x] 1.1 A toast tells its caller when it left without Undo. Verified by `e2e/design-system.spec.ts`.
- [x] 1.2 The lost strip takes a detail, and `formatClock` writes a time of day. Verified by `packages/design-system/test/format.test.mjs` and the kitchen sink.
- [x] 1.3 The popup is exported, with a kitchen-sink entry. Verified by `e2e/design-system.spec.ts`.

## 2. Undo instead of asking (rule 32)

- [x] 2.1 A model holds removals until their toast goes, and asks where no list can host one. Verified by `src/shared/undoableRemovals.test.ts`.
- [x] 2.2 Automations: delete from the More menu, Undo in the list. Verified by `e2e/home-tabs.spec.ts`.
- [x] 2.3 Recordings: delete from a row or a replay, Undo in the timeline. Verified by `e2e/recordings.spec.ts`.
- [x] 2.4 Shell profiles: delete from the More menu, Undo in Settings. Verified by `e2e/shell-profiles.spec.ts`.
- [x] 2.5 Bot memories: delete in the editor, Undo in the list. Verified by `e2e/bots.spec.ts`.
- [x] 2.6 ADR-0158 records how Undo works.

## 3. Saving and forms (rules 33 and 34)

- [x] 3.1 A bot's limits save a second after typing stops, or when a field is left. Verified by `scripts/bots-ui.test.mjs`.
- [x] 3.2 Save name always answers. Verified by `e2e/settings-remote-access.spec.ts`.
- [x] 3.3 Review always answers. Verified by `e2e/import-export.spec.ts`.

## 4. Offline and lost connection (rules 44 and 57)

- [x] 4.1 The forge list keeps the items of sources that failed, for the same query. Verified by `src/forge/forgeListController.test.ts`.
- [x] 4.2 One sentence for a stale list. Verified by `src/shared/staleContent.test.ts`.
- [x] 4.3 Pull requests and issues keep their rows under the notice, and Retry clears it. Verified by `e2e/offline-keeps-content.spec.ts`.
- [x] 4.4 Automations, bots and recordings keep what they loaded under the same notice. Verified by `e2e/automations-ui.spec.ts` for the unchanged paths; the failing read has no E2E seam.
- [x] 4.5 A reconnecting session says so in the lost strip, without dimming or resizing. Verified by `e2e/terminal-lost-connection.spec.ts`.

## 5. Status bar (rule 54)

- [x] 5.1 Arrangement model and normalisation. Verified by `src/workspace/statusBarArrangement.test.ts`.
- [x] 5.2 `statusBarItems` device setting. Verified by `src/terminalSettings.statusBar.test.ts`.
- [x] 5.3 The bar draws arranged items, with Space, Separator, the More button and the popup. Verified by `e2e/status-bar-arrange.spec.ts`.
- [x] 5.4 Settings editor: groups, menu moves, drag, Reset. Verified by `e2e/status-bar-arrange.spec.ts`.
- [x] 5.5 Server load is not watched while out of view. Verified by `scripts/workspace-status-bar.test.mjs`.

## 6. Proof

- [x] 6.1 Phone and desktop screenshots, before and after. Verified by the screenshots.
- [x] 6.2 `tsc`, biome lint, `check:ui`, `test:ui-adherence`, package tests, `openspec validate --strict`. Verified by the commands in the pull request.
- [ ] 6.3 Every Gitea status green. Verified by the commit status.

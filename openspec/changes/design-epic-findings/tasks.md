## 1. Wording (rules 27, 39 and 46)

- [x] 1.1 Workflows say Working: filter, status word, counts, progress line, step word. Verified by `e2e/home-workflows.spec.ts`, `e2e/workflow-dag.spec.ts` and `scripts/workflows-home-ui.test.mjs`.
- [x] 1.2 Command titles, the application menu's own items, the browser menu bar and native dialogs are sentence case. Verified by `scripts/terminay-menu.test.mjs`, `scripts/native-menu-host-contract.test.mjs` and `e2e/keyboard-shortcuts.spec.ts`.
- [x] 1.3 Settings section and field labels, MCP permission groups and policies are sentence case. Verified by `e2e/settings.spec.ts`, `e2e/mcp-approvals.spec.ts` and `packages/server-core/test/mcp-approvals.test.mjs`.
- [x] 1.4 "Pull requests" and "What's new" are the place names. Verified by `e2e/forge-pull-requests-and-issues.spec.ts`, `e2e/whats-new.spec.ts` and `e2e/home-sidebar.spec.ts`.
- [x] 1.5 An ellipsis only where the item asks first. Verified by `e2e/file-explorer-sidebar.spec.ts`, `e2e/linked-folders.spec.ts` and `scripts/folder-menu-model.test.mjs`.
- [x] 1.6 A recording's row says "Delete" on both layouts. Verified by `e2e/recordings.spec.ts`.
- [x] 1.7 The `add-workflow-titles` delta says Working.

## 2. Pane actions (rule 35)

- [x] 2.1 Files and Documentation: Reload and Stop are words. Verified by `e2e/file-explorer-sidebar.spec.ts` and `e2e/documentation-background-index.spec.ts`.
- [x] 2.2 Git tab panes: Refresh and Show all on Home in one More menu. Verified by `e2e/forge-pull-requests-and-issues.spec.ts` and `scripts/forge-ui.test.mjs`.

## 3. Package parts and tokens (rule 28)

- [x] 3.1 `Choice` takes `bare`, with a kitchen-sink entry. Verified by `packages/design-system/test/fields.test.mjs` and `e2e/design-system.spec.ts`.
- [x] 3.2 The three native selects are `Choice`. Verified by `e2e/workflows.spec.ts`, `e2e/macros.spec.ts` and the `native-select` count of 0 in `scripts/ui-adherence/counts.json`.
- [x] 3.3 The folder delete dialog's radios are one `Choice`. Verified by `e2e/linked-folders.spec.ts` and `scripts/folder-delete-dialog.test.mjs`.
- [x] 3.4 The macro parameter dialog is one `Form card`; a missing input is said under its field; the preview reads the macro's steps. Verified by `e2e/macros.spec.ts`.
- [x] 3.5 The pairing dialog, the Edit tab window and the compact edge drawer use tokens. Verified by the lower `raw-colour` and `raw-layer` counts in `scripts/ui-adherence/counts.json`.

## 4. Narrow pages (rules 10, 12, 13, 38 and 62)

- [x] 4.1 Bots: Sessions and Memories one level at a time, Files folds, the rail and preview follow the page at 600px. Verified by `e2e/bots.spec.ts` and `src/workspace/bots/botPaneWidth.test.ts`.
- [x] 4.2 Compact section tabs fold into one choice when they do not fit. Verified by `e2e/forge-pull-requests-and-issues.spec.ts` and `e2e/compact-section-pages.spec.ts`.

## 5. Management windows (rule 56)

- [x] 5.1 The stack knows which windows are modal; Escape closes only a dialog on top; a window can be raised. Verified by `src/shared/inPageWindow/windowStack.test.ts`.
- [x] 5.2 A management window has no backdrop, leaves the page usable, returns focus to where the user was, and is a page with Back under 600px. Verified by `e2e/in-page-windows.spec.ts`.
- [x] 5.3 The browser-connected host keeps one window of each kind beside a dialog and brings an open one forward. Verified by `scripts/web-auxiliary-presenter.test.mjs` and the harness in `e2e/in-page-windows.spec.ts`.
- [x] 5.4 ADR-0159 supersedes ADR-0053's second decision; the index says so.

## 6. Review follow-ups

- [x] 6.1 A phone page whose content has a header shows one header; in Settings, Back steps item, category, categories, out. Verified by `e2e/in-page-windows.spec.ts`.
- [x] 6.2 Windows become pages under the package's 600px. Verified by `src/shared/inPageWindow/geometry.test.ts`.
- [x] 6.3 The `in-page-windows` requirements name the windows that exist: Settings and the Performance log.
- [x] 6.4 The shell profile editor is in the shared dialog frame, and its argument and environment rows are `Field`. Verified by `e2e/shell-profiles.spec.ts`.
- [x] 6.5 The scale has `--tds-z-drawer`, and the compact edge drawer uses it; the `terminay-ui` skill lists the layers.
- [x] 6.6 The macro parameter dialog shows a focused field with its label, at desktop and phone width. Verified by `e2e/macros.spec.ts`.
- [x] 6.7 Settings as a window says "Settings" once, and a context menu stays inside a narrow window. Verified by `e2e/in-page-windows.spec.ts` and the phone tab-menu screenshot.

## 7. Checks

- [x] 7.1 `npx tsc --noEmit`, `npx biome lint` on the changed files, `npm run test:ui-adherence`, and `node scripts/ui-adherence/counts.mjs` pass; `counts.json` records the lower counts.
- [x] 7.2 `openspec validate design-epic-findings --strict` passes, and `openspec validate --all` fails only where `main` does.

## 1. Design system

- [x] 1.1 A banner offers a second action, with a kitchen-sink entry. Verified by `e2e/design-system.spec.ts`.

## 2. Screens

- [x] 2.1 Pull Requests and Issues: lists, detail, Review with agent, Start work, item tabs and the phone pages. Verified by `e2e/forge-pull-requests-and-issues.spec.ts`, `e2e/forge-account-filter.spec.ts` and `scripts/forge-ui.test.mjs`.
- [x] 2.2 File viewer notices, states, menus and task filters. Verified by the `e2e/file-viewer-*.spec.ts` specs.
- [x] 2.3 Folder viewer header, views and states. Verified by `e2e/folder-panel.spec.ts`.
- [x] 2.4 Explorer, Documentation, Changes and Agents panes, and the name dialog. Verified by `e2e/file-explorer-sidebar.spec.ts`, `e2e/documentation-sidebar-editor.spec.ts`, `e2e/agent-status-sidebar.spec.ts` and `e2e/local-git-panel-root-repro.spec.ts`.
- [x] 2.5 Folders column: delete question, sign-in, worktree offer and the empty folder. Verified by `e2e/linked-folders.spec.ts`, `e2e/folder-launch.spec.ts` and `scripts/folder-delete-dialog.test.mjs`.
- [x] 2.6 Terminal chrome, approval strip and context menu. Verified by `e2e/terminal.spec.ts`, `e2e/mcp-approvals.spec.ts` and `e2e/terminal-overlays-workflow-panel.spec.ts`.
- [x] 2.7 Start chooser, no-root state and folder browser. Verified by `e2e/project-start-chooser.spec.ts`.
- [x] 2.8 Tab dialogs, Install Terminay MCP, the update notice and the Performance Log. Verified by `e2e/shell-profiles.spec.ts`, `e2e/mcp-install-targets.spec.ts` and `e2e/performance-log-window.spec.ts`.
- [x] 2.9 Dead CSS removed; counts recorded. Verified by `npm run check:ui` and `npm run test:ui-adherence`.

## 3. Tests and proof

- [x] 3.1 E2E specs and source-reading tests drive the new parts by role, name and data attribute. Verified by the Docker E2E batches.
- [x] 3.2 Phone and desktop screenshots of every view, before and after. Verified by the screenshots.
- [ ] 3.3 Lint, typecheck, `openspec validate`, every Gitea status green. Verified by the commit status.

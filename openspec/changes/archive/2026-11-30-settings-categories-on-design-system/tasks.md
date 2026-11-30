## 1. Design system

- [x] 1.1 `CardPart`, search and empty state inside a card, and fields that stack in a narrow pane, each with a kitchen-sink entry. Verified by the package tests and `e2e/design-system.spec.ts`.

## 2. Settings categories

- [x] 2.1 Collection list from shared rows and status dots. Verified by `e2e/settings.spec.ts` and `e2e/settings-remote-access.spec.ts`.
- [x] 2.2 Shell profiles, connected MCP servers, dictation key and endpoint, connection timings, updates, and custom extension defaults. Verified by `e2e/shell-profiles.spec.ts`, `e2e/app-windows.spec.ts`, `e2e/settings-update-channel.spec.ts` and `e2e/settings.spec.ts`.
- [x] 2.3 Extensions, forge accounts, and import and export. Verified by `e2e/settings.spec.ts`, `e2e/mcp-install-targets.spec.ts` and `e2e/import-export.spec.ts`.
- [x] 2.4 Macros and workflows. Verified by `e2e/macros.spec.ts`, `e2e/workflows.spec.ts` and `e2e/workflow-dag.spec.ts`.
- [x] 2.5 Remote Access and Servers. Verified by `e2e/settings-remote-access.spec.ts` and `e2e/electron-connection-manager.spec.ts`.
- [x] 2.6 Confirmations before destructive actions, and dead CSS removed. Verified by the specs above and `npm run check:ui`.

## 3. Tests and proof

- [x] 3.1 Specs and source tests drive the categories by role and name. Verified by the E2E batches.
- [x] 3.2 Phone and desktop screenshots of every category, before and after. Verified by the screenshots.
- [x] 3.3 Lint, typecheck, `openspec validate`, every Gitea status green. Verified by the commit status.

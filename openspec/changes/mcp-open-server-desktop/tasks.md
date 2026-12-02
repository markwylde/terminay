## 1. Server: the op, the tool and the state

- [x] 1.1 Add `openDesktop` to `WORKSPACE_VIEW_OPS` in `packages/server-core/src/workspaceView/index.ts`. Verified by the server-core build and its workspace-view tests passing.
- [x] 1.2 Add `OpenDesktopParams` (`project?`, `beside?`, `position?`, `focus?`) and `parseOpenDesktop` to `apps/terminay-server/src/mcp/workspaceViewTools.ts`, and `openDesktop` to `WorkspaceViewControlAdapter`. Verified by parser tests for a valid call, a bad project handle, a bad tab ref, an unknown position, and a non-boolean focus.
- [x] 1.3 Give the view adapter a `desktop` option returning the composition desktop service's last examined status, `undefined` before any examination, or `null` where no service is composed. Wire it in `mcp/host.ts`. Verified by typecheck and the adapter tests in 1.4.
- [x] 1.4 Implement `openDesktop` in `workspaceViewAdapter.ts`:
  - fail `unsupported_op` when `desktop()` is `null`;
  - resolve the project with `namedProject`, and resolve `beside` with `resolveTab`, refusing one in another project as `bad_request`;
  - send `{ projectId, beside?, position, focus }`;
  - return `{ tab, opened, desktop_state, desktop_note?, layout }`, with the state from `desktop()` (`unknown` when undefined), a server-written note for every non-ready state, and the tab id accepted only by the id pattern.

  Verified by adapter tests for: the params sent; an out-of-scope project or `beside` (no request sent); a `beside` in another project; each state and its note; `unknown`; a client reply carrying its own state or note (ignored); and the no-desktop case (no request sent).
- [x] 1.5 Accept `desktop` in the adapter's `TAB_KINDS`. Verified by a `describeLayout` test that keeps a desktop tab's kind and gives it no terminal.
- [x] 1.6 Register `open_desktop` everywhere `open_file` is listed:
  - the dispatcher's permission group (`terminalsManage`), scope (`write`), adapter method and view-availability set;
  - `controlEndpoint.ts`;
  - the stdio tool, with its description and input schema;
  - `terminalAdapter.ts` and `botActions.ts`;
  - bot action wording and agent-chat activity wording.

  Verified by the permission, MCP app control, stdio and `scripts/mcp-stdio.test.mjs` tool-list tests listing it, and by wording tests.
- [x] 1.7 Report `open_desktop` unavailable in `get_mcp_capabilities`, and refuse it with `unsupported_op` before the permission policy, where the server has no desktop service. Verified by a dispatcher test showing an ask-policy call on a desktop-less host returns `unsupported_op` with no approval request, and capabilities listing it unavailable there and available where a desktop service is composed.

## 2. Client: applying the op

- [x] 2.1 Report a `serverDesktop` panel as kind `desktop` in `panelFacts` (`src/workspace/workspaceView.ts`). Verified by a unit test.
- [x] 2.2 Pass the serving connection's server id to `applyViewRequest`, and add `openDesktop` to the controller. The window gains `currentServerId()` and `openDesktopTab(projectId, folderId)` (returns the new tab id). The controller does the following, in order:
  - refuses `unavailable` when the connection is not the current server;
  - resolves the folder (`beside`'s, else the shown one);
  - notes the active panel;
  - opens the tab and waits for the panel;
  - places it beside `beside`;
  - with `focus`, shows it; without `focus`, restores the noted active panel;
  - answers `{ tab, layout }`.

  Verified by controller tests with a fake window for: another server's connection; no project; placing beside a tab; `focus: false` restoring the previous tab; and a panel that never mounts (`unavailable`).
- [x] 2.3 Implement `currentServerId` and `openDesktopTab` in `src/App.tsx`. `openDesktopTab` goes through `desktopTabs.add` with the server id the folder filter uses, and the same folder resolution as `openHere`. Verified by typecheck and the E2E in 3.1.

## 3. End to end and docs

- [x] 3.1 Extend `e2e/mcp-workspace-view.spec.ts`: an agent arranges terminals, calls `open_desktop` beside one of them, and gets a `desktop` tab in the returned layout and a reported state. It then moves the tab with `move_tab` and closes it with `close_tab`. Capture a screenshot of the desktop tab in the grid. Verified by `npm run test:e2e -- e2e/mcp-workspace-view.spec.ts` passing in Docker.
- [x] 3.2 Document `open_desktop` wherever the MCP view tools are listed for users or agents: MCP tool descriptions, and any docs page listing `open_file`. Verified by a grep showing `open_desktop` beside `open_file` in each.

## 4. Verification

- [x] 4.1 Run `openspec validate --all`, lint, typecheck, and the affected workspace test suites with `--test-force-exit --test-timeout=120000`. Verified by all passing, or failing only where `main` already fails.

## 5. Archive order

- [ ] 5.1 Keep this change unarchived until `add-server-desktop` has archived, so its `server-desktop` delta folds into a main spec that exists. Verified at archive by `openspec/specs/server-desktop/spec.md` existing first.
- [ ] 5.2 At archive, check that `open_desktop` and every other change's additions survive in the main specs. This covers the unarchived changes that also modify `mcp-permissions` (`add-workflow-titles`, `design-epic-findings`, `fast-pwa-resume`, `server-notification-manager`) and `bot-message-log`. Verified by grepping the main specs after archive.

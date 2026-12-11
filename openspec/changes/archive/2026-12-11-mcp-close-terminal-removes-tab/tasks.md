## 1. Tool surface

- [x] 1.1 In `apps/terminay-server/src/mcp/stdio.ts`, add optional `keep_tab: z.boolean().optional()` to `close_terminal`, pass it through, and rewrite the description: it ends the terminal and removes its tab, and `keep_tab: true` leaves the tab and its output for the user to review. Verified by `stdio.test.mjs` asserting the schema and that `keep_tab` reaches the control call.
- [x] 1.2 In `dispatcher.ts`, add `parseCloseTerminal` producing `CloseTerminalParams { terminal, keepTab }`, rejecting a non-boolean `keep_tab` with `bad_request`, and change `TerminalControlAdapter['closeTerminal']` to take `CloseTerminalParams`. Verified by `dispatcher.test.mjs`: `keep_tab: "yes"` fails with `bad_request` and the adapter is not called; `keep_tab: true` reaches the adapter as `keepTab: true`.

## 2. Server behaviour

- [x] 2.1 In `host.ts` `createMcpTerminalAdapter().closeTerminal`: check the signal, `kill`, then (unless `keepTab`) find the panel with `mcpPanelFor` and apply `panel.close` with `workspaceOperations.applyHostCommand` with a fresh `mcp-close:<uuid>` command id and no `expectedRevision`. Treat a missing panel as removed. Fail with `internal` on any other rejection or a thrown commit. Return `{ terminal, closed: true, tab_kept }`. Verified against the composed host in `standalone-mcp.test.mjs`: the default removes the tab and the terminal leaves `list_terminals`; `keep_tab: true` keeps it listed; a later close cleans the kept tab up. Also verified by the E2E check in 3.1.
- [x] 2.2 Update the `close_terminal` approval summary in `host.ts` to say whether the tab will be removed or kept. A non-boolean `keep_tab` is refused with `bad_request` before any prompt. Verified by `mcp-permissions.test.mjs` asserting both summaries.
- [x] 2.3 Mirror 2.1 in `terminalAdapter.ts` `closeTerminal` through `options.workspace` (`load`, then `apply` a `panel.close` with a fresh command id), treating a panel already gone as removed and a refused or throwing commit as `internal`. Update the existing `{ terminal, closed: true }` assertion in `terminal-adapter.test.mjs`. Verified by `terminal-adapter.test.mjs`: the default removes; keep keeps; a later close cleans up; reused request ids each apply; a non-boolean `keep_tab` ends nothing; with no tab, `tab_kept` is false; out of scope changes nothing; a failed kill keeps the tab and fails; a refused removal fails with `internal`.

## 3. End to end

- [x] 3.1 Add an E2E check in `e2e/home-workflows.spec.ts` near the existing `close_terminal` call. An agent's `close_terminal` on a terminal running a busy foreground program removes the tab with no prompt. `keep_tab: true` leaves the tab showing its last output marked as ended, and a later `close_terminal` removes it. Verified by `npm run test:e2e -- e2e/home-workflows.spec.ts` passing, including the existing `close_terminal` flow.

## 4. Verify

- [x] 4.1 Run `npx turbo run build --filter=@terminay/server...`, then `node --test --test-force-exit --test-timeout=120000` on `stdio`, `dispatcher`, `mcp-host`, `mcp-permissions`, `terminal-adapter`, `standalone-mcp` and `bot-mcp-actions` tests, then `turbo run typecheck --filter=@terminay/server...` and `biome lint` on the touched files, then `openspec validate mcp-close-terminal-removes-tab`. Verified by all passing. (`openspec validate --all` also reports errors in other changes already on main, which are not part of this change.)

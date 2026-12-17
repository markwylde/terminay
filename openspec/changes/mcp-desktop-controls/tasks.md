## 1. Shared control program

- [ ] 1.1 Refactor `docker/terminay-bot/bin/terminay-desktop-control.py` so the HTTP handler and a new `--once` mode share one `dispatch(desktop, method, route, params, body)` returning `(status, payload)`; `--once` reads one JSON request on stdin, writes `{status, payload}` on stdout and exits 0; `--listen-port` and `--launcher` are required only without `--once`. Verified by `python3 -B -m unittest discover -s docker/terminay-bot -p 'test_desktop_*.py'` passing, with new tests for a `--once` round trip with a stubbed `Desktop`, a 400 for a bad action, a 404 route, and the argument rules.
- [ ] 1.2 `dispatch()` rejects `window` with `region`; without a launcher, `plan_actions` refuses `launch`. Verified by unit tests.
- [ ] 1.3 Preflight `xdotool`, `wmctrl`, `xwd` on each desktop request: missing ones answer 424 naming programs and packages, replacing the bot-only "rebootstrapped" message. Verified by a unit test with an empty `PATH`.
- [ ] 1.4 Scale the `type` command's timeout with its length. Verified by a unit test that the planned step's timeout covers 5000 characters at 12 ms each.
- [ ] 1.5 `--max-png-bytes`: lower a region's zoom first, then subsample any capture by 2 until it fits, reporting `scale` and origin. Verified by unit tests on synthetic RGB for whole screen (scale 0.5) and a region (zoom lowered).
- [ ] 1.6 In `--once`, SIGTERM releases mouse buttons 1 to 3 before exiting. Verified by a unit test of the handler with a recording `Desktop`.
- [ ] 1.7 Copy the program into `packages/remote-desktop/dist/session-assets/` in `scripts/stage-desktop-session.mjs`, and export its file name from `@terminay/remote-desktop/session`. Verified by the remote-desktop build and a test listing it executable in `dist/session-assets/`.

## 2. Server desktop service and setup

- [ ] 2.1 Add `ServerDesktopService.controlTarget()` returning `{ display, environment, python, program }` only while the holder runs a display, ignoring the server's own `DISPLAY`, never examining the host. Verified by service tests: running holder answers; off, failed, not-yet-examined and no holder answer `undefined`; no examination is triggered.
- [ ] 2.2 Add `xdotool`, `wmctrl`, `x11-apps` to `SERVER_DESKTOP_PACKAGES` and the CLI's `DESKTOP_PACKAGES`; add `DESKTOP_CONTROL_PROGRAMS` (`xdotool`, `wmctrl`, `xwd`) checked beside `DESKTOP_BROWSERS` in `missingDesktopInstall()` and reported by `terminay doctor`. Verified by `apps/terminay-cli/test/desktop.test.mjs` (lists equal; a host missing only `xdotool` is not up to date and installs) and a server support test that such a host is not `needs-setup`.

## 3. Permission group and settings

- [ ] 3.1 Add `serverDesktop` ("Server desktop", default `ask`) to `MCP_PERMISSION_GROUPS`, defaults and labels (`packages/server-core/src/mcpApprovals/index.ts`), server settings defaults, `src/types/settings.ts`, `src/terminalSettings.ts` defaults, normalisation and a settings field whose description names the shared desktop, every project's windows and signed-in pages. Read the `terminay-ui` skill first. Verified by updating the tests that pin group counts and defaults (`src/terminalSettings.mcpPermissions.test.ts`, `packages/server-core/test/mcp-approvals.test.mjs`, `apps/terminay-server/test/mcp-permissions.test.mjs`, `apps/terminay-server/test/mcp-app-control.test.mjs`) and a normalisation test that a missing value becomes `ask`.

## 4. MCP tools

- [ ] 4.1 Add `desktop_screenshot`, `desktop_windows`, `desktop_act` to `CONTROL_OPERATIONS` and `CONTROL_LARGE_RESPONSE_OPERATIONS`, the dispatcher's permission (`serverDesktop`), scope (read, write, write) and handler tables, and `terminalAdapter.ts`'s capability list. Verified by the dispatcher permission-table test and `stdio.test.mjs` / `scripts/mcp-stdio.test.mjs` tool lists.
- [ ] 4.2 Write `apps/terminay-server/src/mcp/desktopControlTools.ts`: parsers for the three tools and the adapter interface. Verified by parser tests for each valid shape and each refusal (window and region, negative region, `savePath`, empty and 51-action batches, long text, waits over limit, `launch`, bad key tokens, move without geometry).
- [ ] 4.3 Write `apps/terminay-server/src/mcp/desktopControlAdapter.ts` with `target()` and a `run` seam; the default runner serialises calls, spawns `<python> -I -B <program> --once` with only `DISPLAY`, `XAUTHORITY`, `HOME`, `PATH`, terminates on abort or after 100 s (SIGKILL 2 s later), and maps 400 → `bad_request`, 424 → `unsupported_op`, timeout → `timeout`, else `internal`; formats `{ text, image?, failed? }` with the scale formula correct for scales below and above 1; re-checks the target before running. Verified by adapter tests with a fake runner (request and env sent, formatting incl. scale 0.5 and 4, error mapping, failed batch, desktop gone after approval) and with a fake program script (never answers → `timeout` and no process left; abort kills; two calls serialise).
- [ ] 4.4 Dispatcher: refuse bot callers first; `operationAvailable` plus a new `unavailableReason(op)` refuse the ops before the permission gate when there is no target, naming only the coarse state and its note; `get_mcp_capabilities` reports them unavailable for no desktop and for bots; `validateBeforeAsking` runs their parsers. Verified by dispatcher tests: no-desktop call under ask returns `unsupported_op` and no approval; off and failed desktops name the state without reason or command; bot refused with the same message whatever the state; capabilities for each case; malformed call under ask is `bad_request` without approval and under Never allow is `permission_denied`.
- [ ] 4.5 Wire the adapter into `createTerminalControlAdapter` from `mcp/host.ts`, bound to `composition.serverDesktop`, and update `mcpToolAvailability()`. Verified by an mcp-host test that a host without a desktop reports the tools unavailable and refuses them.
- [ ] 4.6 Register the three tools in `stdio.ts` with server-desktop descriptions and zod schemas (no `savePath`, no `launch`), turn a desktop result into `[text, image]` content with `isError` when `failed`, and change `open_desktop`'s description to point at the desktop tools. Verified by stdio tests for the tool list, an image result, and a failed batch result.
- [ ] 4.7 Approval details for the three ops, with typed text in a code block and control characters named as keys. Verified by an approval-details test.
- [ ] 4.8 Chat activity wording for the three tools in `packages/server-core/src/agentChat/activity.ts`, and Pixel's instruction mentions them. Verified by `agent-chat-service.test.mjs` wording cases.
- [ ] 4.9 Keep the ops out of `BOT_ACTION_OPERATIONS` with a comment saying why. Verified by a bot-actions test asserting none of them is recorded.

## 5. Settings E2E and verification

- [ ] 5.1 Extend an existing settings E2E to show the Server desktop row with Ask permission selected, and capture a screenshot. Verified by `npm run test:e2e -- <spec>` passing in Docker.
- [ ] 5.2 Build dependencies (`npx turbo run build --filter=<package>...`), then run `openspec validate --all`, lint, typecheck, the affected workspace suites with `--test-force-exit --test-timeout=120000`, and the Python unit tests. Verified by all passing; every PR status is then read back green or skipped.

## 6. Archive

- [ ] 6.1 At archive, add `// @covers mcp-desktop-control: <Requirement title>` to the tests above for every requirement, and `@covers` tags for the modified `mcp-server` and `mcp-permissions` requirements where missing. Verified by `node scripts/spec-coverage.mjs` passing.
- [ ] 6.2 At archive, check that the main `mcp-server`, `mcp-permissions` and (once `add-server-desktop` archives) `server-desktop` specs name the desktop tools coherently with `mcp-open-server-desktop`'s additions, whichever archived first. Verified by grepping the main specs after archive.

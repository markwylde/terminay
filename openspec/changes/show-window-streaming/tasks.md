## 1. Reproduction

- [x] 1.1 Add `apps/terminay-server/test/show-window-large.test.mjs`: a standalone server, the stdio adapter, `show_window` with a ~3 MB `html_file`, 256 KiB `data`, and 1 MiB inline `html`. Verified: on unchanged code it fails with `html_file must be at most 512 KiB`, `data must be a JSON value of at most 64 KiB` and `html must be at most 512 KiB`.

## 2. Server core: no caps, ranged content

- [x] 2.1 Remove `MAX_AGENT_WINDOW_HTML_BYTES` and `MAX_APP_WINDOW_DATA_BYTES` and their checks for agent windows in `packages/server-core/src/appWindows/index.ts`, together with the `satisfies` mirrors in `apps/terminay-server/src/mcp/appWindowTools.ts`; keep `window_too_large` for MCP App resources. Verify: `app-windows.test.mjs` opens an agent window with 1 MiB HTML and 256 KiB data and still refuses an oversized MCP App resource; `app-window-store.test.mjs` restores such a window after a restart; `npx turbo run build --filter=@terminay/server...` compiles.
- [x] 2.2 Add `MAX_APP_WINDOW_CONTENT_PART_BYTES` (256 KiB) and ranged `app-windows.content` per design §3, with the encoded body cached per window and revision and dropped on content change or 30 s idle. Verify: server-core tests read a 3 MB window in parts that join to the whole body; a stale revision answers `conflict`; a zero-length read returns the policy and no bytes; negative, non-integer, past-the-end and over-long ranges answer `validation`; replace, tool result and cancellation invalidate the cache; a call without `offset` answers the whole body.

## 3. Client core: streaming loader

- [x] 3.1 Add `AppWindowClient.load(windowId, { signal, onProgress })` and `policy(windowId)` and reimplement `content()` in `packages/client-core/src/appWindows.ts` per design §3. Verify: client-core tests cover parts and progress; abort stopping further requests; a conflict restarting, and failing after three; a zero-length, overrunning or inconsistent part refused; an older server's whole-body answer to both `load` and `policy`.

## 4. MCP adapter and dispatcher: staged parts

- [x] 4.1 Read `html_file` of any size from the open handle (`handle.readFile()`), with a bounded error past the string limit, in `windowDocument.ts`; remove the caps from `stdio.ts`'s schema and say in the `show_window` description that documents and data have no size limit. Verify: `stdio-app-windows.test.mjs` refusal cases (missing, directory, device, pipe, not UTF-8, empty) still pass; the old too-large cases are replaced by a 3 MB file that reaches the server.
- [x] 4.2 Add `stage_window_content` to `CONTROL_OPERATIONS`, `CONTROL_INTERNAL_OPERATIONS`, `CONTROL_LARGE_FRAME_OPERATIONS`, `CALLING_TERMINAL_OPERATIONS`, the `appWindows` permission group, the `write` scope and the adapter method table; parse `html_upload` / `data_upload` on `show_window` per design §1. Verify: `mcp-app-control.test.mjs` group check passes; the operation is absent from `tools/list` and `get_mcp_capabilities`.
- [x] 4.3 Make the permission gate let `stage_window_content` through without a prompt under Allow and Ask and refuse it under Never allow. Verify: permission-gate test for all three policies, with no approval created.
- [x] 4.4 Add `WindowContentStaging` (terminal and project keyed, once-only, 60 s idle expiry, four per terminal, hold/release) created once in `host.ts` and passed to each per-request adapter and to the terminal control adapter, which holds named uploads during a `show_window` dispatch and skips `takeModelContext` for staging. Verify: `app-window-tools.test.mjs` tests another terminal's or project's upload (`not_found`), reuse (`not_found`), expiry with a fake clock, the four-upload bound, invalid JSON data (`bad_request`), a part appended to another terminal's upload (`not_found`), parts kept through a two-minute Ask approval, and model context surviving a staged `show_window`.
- [x] 4.5 Make the stdio adapter stage `html` and serialised `data` over 256 Ki code units, without splitting a surrogate pair, one part per request, then call `show_window` naming them. Verify: `stdio-app-windows.test.mjs` sees parts of at most 256 Ki code units, a `show_window` carrying upload ids and no path, small content sent inline with no parts, and an emoji at a part boundary joined intact.
- [x] 4.6 Make the reproduction test pass and add to it that `show_window` returns the handle with no client connected. Verify: `show-window-large.test.mjs` passes.

## 5. Workspace UI

- [ ] 5.1 Add a design-system `Progress` component with a kitchen sink entry, and use it in `AttachmentSendBar`. Verify: design-system `test:ci` (kitchen sink coverage) passes.
- [ ] 5.2 In `AppWindowHost.tsx`, load with `client.load()` under an abort controller and build the load bar (sizes, `Progress`, Stop) and stopped `Banner` (how much arrived, Load again) per design §4, with token-only CSS. Verify: renderer unit tests for the load state (bar only past one part; Stop aborts and reports what arrived; Load again restarts; a new revision clears stopped); `npm run check:ui` does not rise; checked at 390px touch and 960px mouse.
- [ ] 5.3 Make `AppWindowMirror.tsx` read only the policy with `client.policy()`. Verify: the harness E2E sees a zero-length ranged read from an observer.

## 6. Specs, coverage and E2E

- [ ] 6.1 Retag the tests of the removed requirements "App window tools" and "show_window loads a document from a file and carries data" to their restated titles and tag every new requirement's tests with `// @covers`; sync the delta specs into `openspec/specs/`. Verify: `node scripts/spec-coverage.mjs`, `openspec validate show-window-streaming` and `openspec validate --specs` pass.
- [ ] 6.2 Extend the app-windows harness so its fake client serves ranged parts that a test can hold and release, and add browser E2E in `e2e/app-windows-browser.spec.ts`: progress bar while loading, Stop leaving the stopped state with the workspace usable, Load again showing the view. Extend `e2e/app-windows.spec.ts` (real server, staged through the adapter path) so a ~3 MB image page shows the whole image. Capture screenshots of loading with progress, stopped, and the large image shown. Verify: `npm run test:e2e` for both specs passes in Docker.

## 7. Checks

- [ ] 7.1 Run lint, typecheck and the affected packages' bounded `node --test` suites. Verify: all pass.

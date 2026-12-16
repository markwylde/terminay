## 1. Reproduce

- [x] 1.1 Add a test to `apps/terminay-server/test/stdio-app-windows.test.mjs` that lists the tools and checks the descriptions. Verified: on unchanged code it fails because `show_window`'s description does not match /Terminay window/.
- [x] 1.2 Split it into one test per requirement, tagged `// @covers mcp-server: show_window offers the Terminay window` and `// @covers mcp-server: Terminay's other tools point to show_window`, asserting each scenario's wording (`data:` URI, `viewer tab`, `group of projects`, `Terminay view`, case-insensitive phrase check). Verified: both fail on unchanged code.

## 2. Descriptions

- [x] 2.1 Rewrite `show_window`'s description in `apps/terminay-server/src/mcp/stdio.ts`: Terminay window, files/images/previews, `data:` URI for a local image, opens from a terminal. Verified by the first test in 1.2.
- [x] 2.2 Make `close_window` and `list_windows` describe the Terminay windows `show_window` or an MCP App opens. Verified by the first test in 1.2.
- [x] 2.3 Make `open_file` say it opens a viewer tab and name `show_window` for a floating preview. Verified by the second test in 1.2.
- [x] 2.4 Make the four workspace window tools say a workspace window is a group of projects, not a Terminay window, and name `show_window`. Verified by the second test in 1.2.
- [x] 2.5 Call the screen the agent talks from "the Terminay view" in the view note, `open_terminal`, `focus_terminal`, `split_terminal` and `BOT_TERMINAY_MCP_NOTE` (`packages/server-core/src/botService/memories.ts`); say `create_project`'s `window` is a workspace window. Verified by the second test in 1.2 and a grep for "Terminay window" in `memories.ts`.
- [x] 2.6 Say "Terminay view" in the workspace view's error messages (`workspaceViewAdapter.ts`, `appControlAdapter.ts`, `server-core/src/workspaceView/index.ts`), naming `show_window` where there is no view to show something in, and in Pixel's instruction, which also says workspace windows are groups of projects. Verified: `grep -rn "Terminay window"` over those files shows only the `show_window` pointers, and the server and server-core suites pass.

## 3. Spec and checks

- [x] 3.1 Sync the two requirements into `openspec/specs/mcp-server/spec.md`. Verified: `node scripts/spec-coverage.mjs` exits 0.
- [x] 3.2 Rebuild (`npx turbo run build --filter=@terminay/server...`, then `npm run build:postcompile:reuse-extension-tests` in `apps/terminay-server`) and run `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` there, plus `npm run test:mcp-stdio`. Verified: both pass.
- [x] 3.3 Run `openspec validate --specs --no-interactive`, `openspec validate show-window-discoverability --type change --no-interactive`, `npm run lint` and `npm run typecheck:workspaces`. Verified: each exits 0.

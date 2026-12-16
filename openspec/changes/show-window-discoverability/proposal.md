## Why

A user who asks an agent to "show me this in a Terminay window" does not get a Terminay window. In issue #1288 the agent opened a viewer tab with `open_file`, then tried `open_workspace_window`, got `out_of_scope`, and told the user it could not be done. Only after the user insisted did it find `show_window`.

The tool descriptions cause this. The user's phrase "Terminay window" appears nowhere in `show_window`'s description, which sells it as an HTML-only tool for charts and forms. Meanwhile `open_workspace_window`, `list_workspace_windows` and a dozen view tools ("acts on the Terminay window you are talking from") use the same words for something else, and `open_file` never mentions `show_window`.

## What Changes

- `show_window`'s description opens by naming what it makes: a Terminay window, a small floating window in the terminal. It says to use it whenever the user asks to see something in a Terminay window, and to show the user a file, an image or a preview. It says how to show a local image today: embed it in the document as a `data:` URI within the document limit, because `html_file` takes only an HTML document. It says it opens from a terminal.
- `close_window` and `list_windows` call their subject the Terminay windows that `show_window` or an MCP App opens.
- `open_file` says it opens a viewer tab, and names `show_window` for a floating preview in the terminal.
- The workspace window tools (`list_workspace_windows`, `open_workspace_window`, `rename_workspace_window`, `close_workspace_window`) say a workspace window is a group of projects in the Terminay app, not a Terminay window, and name `show_window` for that.
- Tools that act on the screen the agent talks from (`open_terminal`, `focus_terminal`, `split_terminal`, every tool sharing the view note, the bot MCP note, Pixel's instruction and the workspace view's error messages) call it "the Terminay view"; the errors that mean there is no view to show something in name `show_window`. Pixel's instruction says workspace windows are groups of projects and a Terminay window is not something Pixel opens instead of "the Terminay window". `create_project` says its `window` is a workspace window.
- No change to any tool's behaviour, schema, permission, size limit or streaming. Taking image paths and raising `show_window`'s limits is issue #1290.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: adds two requirements: `show_window`'s description offers the Terminay window for files, images and previews, and Terminay's other tools point to `show_window` and keep the phrase for it.

## Impact

- `apps/terminay-server/src/mcp/stdio.ts`: description strings only.
- `packages/server-core/src/botService/memories.ts`, `packages/server-core/src/pixel/index.ts`: one sentence each of the bot MCP note and Pixel's instruction.
- `apps/terminay-server/src/mcp/workspaceViewAdapter.ts`, `apps/terminay-server/src/mcp/appControlAdapter.ts`, `packages/server-core/src/workspaceView/index.ts`: error message wording.
- `apps/terminay-server/test/stdio-app-windows.test.mjs`: tests that list the tools and check the descriptions.
- `openspec/specs/mcp-server/spec.md`: the two requirements, synced in this pull request so `scripts/spec-coverage.mjs` finds them.
- No protocol, schema, permission or UI change. Agents see the new text the next time their MCP adapter starts.

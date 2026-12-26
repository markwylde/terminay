## Why

A command the user approved for one terminal can be typed into another. MCP
terminal tools accept a displayed title as a target, and the title is looked up
again after the approval prompt, so titles that move while the prompt is open
redirect the request. Programs set their own titles. A terminal titled with
another terminal's handle also makes that handle fail as ambiguous (#1517).

## What Changes

- **BREAKING**: MCP tools address a terminal by its opaque handle only. A
  display title resolves to nothing and fails with `terminal_not_found`, before
  any approval prompt (Never Allow still answers `permission_denied`). This is what "Terminal names over MCP" already requires.
- No title can make a handle ambiguous, so the `ambiguous_terminal` error code
  is removed.
- An approved request keeps its target: it runs on the handle it named, or fails
  if that terminal is gone.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: "Names are not identities" no longer treats a terminal name as a
  way to address a terminal.
- `mcp-permissions`: "Approval binds the exact request" gains scenarios for a
  terminal target while a prompt is open.

## Impact

`apps/terminay-server/src/mcp` (host target resolution, tool parameter
descriptions and the error vocabulary). Scripts that passed titles must pass handles from
`list_terminals`.

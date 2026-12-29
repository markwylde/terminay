## Why

A Codex steering prompt can stay in the composer after `write_terminal` reports
that it sent Enter. Issue #1815 reproduces this with 664 bytes of text and
shows that a second, standalone Enter submits the draft.

## What Changes

- Use the terminal's enabled bracketed-paste mode for the text body of a
  text-plus-submit call. Write named keys and the submitting Enter separately.
- Preserve literal newlines in the pasted text and observe the submitted
  prompt in regression tests.
- Keep the existing raw path for ordinary writes and terminals where the
  text cannot be safely framed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server` gains an explicit contract for pasting text before submission.

## Impact

This change affects the standalone MCP terminal adapter, the shared MCP host,
the terminal input queue and the tool description. It uses existing terminal
permissions, presentation mode tracking and PTY input limits.

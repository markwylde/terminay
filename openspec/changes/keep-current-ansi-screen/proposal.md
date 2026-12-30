## Why

A shortened ANSI terminal read can omit the current prompt and return only old output. It can also end inside a terminal control sequence, leaving a consumer with an incomplete ANSI snapshot.

## What Changes

- Keep the current screen when shortening ANSI reads by omitting older scrollback first.
- Return a complete replayable fragment from the newest active rows when the full screen serialization exceeds the budget.
- Report presentation truncation and omitted rows and bytes.

## Capabilities

### Modified Capabilities

- `mcp-server` specifies which part of a shortened ANSI presentation is kept.

## Impact

Server-core ANSI presentation reads and their MCP response metadata are affected. Issue #1515 owns the search input and result budget requirements.

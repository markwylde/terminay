# Claude Code loads a marked MCP tool without ToolSearch

Date: 2026-11-29. Claude Code 2.1.332 (the version bots run), model
`claude-opus-5-5`, on the Terminay host rather than in a bot container.

A stub stdio MCP server listed two tools with the same schema, one required
integer `zebraCount`. `marked_tool` carried
`_meta: {"anthropic/alwaysLoad": true}`; `plain_tool` carried no `_meta`.

```sh
ENABLE_TOOL_SEARCH=true claude -p \
  "Call the stub MCP tool <name> with a zebra count of 3, then stop." \
  --strict-mcp-config --mcp-config mcp.json \
  --allowedTools "mcp__stub__marked_tool,mcp__stub__plain_tool,ToolSearch" \
  --output-format stream-json --verbose
```

Tool calls in each run's stream, in order:

| Tool asked for | Calls |
| --- | --- |
| `marked_tool` | `mcp__stub__marked_tool {"zebraCount": 3}` |
| `plain_tool` | `ToolSearch {"query": "select:mcp__stub__plain_tool"}`, then `mcp__stub__plain_tool {"zebraCount": 3}` |

One run of each. The marked tool's argument name was right without a search, so
its schema was in the prompt. The 2.1.332 binary reads the same key when it sets
a tool's `alwaysLoad`.

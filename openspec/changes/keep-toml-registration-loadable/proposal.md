## Why

Removing Terminay from Codex can stop every `codex` command from starting: only
the `[mcp_servers.terminay]` table is removed, and the sub-tables left behind
define a server with no command. Installing over a header written with a comment
or quotes adds a second table, which makes the file invalid. Grok shares the
code (#1455).

## What Changes

- Uninstall removes the entry's table together with all its sub-tables.
- Install, uninstall and status recognise the header however TOML lets it be
  written.
- Status reports a file it cannot read or edit as unavailable.
- Uninstall also clears sub-tables left behind with no entry.
- A write whose result would not parse as TOML is refused and the file is left
  as it was.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: how Terminay edits the TOML configuration of Codex and Grok.

## Impact

`extensions/builtin-agents/src/mcp/{tomlEntry,codex,grok}.ts`; a new runtime
dependency, `smol-toml` (BSD-3-Clause, no dependencies), which the adapter
boundary test, the packed-package test and `Dockerfile.mcp-cli-compat` also name.

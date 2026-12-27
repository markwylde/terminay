## Why

A person who keeps agent configuration in a dotfiles repository has
`~/.claude.json` or `~/.codex/config.toml` as a symbolic link into it. Pressing
Install turns the link into a separate regular file: the repository keeps the old
content and never sees later changes (issue #1493, data loss).

The cause is that the config is written to a temporary file renamed over the
path, which replaces the link itself.

## What Changes

- A config write goes to the file the path resolves to. The link, and every link
  in a chain, stays in place, and the temporary file sits beside that file.
- A link whose target does not exist yet gets its target created.
- A linked OpenCode candidate counts as existing, so no competing file is made.
- A path with no file is still created as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: adds how registration writes through a symbolic link.

## Impact

- `extensions/builtin-agents/src/mcp/atomicConfigWrite.ts`, the one write path of
  all six install targets.
- `extensions/builtin-agents/src/mcp/openCode.ts`, candidate detection.

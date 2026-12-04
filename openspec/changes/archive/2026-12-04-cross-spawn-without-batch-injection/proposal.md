## Why

On Windows, a connected MCP server whose command is a batch file (`.cmd` or `.bat`, which is how `npx` and most npm-installed servers run) can have its arguments interpreted by `cmd.exe`. An argument containing shell metacharacters can then run a command the user never entered. The Terminay Server starts local connected MCP servers through `@modelcontextprotocol/sdk`'s stdio transport, which spawns through `cross-spawn`. The lockfile resolves `cross-spawn` to 7.0.6, inside the range of GHSA-ghv9-86vm-4v8m (command injection when spawning batch files, critical, `>=7.0.0 <7.1.0`) and GHSA-m6qr-m48x-3xhh (argument injection via backslashes before a double quote, `>=7.0.4 <7.1.0`). Terminay ships a Windows build, so `npm audit` reports it as critical (Gitea #759). Anyone who can save an entry can already run any command as the server's user, so the risk is arguments the user did not write themselves, such as a pasted or agent-suggested server configuration.

## What Changes

- The lockfile resolves `cross-spawn` to 7.1.2, outside both advisory ranges. Every dependent (`@modelcontextprotocol/sdk` `^7.0.5`, `builder-util` `^7.0.6`, `@malept/cross-spawn-promise` `^7.0.1`) already accepts it, so no `package.json` range changes.
- A regression test, `scripts/cross-spawn-floor.test.mjs`, reads `package-lock.json` and fails if any `cross-spawn` entry resolves below 7.1.0. `test:release-evidence`, which CI runs, runs it.
- Only `cross-spawn` moves. The `glob` and `tar` advisories are tracked separately (#785) and `npm audit fix` is not run wholesale, so this change does not drag their upgrades in.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-app-gateway`: adds a requirement that a local connected server's arguments reach it as literal text, including when its command is a Windows batch file, and that the lockfile resolves `cross-spawn` at 7.1.0 or later.

## Impact

- `package-lock.json` (`node_modules/cross-spawn` 7.0.6 → 7.1.2).
- `scripts/cross-spawn-floor.test.mjs` (new) and the `test:release-evidence` script in `package.json`.
- Users: Windows users who connect a local MCP server, and the Windows build process (`electron-builder` also spawns through `cross-spawn`). No protocol, API or UI change.

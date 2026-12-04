## Context

`apps/terminay-server/src/mcp/connectedServers.ts` starts a local connected MCP server with `StdioClientTransport` from `@modelcontextprotocol/sdk`, which spawns the entry's command and arguments with `cross-spawn`. On Windows, `cross-spawn` runs a batch file through `cmd.exe` and escapes each argument for it. Releases 7.0.0–7.0.6 escape batch-file arguments incompletely (GHSA-ghv9-86vm-4v8m) and mishandle backslashes before a double quote (GHSA-m6qr-m48x-3xhh), so a crafted argument escapes into `cmd.exe`. 7.1.0 fixes both. The lockfile resolves a single hoisted `node_modules/cross-spawn` at 7.0.6, shared by the SDK and by `electron-builder`'s `builder-util` and `@electron/rebuild`.

The decision touches the gateway boundary in the `mcp-app-gateway` spec: an entry's command and arguments are the destination the user approved, and the server must start exactly that.

## Goals / Non-Goals

**Goals:**
- No resolved `cross-spawn` in the lockfile falls inside either advisory range.
- A test fails if a later lockfile change brings a vulnerable `cross-spawn` back.

**Non-Goals:**
- Fixing the other `npm audit` findings (`glob`, `tar`, `dompurify`). `glob` and `tar` are #785; `dompurify` needs a breaking `monaco-editor` change.
- Changing how the gateway builds the command line, or adding Windows-specific quoting of our own.

## Decisions

- **Update only `cross-spawn` (`npm update cross-spawn`), not `npm audit fix`.** The issue suggests `npm audit fix`, but today that also rewrites the `glob` tree that #785 owns, so two PRs would conflict on the lockfile. Updating the one package gives the same fix for this advisory with a lockfile diff of one entry. Alternative: an `overrides` entry pinning `cross-spawn`. Rejected because every dependent's range already accepts 7.1.x, so an override would only add a pin someone must later remove.
- **Assert the lockfile, not run `npm audit`, in the test.** `npm audit` needs the network and changes with the advisory database, so it would make CI flaky and fail on unrelated findings. A lockfile read is offline and deterministic, and checks exactly the floor this change sets. It finds `cross-spawn` by package name (an entry's `name`, else the folder it is installed as), so an npm alias of `cross-spawn` is caught and `@malept/cross-spawn-promise` is not mistaken for it. A prerelease of 7.1.0, or an entry with no version, counts as below the floor. It reads the lockfile relative to the test file, not the working directory.
- **A small separate test file, not a case in `task20-supply-chain-audit.test.mjs`.** That audit states that vulnerability advisories are tracked elsewhere, not by its report. A pinned floor for one package is a deliberate, narrow exception, so it gets its own file, `scripts/cross-spawn-floor.test.mjs`, added to `test:release-evidence` beside the audit test.
- **A new gateway requirement, not a MODIFIED "Gateway boundaries".** "Gateway boundaries" is about what an upstream server can reach; this one is about the server starting exactly the program and arguments the user entered. Keeping them apart avoids restating the boundaries requirement.

## Risks / Trade-offs

- [7.1.x changes spawn behaviour that the gateway or `electron-builder` relies on] → 7.1.0's changes are the escaping fixes for Windows batch files; on macOS and Linux `cross-spawn` passes straight through to `child_process.spawn`. The server's connected-server tests exercise the gateway on Linux. Pull-request CI has no Windows job; Windows `electron-builder` use is first exercised by the post-merge main prerelease on the mirror.
- [The Windows behaviour itself is not exercised by a test here] → No Windows runner gates pull requests, so a Windows-only spawn test would ship unverified. The "Shell metacharacters in a batch-file argument" scenario is verified by the patched `cross-spawn` release's own escaping tests; this repository verifies only that the lockfile resolves that release.

## Migration Plan

None. Run `npm ci` after pulling.

## Open Questions

None.

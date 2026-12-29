## Why

A System default terminal can launch unrestricted Bash for an account configured
to use `rbash`. POSIX shell discovery currently uses the symlink's resolved
target as the launch path, even when the executable name selects its mode.

## What Changes

- Launch the selected POSIX shell using its configured or discovered absolute
  path so the shell receives the intended invocation name.
- Collapse discovered aliases of the same executable into one profile using the
  resolved path and keep the first usable spelling in discovery order.
- Apply macOS login-mode arguments to the selected path when the server
  recognizes the shell family.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-profiles-and-terminal-launch` preserves the selected POSIX path
  through discovery and launch.

## Impact

Shell discovery, startup-mode selection and launch resolution in server-core
affect standalone and embedded servers. The regression test uses the Node host
to discover and invoke a temporary `rbash` symlink.

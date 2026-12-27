## Why

In a Terminay PowerShell terminal, `Get-Content prompt.txt | codex exec -` and `... | opencode run` lose the piped text: the agent waits on the console instead, though the same command works outside Terminay (#1463). The command-default function ends in `& $application @flags @args`, which never forwards PowerShell's `$input`.

## What Changes

- The PowerShell command-default function passes pipeline input to the application when it receives pipeline input, and leaves the application on the terminal's input otherwise.

## Capabilities

### New Capabilities
- None

### Modified Capabilities
- `shell-profiles-and-terminal-launch`: a command default's shell function hands the command the input the user's command line gives it.

## Impact

`packages/server-core/src/terminalService/shellIntegrationScripts.ts` (`terminay.ps1`) and its tests. bash, zsh and fish functions already pass stdin through.
